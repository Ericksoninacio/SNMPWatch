const Database = require('better-sqlite3');
const db = new Database('data/snmpwatch.sqlite', { readonly: true, fileMustExist: true });

console.log('=== ANÁLISE: ONDE ESTÁ O NOME REAL? ===\n');

// Exemplo 1: Contato com nome no catálogo E nas mensagens
console.log('1. Leonardo (556696847180):');
const msg1 = db.prepare("SELECT contactName FROM whatsappMessages WHERE conversationId = '556696847180' AND contactName IS NOT NULL ORDER BY createdAt DESC LIMIT 1").get();
const cat1 = db.prepare("SELECT name, notify FROM whatsappContacts WHERE phone = '556696847180'").get();
console.log(`   Nome na mensagem: ${msg1?.contactName || '(vazio)'}`);
console.log(`   Nome no catálogo: ${cat1?.name || '(vazio)'}`);
console.log(`   → Use: "${msg1?.contactName}" (mensagem)\n`);

// Exemplo 2: Contato sem nome no catálogo mas com nome nas mensagens
console.log('2. Videosom Celulares (556696864013):');
const msg2 = db.prepare("SELECT contactName FROM whatsappMessages WHERE conversationId = '556696864013' AND contactName IS NOT NULL ORDER BY createdAt DESC LIMIT 1").get();
const cat2 = db.prepare("SELECT name, notify FROM whatsappContacts WHERE phone = '556696864013'").get();
console.log(`   Nome na mensagem: ${msg2?.contactName || '(vazio)'}`);
console.log(`   Nome no catálogo: ${cat2?.name || '(vazio)'}`);
console.log(`   → Use: "${msg2?.contactName}" (mensagem)\n`);

// Exemplo 3: Grupo
console.log('3. Grupo (120363176383276037@g.us):');
const msg3 = db.prepare("SELECT contactName FROM whatsappMessages WHERE conversationId = '120363176383276037@g.us' AND contactName IS NOT NULL ORDER BY createdAt DESC LIMIT 1").get();
console.log(`   Nome na mensagem: ${msg3?.contactName || '(vazio)'}`);
console.log(`   → Use: formato "Grupo XXXXX" (fallback)\n`);

db.close();
