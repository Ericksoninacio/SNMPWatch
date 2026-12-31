const Database = require('better-sqlite3');
const db = new Database('data/snmpwatch.sqlite', { readonly: true, fileMustExist: true });
console.log('=== AMOSTRA DE CONTATOS COM NOMES ===');
const contacts = db.prepare("SELECT phone, name, notify, username FROM whatsappContacts WHERE name IS NOT NULL OR notify IS NOT NULL LIMIT 10").all();
for (const c of contacts) {
  console.log(`Phone: ${c.phone}`);
  console.log(`  name: ${c.name || '(vazio)'}`);
  console.log(`  notify: ${c.notify || '(vazio)'}`);
  console.log(`  username: ${c.username || '(vazio)'}`);
  console.log('');
}
console.log('=== TOTAL DE CONTATOS ===');
const total = db.prepare("SELECT COUNT(*) as count FROM whatsappContacts").get();
console.log(`Total: ${total.count}`);
const withName = db.prepare("SELECT COUNT(*) as count FROM whatsappContacts WHERE name IS NOT NULL AND name != ''").get();
console.log(`Com nome: ${withName.count}`);
const withoutName = db.prepare("SELECT COUNT(*) as count FROM whatsappContacts WHERE name IS NULL OR name = ''").get();
console.log(`Sem nome: ${withoutName.count}`);
db.close();
