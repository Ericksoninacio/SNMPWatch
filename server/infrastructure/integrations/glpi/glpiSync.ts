import { getGlpiSettings, markGlpiSync, upsertGlpiComputer, upsertGlpiComputerType } from "../../repositories/glpi";
import { listActiveNetworkScopes } from "../../repositories/network";

import {
  decryptGlpiSecret,
  listGlpiComputerTypes,
  listGlpiComputers,
  mapGlpiComputer,
  fetchAllGlpiComputerUserLogs,
} from "./glpi";

let running = false;

export async function syncConfiguredGlpi(options: { force?: boolean } = {}) {
  if (running) return { imported: 0, classified: 0, typesCreated: 0, skipped: true as const };
  const settings = await getGlpiSettings();
  if (!settings || (settings.enabled !== 1 && !options.force))
    return { imported: 0, classified: 0, typesCreated: 0, skipped: true as const };
  running = true;
  try {
    const credentials = {
      baseUrl: settings.baseUrl,
      appToken: decryptGlpiSecret(settings.appTokenEncrypted),
      userToken: decryptGlpiSecret(settings.userTokenEncrypted),
    };
    const [catalogRows, networkScopes] = await Promise.all([
      listGlpiComputerTypes(credentials),
      listActiveNetworkScopes(),
    ]);
    const rows = await listGlpiComputers({ ...credentials, networkScopes });
    const catalog = new Map(catalogRows.map(type => [type.id, type]));
    let classified = 0;
    let typesCreated = 0;
    // Busca todos os logs de usuário dos computadores em uma única chamada (mais eficiente)
    let userLogsByComputer = new Map<number, { glpiLastUser: string | null; glpiCurrentUser: string | null }>();
    try {
      userLogsByComputer = await fetchAllGlpiComputerUserLogs({
        baseUrl: credentials.baseUrl,
        appToken: credentials.appToken,
        userToken: credentials.userToken,
      });
    } catch {
      // Ignora erro de logs de usuário; continua sem esse dado
    }
    for (const row of rows) {
      const computer = mapGlpiComputer(row, catalog);
      if (computer.glpiTypeName) {
        const type = await upsertGlpiComputerType({
          glpiId: computer.glpiTypeId,
          name: computer.glpiTypeName,
          deviceType: computer.deviceType,
        });
        if (type.created) typesCreated += 1;
        classified += 1;
      }
      // Anexa dados de usuário do histórico GLPI (se houver)
      const userLogs = userLogsByComputer.get(computer.glpiId);
      if (userLogs) {
        computer.glpiLastUser = userLogs.glpiLastUser;
        computer.glpiCurrentUser = userLogs.glpiCurrentUser;
      }
      await upsertGlpiComputer(computer);
    }
    await markGlpiSync({ success: true });
    console.log(
      `[GLPI] ${rows.length} computador(es) sincronizado(s), ${classified} classificado(s), ${typesCreated} tipo(s) criado(s)`
    );
    return { imported: rows.length, classified, typesCreated, skipped: false as const };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha na sincronização GLPI";
    await markGlpiSync({ success: false, error: message });
    console.warn(`[GLPI] ${message}`);
    return { imported: 0, classified: 0, typesCreated: 0, skipped: false as const, error: message };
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
