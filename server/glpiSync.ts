import { getGlpiSettings, markGlpiSync, upsertGlpiComputer } from "./db";
import { decryptGlpiSecret, listGlpiComputers, mapGlpiComputer } from "./glpi";

let running = false;

export async function syncConfiguredGlpi() {
  if (running) return { imported: 0, skipped: true as const };
  const settings = await getGlpiSettings();
  if (!settings || settings.enabled !== 1) return { imported: 0, skipped: true as const };
  running = true;
  try {
    const rows = await listGlpiComputers({
      baseUrl: settings.baseUrl,
      appToken: decryptGlpiSecret(settings.appTokenEncrypted),
      userToken: decryptGlpiSecret(settings.userTokenEncrypted),
    });
    for (const row of rows) await upsertGlpiComputer(mapGlpiComputer(row));
    await markGlpiSync({ success: true });
    console.log(`[GLPI] ${rows.length} computador(es) sincronizado(s)`);
    return { imported: rows.length, skipped: false as const };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha na sincronização GLPI";
    await markGlpiSync({ success: false, error: message });
    console.warn(`[GLPI] ${message}`);
    return { imported: 0, skipped: false as const, error: message };
  } finally {
    running = false;
  }
}

export function startGlpiSyncWorker() {
  void syncConfiguredGlpi();
  const timer = setInterval(async () => {
    const settings = await getGlpiSettings();
    const interval = Math.max(15, settings?.syncIntervalMinutes ?? 30) * 60_000;
    clearInterval(timer);
    startGlpiSyncWorkerWithInterval(interval);
  }, 60_000);
  return timer;
}

function startGlpiSyncWorkerWithInterval(intervalMs: number) {
  const timer = setInterval(async () => {
    await syncConfiguredGlpi();
    const settings = await getGlpiSettings();
    const next = Math.max(15, settings?.syncIntervalMinutes ?? 30) * 60_000;
    if (next !== intervalMs) {
      clearInterval(timer);
      startGlpiSyncWorkerWithInterval(next);
    }
  }, intervalMs);
  return timer;
}
