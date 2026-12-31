import { execFile } from "node:child_process";
import { promisify } from "node:util";
import net from "node:net";
import path from "node:path";
import fs from "node:fs";

const execFileAsync = promisify(execFile);
const running = new Set<number>();
const MAX_CONCURRENT = 2;

export type DiagnosticKind = "ping" | "traceroute" | "mtr";

export function validateDiagnosticTarget(target: string) {
  const value = target.trim();
  if (!net.isIP(value)) throw new Error("O alvo precisa ser um endereço IPv4 ou IPv6 válido");
  return value;
}

async function commandExists(command: string, platform = process.platform) {
  try {
    if (platform === "win32") {
      if (path.isAbsolute(command)) {
        await fs.promises.access(command, fs.constants.X_OK);
      } else {
        await execFileAsync("where.exe", [command], { timeout: 1000 });
      }
    } else {
      await execFileAsync("sh", ["-c", `command -v ${command}`], { timeout: 1000 });
    }
    return true;
  } catch { return false; }
}

export async function resolveDiagnosticCommand(kind: DiagnosticKind, platform = process.platform) {
  if (platform === "win32") {
    const systemRoot = process.env.SystemRoot || process.env.WINDIR || "C:\\Windows";
    const system32 = path.join(systemRoot, "System32");
    if (kind === "ping") {
      for (const candidate of ["ping.exe", path.join(system32, "PING.EXE")])
        if (await commandExists(candidate, platform)) return candidate;
      return null;
    }
    if (kind === "traceroute") {
      for (const candidate of ["tracert.exe", "tracert", path.join(system32, "TRACERT.EXE")])
        if (await commandExists(candidate, platform)) return candidate;
      return null;
    }
    return null;
  }
  if (kind === "ping") return (await commandExists("ping")) ? "ping" : null;
  if (kind === "traceroute") {
    if (await commandExists("traceroute")) return "traceroute";
    if (await commandExists("tracepath")) return "tracepath";
    return null;
  }
  if (await commandExists("mtr")) return "mtr";
  if (await commandExists("traceroute")) return "traceroute";
  if (await commandExists("tracepath")) return "tracepath";
  return null;
}

export async function runDiagnostic(kind: DiagnosticKind, target: string) {
  const host = validateDiagnosticTarget(target);
  if (running.size >= MAX_CONCURRENT) throw new Error("Limite de diagnósticos simultâneos atingido; tente novamente em instantes");
  const id = Date.now() + Math.random();
  running.add(id);
  try {
    const command = await resolveDiagnosticCommand(kind);
    if (!command) throw new Error(`Ferramenta ${kind} indisponível no servidor (${process.platform === "win32" ? "Windows exige ping.exe/tracert.exe" : "instale ping/traceroute/mtr"})`);
    const isWindows = process.platform === "win32";
    const args = isWindows
      ? kind === "ping" ? ["-n", "4", "-w", "1000", host] : ["-d", "-h", "12", "-w", "1000", host]
      : kind === "ping" ? ["-n", "-c", "4", "-W", "1", host] : command === "mtr" ? ["--report", "--report-cycles", "5", "--no-dns", host] : ["-n", "-m", "12", "-w", "1", "-q", "1", host];
    const result = await execFileAsync(command, args, { timeout: 30000, maxBuffer: 512 * 1024 });
    return { kind, target: host, command, output: `${result.stdout}${result.stderr}`.trim(), finished: true };
  } catch (error: any) {
    const output = `${error?.stdout ?? ""}${error?.stderr ?? ""}`.trim();
    if (output) return { kind, target: host, command: kind, output, finished: false };
    throw new Error(error?.message ?? "Falha ao executar diagnóstico");
  } finally { running.delete(id); }
}
