import { z } from "zod";
import { adminProcedure, protectedProcedure, t } from "../_core/trpc";
import { auditInfo } from "../services/auditTrail";
import { recordAudit } from "../services/security";

export const deviceTypeSchema = z.enum([
  "printer",
  "network",
  "router",
  "access_point",
  "ups",
  "server",
  "hyper_v",
  "vmware",
  "desktop",
  "notebook",
  "qemu",
  "docking_station",
  "rack_mount_chassis",
  "facial",
  "thermostat",
  "other",
]);
export const snmpVersionSchema = z.enum(["v1", "v2c", "v3"]);
export const snmpProfileModeSchema = z.enum(["automatic", "manual"]);
/** Horário de turno no formato HH:MM; string vazia vira null (horário variável). */
export const shiftTimeSchema = z
  .string()
  .trim()
  .max(5)
  .refine(
    value => value === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(value),
    "Use o formato HH:MM (24 horas)"
  )
  .transform(value => (value === "" ? null : value));
export const ipv4CidrSchema = z
  .string()
  .trim()
  .regex(
    /^(?:\d{1,3}\.){3}\d{1,3}\/\d{1,2}$/,
    "Use o formato IPv4/CIDR, como 192.168.1.0/24"
  )
  .refine(value => {
    const [ip, prefix] = value.split("/");
    const octets = ip.split(".").map(Number);
    return (
      octets.every(octet => octet >= 0 && octet <= 255) && Number(prefix) <= 32
    );
  }, "Informe uma rede IPv4 válida com prefixo entre /0 e /32");
export const localProcedure = protectedProcedure;
export const localAdminProcedure = adminProcedure;
export function requestIp(req: { ip?: string; headers: Record<string, unknown> }) {
  const forwarded = req.headers["x-forwarded-for"];
  return (
    (typeof forwarded === "string" ? forwarded.split(",")[0] : req.ip) ||
    "unknown"
  );
}

/**
 * Converte uma falha em motivo legível para a auditoria. O tRPC embrulha
 * erros de validação do zod como causa; extraímos as mensagens dos issues
 * para o registro não ficar com JSON cru.
 */
export function describeAuditFailure(error: unknown): string {
  if (!(error instanceof Error)) return "erro desconhecido";
  const cause = error.cause as
    | { issues?: Array<{ message?: string }> }
    | undefined
    | null;
  const issues = cause?.issues;
  if (Array.isArray(issues) && issues.length > 0) {
    const messages = issues
      .map(issue => issue?.message)
      .filter((message): message is string => Boolean(message));
    if (messages.length > 0) return messages.join("; ").slice(0, 300);
  }
  return (error.message || "erro desconhecido").slice(0, 300);
}

/**
 * Registra automaticamente na central de auditoria as mutações administrativas
 * que usam este middleware: quem executou, quando, de qual IP/navegador e o
 * resultado (sucesso ou falha com o motivo). Consultas não são auditadas.
 * Falha de gravação na auditoria nunca bloqueia a operação de negócio.
 */
export const auditMiddleware = t.middleware(async ({ ctx, next, type, path }) => {
  if (type !== "mutation") return next();
  const info = auditInfo(path);
  // A inspeção da requisição é defensiva: auditoria nunca pode quebrar a
  // operação (contextos de teste podem não expor todos os métodos).
  let auditBase: {
    userId: number | null;
    username: string | null;
    ipAddress: string | null;
    userAgent: string | null;
  };
  try {
    auditBase = {
      userId: ctx.user?.id ?? null,
      username: ctx.user?.username ?? null,
      ipAddress: requestIp(ctx.req),
      userAgent: ctx.req.get?.("user-agent") ?? null,
    };
  } catch {
    auditBase = {
      userId: ctx.user?.id ?? null,
      username: ctx.user?.username ?? null,
      ipAddress: null,
      userAgent: null,
    };
  }
  const recordFailure = async (reason: string) => {
    try {
      await recordAudit({
        ...auditBase,
        eventType: info.eventType,
        result: "FAILURE",
        description: `${info.description} — falha: ${reason.slice(0, 300)}`,
      });
    } catch (auditError) {
      console.warn("[Audit] Falha ao registrar evento de falha:", auditError);
    }
  };
  try {
    const result = await next();
    // No tRPC v11, falhas a jusante chegam como resultado { ok: false }
    // (o callRecursive converte exceções dos middlewares em resultado a
    // cada nível), e não como exceção atravessando o next().
    if (result.ok) {
      try {
        await recordAudit({
          ...auditBase,
          eventType: info.eventType,
          result: "SUCCESS",
          description: info.description,
        });
      } catch (error) {
        console.warn("[Audit] Falha ao registrar evento de sucesso:", error);
      }
    } else {
      await recordFailure(describeAuditFailure(result.error));
    }
    return result;
  } catch (error) {
    await recordFailure(describeAuditFailure(error));
    throw error;
  }
});
