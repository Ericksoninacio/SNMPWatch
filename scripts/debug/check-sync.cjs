const Database = require('better-sqlite3');
const db = new Database('data/snmpwatch.sqlite', { readonly: true, fileMustExist: true });
console.log('=== STATUS DE SINCRONIZAÇÃO DE CONTATOS ===');
const sync = db.prepare("SELECT * FROM whatsappContactSyncState").get();
console.log(JSON.stringify(sync, null, 2));
if (sync?.initialSnapshotCompletedAt) {
  console.log(`Snapshot inicial completado em: ${new Date(sync.initialSnapshotCompletedAt).toLocaleString('pt-BR')}`);
}
if (sync?.lastSyncAt) {
  console.log(`Última sincronização: ${new Date(sync.lastSyncAt).toLocaleString('pt-BR')}`);
}
db.close();
