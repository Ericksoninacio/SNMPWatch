const Database = require('better-sqlite3');
const db = new Database('data/whatsapp-auth/session.sqlite', { readonly: true, fileMustExist: true });
console.log('=== TABELAS ===');
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all();
console.log(tables.map(t => t.name).join(', '));
db.close();
