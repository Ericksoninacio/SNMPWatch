const Database = require('better-sqlite3');
const db = new Database('data/snmpwatch.sqlite', { readonly: true });
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
console.log('Tabelas no banco:');
tables.forEach(t => console.log('  -', t.name));
db.close();