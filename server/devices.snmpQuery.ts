// server/devices.snmpQuery.ts
// Procedure para o diálogo "Diagnóstico" de Devices.tsx: consulta um OID (GET/WALK)
// usando IP, porta, versão e community JÁ SALVOS no dispositivo (a community não vai ao navegador).
//
// Uso no router de dispositivos:
//   import { snmpQuery } from "./devices.snmpQuery";   (no mesmo nível, dentro de server/)
//   devices: router({ ...procedures existentes, snmpQuery })
//
// AJUSTES NECESSÁRIOS (não vi o servidor):
//  1. Troque `adminProcedure` pelo mesmo tipo de procedure usado em `devices.diagnostic`.
//  2. Implemente `obterCredenciaisSnmp` com a função que o coletor já usa para ler o dispositivo
//     (ela deve devolver a community já descriptografada, se você a guarda criptografada).
//  3. Se o coletor usa outra biblioteca que não "net-snmp", reaproveite a mesma sessão dele.
import snmp from "net-snmp";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { adminProcedure } from "./_core/trpc";

const OID_RE = /^\.?\d+(\.\d+)*$/;
const LIMITE_LINHAS = 500;
const TEMPO_MAXIMO_MS = 20_000;
const SYS_DESCR = "1.3.6.1.2.1.1.1.0";

type Credenciais = { ip: string; porta: number; versao: "v1" | "v2c"; community: string };

async function obterCredenciaisSnmp(deviceId: number): Promise<Credenciais> {
  // TODO: trocar pela leitura real, por exemplo:
  //   const d = await getDeviceById(deviceId);
  //   return { ip: d.ipAddress, porta: d.port, versao: d.snmpVersion, community: decrypt(d.snmpCommunity) };
  throw new TRPCError({
    code: "NOT_IMPLEMENTED",
    message: `obterCredenciaisSnmp(${deviceId}) ainda não foi implementada`,
  });
}

type Linha = { oid: string; tipo: string; valor: string };

function formatar(vb: any): Linha {
  const tipo: string = (snmp as any).ObjectType[vb.type] ?? String(vb.type);
  let valor = "";
  if (Buffer.isBuffer(vb.value)) {
    const texto = vb.value.toString("utf8");
    const legivel =
      vb.value.length > 0 && /^[\x20-\x7E\u00A0-\uFFFF\r\n\t]*$/.test(texto) && !texto.includes("\uFFFD");
    valor = vb.value.length === 0 ? "" : legivel ? texto : "hex:" + vb.value.toString("hex");
  } else if (vb.value !== undefined && vb.value !== null) {
    valor = String(vb.value);
  }
  return { oid: vb.oid, tipo, valor };
}

const ehVazio = (l: Linha) => /^(NoSuch|EndOfMib)/.test(l.tipo);

function consultar(sessao: any, modo: "get" | "walk", oid: string) {
  return new Promise<{ linhas: Linha[]; truncado: boolean }>((resolve, reject) => {
    if (modo === "get") {
      sessao.get([oid], (erro: Error | null, vbs: any[]) =>
        erro ? reject(erro) : resolve({ linhas: vbs.map(formatar), truncado: false })
      );
      return;
    }
    const linhas: Linha[] = [];
    let truncado = false;
    sessao.subtree(
      oid,
      20,
      (vbs: any[]) => {
        for (const vb of vbs) {
          if (vb.type === (snmp as any).ObjectType.EndOfMibView) continue;
          if (linhas.length >= LIMITE_LINHAS) {
            truncado = true;
            return;
          }
          linhas.push(formatar(vb));
        }
      },
      (erro: Error | null) => (erro ? reject(erro) : resolve({ linhas, truncado }))
    );
  });
}

export const snmpQuery = adminProcedure
  .input(
    z.object({
      deviceId: z.number().int().positive(),
      mode: z.enum(["get", "walk"]),
      oid: z.string().regex(OID_RE, "OID inválido. Use o formato 1.3.6.1.2.1.1"),
    })
  )
  .mutation(async ({ input }) => {
    const cred = await obterCredenciaisSnmp(input.deviceId);
    const oid = input.oid.replace(/^\./, "");
    const inicio = Date.now();
    const sessao = (snmp as any).createSession(cred.ip, cred.community, {
      port: cred.porta,
      version: cred.versao === "v1" ? (snmp as any).Version1 : (snmp as any).Version2c,
      timeout: 3000,
      retries: 1,
    });

    try {
      const limite = new Promise<never>((_, rej) =>
        setTimeout(() => rej(new Error("Tempo máximo da consulta excedido (20 s)")), TEMPO_MAXIMO_MS)
      );
      const { linhas, truncado } = await Promise.race([consultar(sessao, input.mode, oid), limite]);

      const cabecalho = [
        `${input.mode.toUpperCase()} ${oid} em ${cred.ip}:${cred.porta} (${cred.versao})`,
        `${linhas.length} ${linhas.length === 1 ? "linha" : "linhas"} em ${Date.now() - inicio} ms` +
          (truncado ? " (cortado no limite de 500 linhas)" : ""),
        "",
      ];

      if (linhas.length === 0 || linhas.every(ehVazio)) {
        // Resposta vazia: separa "equipamento não responde" de "community sem acesso a este OID".
        let responde = false;
        try {
          const basico = await consultar(sessao, "get", SYS_DESCR);
          responde = basico.linhas.length > 0 && !ehVazio(basico.linhas[0]);
        } catch {
          responde = false;
        }
        const diagnostico = responde
          ? "O equipamento responde (sysDescr ok), mas este OID veio vazio.\n" +
            "Provável causa: a community não tem acesso a esta subárvore (view SNMP do switch),\n" +
            "ou o equipamento não expõe este protocolo por SNMP."
          : "O equipamento não respondeu nem ao teste básico (sysDescr).\n" +
            "Confira IP, community, versão e ACL/firewall.";
        const detalhe = linhas.map((l) => `${l.oid} = ${l.tipo}`).join("\n");
        return { output: [...cabecalho, diagnostico, ...(detalhe ? ["", detalhe] : [])].join("\n") };
      }

      return {
        output: [...cabecalho, ...linhas.map((l) => `${l.oid} = ${l.tipo}: ${l.valor}`)].join("\n"),
      };
    } catch (e: any) {
      const timeout = /timed out|timeout/i.test(String(e?.message));
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: timeout
          ? "Sem resposta do equipamento (timeout). Confira IP, community, versão e se há ACL ou firewall bloqueando o SNMP."
          : String(e?.message ?? e),
      });
    } finally {
      sessao.close();
    }
  });
