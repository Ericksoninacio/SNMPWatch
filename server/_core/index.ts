import "dotenv/config";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import express from "express";
import { createServer } from "http";
import path from "node:path";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { ensureLocalAdmin } from "../infrastructure/repositories/users";
import { getDb } from "../infrastructure/repositories/core";
import { migrateGroqAiSettingsToProviders } from "../infrastructure/repositories/ai";

import { ensureSchemaCompatibility } from "../infrastructure/schemaCompatibility";
import { startPollingWorker } from "../infrastructure/workers/polling";
import { startGlpiSyncWorker } from "../infrastructure/integrations/glpi/glpiSync";
import { startEnvironmentAlertWorker } from "../infrastructure/workers/environmentAlerts";
import { serveStatic, setupVite } from "./vite";
import { registerAgentRoutes } from "../infrastructure/integrations/agent/agent";
import { registerServerNetworkRoutes } from "../routes/serverNetworkRoutes";
import { warmUpPublicIpCache } from "../infrastructure/integrations/networkInfo";
import { sdk } from "./sdk";
import {
  resolveSafeWhatsAppMediaFile,
  whatsappService,
} from "../infrastructure/integrations/whatsapp/service";

async function runDatabaseMigrations() {
  const db = await getDb();
  if (!db) return;
  await migrate(db, {
    migrationsFolder: path.resolve(process.cwd(), "drizzle-sqlite"),
  });
  await ensureSchemaCompatibility(db);
  await ensureLocalAdmin();
  await migrateGroqAiSettingsToProviders();
  console.log("[Database] Migrações aplicadas");
}

async function startServer() {
  await runDatabaseMigrations();
  const app = express();
  const server = createServer(app);
  // Configure body parser with larger size limit for file uploads
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
  app.get("/api/health/db", async (_req, res) => {
    try {
      const db = await getDb();
      if (!db) {
        res.status(503).json({ status: "error", database: "not_configured" });
        return;
      }
      await db.run(sql`SELECT 1`);
      res.json({ status: "ok", database: "connected" });
    } catch (error) {
      console.error("[Database] Health check failed:", error);
      res.status(503).json({ status: "error", database: "unavailable" });
    }
  });
  registerAgentRoutes(app);
  registerServerNetworkRoutes(app);
  app.get("/api/whatsapp/media/:id", async (req, res) => {
    try {
      await sdk.authenticateRequest(req);
    } catch {
      res.status(401).json({ error: "Não autenticado" });
      return;
    }
    const forceDownload = req.query.download === "1";
    const media = await resolveSafeWhatsAppMediaFile(
      Number(req.params.id),
      forceDownload
    );
    if (!media) {
      res.status(404).json({ error: "Mídia não encontrada" });
      return;
    }
    const asciiName = media.downloadName
      .replace(/[^\x20-\x7E]/g, "_")
      .replace(/["\\]/g, "_");
    res.setHeader("Content-Type", media.mimeType);
    res.setHeader(
      "Content-Disposition",
      `${media.disposition}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(media.downloadName)}`
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.sendFile(media.filePath);
  });
  // tRPC API
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );
  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const port = Number(process.env.PORT || "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Invalid PORT");
  server.on("error", error => {
    console.error("Server failed:", error.message);
    process.exit(1);
  });
  server.listen(port, "0.0.0.0", () => {
    console.log(`Server listening on port ${port}`);
    // Pré-aquece o cache do IP público (consulta em background, sem bloquear).
    warmUpPublicIpCache();
    startPollingWorker();
    startGlpiSyncWorker();
    startEnvironmentAlertWorker();
    void whatsappService.start().catch(() => {
      console.warn("[WhatsApp] Não foi possível iniciar o serviço");
    });
  });
}

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[Server] Encerrando após ${signal}`);
  await whatsappService.stop();
  process.exit(0);
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

startServer().catch(error => {
  console.error(error);
  process.exit(1);
});
