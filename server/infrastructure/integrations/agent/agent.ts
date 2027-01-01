import crypto from "node:crypto";
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { ENV } from "../../../_core/env";
import {
  findGlpiDeviceByName,
  hashAgentToken,
  recordAgentHeartbeat,
  saveAgentToken,
  verifyAgentToken,
} from "./agentDb";
import { getDeviceById } from "../../repositories/devices";

const metricSchema = z.object({
  category: z.string().trim().min(1).max(40),
  metricKey: z.string().trim().min(1).max(80),
  label: z.string().trim().min(1).max(120),
  valueNumeric: z.number().finite().nullable().optional(),
  valueText: z.string().max(500).nullable().optional(),
  unit: z.string().max(20).nullable().optional(),
});

const heartbeatSchema = z.object({
  deviceId: z.number().int().positive(),
  hostname: z.string().trim().min(1).max(120),
  ipAddress: z.string().trim().max(64).optional(),
  domainName: z.string().trim().max(160).optional(),
  osName: z.string().trim().max(120).optional(),
  osVersion: z.string().trim().max(240).optional(),
  manufacturer: z.string().trim().max(120).optional(),
  model: z.string().trim().max(160).optional(),
  serialNumber: z.string().trim().max(160).optional(),
  // 300 métricas: inventário completo + lista de programas instalados cabem
  // folgado; o agente trunca os programas primeiro se o limite for atingido.
  metrics: z.array(metricSchema).max(300).default([]),
});

function bearerToken(req: Request) {
  const header =
    req.header("authorization") ?? req.header("x-agent-token") ?? "";
  return header.toLowerCase().startsWith("bearer ")
    ? header.slice(7).trim()
    : header.trim();
}

function requireEnrollmentToken(req: Request) {
  const configured = ENV.agentEnrollmentToken;
  const received = req.header("x-agent-enrollment-token") ?? "";
  if (!configured || !received) return false;
  const actual = Buffer.from(received);
  const expected = Buffer.from(configured);
  return (
    actual.length === expected.length &&
    crypto.timingSafeEqual(actual, expected)
  );
}

export function registerAgentRoutes(app: Express) {
  app.post("/api/agent/enroll", async (req: Request, res: Response) => {
    try {
      if (!requireEnrollmentToken(req))
        return res.status(401).json({ error: "Token de implantação inválido" });
      const input = z
        .object({ hostname: z.string().trim().min(1).max(120) })
        .parse(req.body);
      const device = await findGlpiDeviceByName(input.hostname);
      if (!device || device.source !== "glpi")
        return res
          .status(404)
          .json({ error: "Computador GLPI não encontrado" });
      const token = crypto.randomBytes(32).toString("base64url");
      await saveAgentToken(device.id, hashAgentToken(token));
      return res.json({
        deviceId: device.id,
        token,
        heartbeatPath: "/api/agent/heartbeat",
      });
    } catch (error) {
      return res
        .status(400)
        .json({
          error: error instanceof Error ? error.message : "Falha no enrollment",
        });
    }
  });

  app.post("/api/agent/heartbeat", async (req: Request, res: Response) => {
    try {
      const input = heartbeatSchema.parse(req.body);
      const device = await getDeviceById(input.deviceId);
      if (!device || !verifyAgentToken(bearerToken(req), device.agentTokenHash))
        return res.status(401).json({ error: "Token do agente inválido" });
      const observedAt = await recordAgentHeartbeat(input);
      return res.json({
        ok: true,
        deviceId: device.id,
        observedAt: observedAt.toISOString(),
        nextHeartbeatSeconds: 300,
      });
    } catch (error) {
      return res
        .status(400)
        .json({
          error: error instanceof Error ? error.message : "Heartbeat inválido",
        });
    }
  });
}
