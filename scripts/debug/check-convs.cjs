const Database = require('better-sqlite3');
const db = new Database('data/snmpwatch.sqlite', { readonly: true, fileMustExist: true });

// Pega algumas conversas recentes
console.log('=== CONVERSAS RECENTES ===');
const convs = db.prepare(`
  SELECT DISTINCT conversationId, contactName, 
    (SELECT name FROM whatsappContacts WHERE whatsappContacts.phone = whatsappMessages.conversationId) as contactFromDB
  FROM whatsappMessages 
  WHERE direction = 'inbound'
  ORDER BY createdAt DESC 
  LIMIT 10
`).all();

for (const c of convs) {
  console.log(`ConversationId: ${c.conversationId}`);
  console.log(`  contactName na mensagem: ${c.contactName || '(vazio)'}`);
  console.log(`  name do catálogo: ${c.contactFromDB || '(não encontrado)'}`);
  console.log('');
}

db.close();
