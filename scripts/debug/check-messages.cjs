const Database = require('better-sqlite3');
const db = new Database('data/snmpwatch.sqlite', { readonly: true, fileMustExist: true });
console.log('=== AMOSTRA DE MENSAGENS RECEBIDAS COM contactName ===');
const messages = db.prepare("SELECT conversationId, contactName, senderName, direction FROM whatsappMessages WHERE contactName IS NOT NULL AND direction = 'inbound' LIMIT 10").all();
for (const m of messages) {
  console.log(`Conv: ${m.conversationId}`);
  console.log(`  contactName: ${m.contactName}`);
  console.log(`  senderName: ${m.senderName || '(vazio)'}`);
  console.log('');
}
console.log('=== MENSAGENS SEM contactName ===');
const noName = db.prepare("SELECT COUNT(*) as count FROM whatsappMessages WHERE (contactName IS NULL OR contactName = '') AND direction = 'inbound'").get();
console.log(`Total sem contactName: ${noName.count}`);
const withName = db.prepare("SELECT COUNT(*) as count FROM whatsappMessages WHERE contactName IS NOT NULL AND contactName != '' AND direction = 'inbound'").get();
console.log(`Total com contactName: ${withName.count}`);
db.close();
