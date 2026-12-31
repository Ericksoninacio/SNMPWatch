const Database = require('better-sqlite3');
const db = new Database('data/snmpwatch.sqlite', { readonly: true, fileMustExist: true });
console.log('=== DISPOSITIVOS COM ignoreAlerts=1 ===');
const devices = db.prepare("SELECT id, name, ipAddress, deviceType, status, ignoreAlerts FROM devices WHERE ignoreAlerts = 1").all();
for (const d of devices) {
  console.log(`${d.name} (${d.ipAddress}) - ${d.deviceType}`);
}
console.log('\n=== ALERTAS device_snmp_unreachable ABERTOS ===');
const alerts = db.prepare(`
  SELECT a.id, a.type, a.severity, a.status, a.openedAt, a.lastSeenAt, a.occurrenceCount, 
         d.name, d.ipAddress, d.ignoreAlerts
  FROM alerts a 
  JOIN devices d ON d.id = a.deviceId 
  WHERE a.type = 'device_snmp_unreachable' AND a.status = 'open'
  ORDER BY a.lastSeenAt DESC
`).all();
for (const a of alerts) {
  console.log(`${a.name} (${a.ipAddress}) - ignoreAlerts: ${a.ignoreAlerts}`);
  console.log(`  Aberto desde: ${new Date(a.openedAt).toLocaleString('pt-BR')}`);
  console.log(`  Última ocorrência: ${new Date(a.lastSeenAt).toLocaleString('pt-BR')}`);
  console.log(`  Total: ${a.occurrenceCount} ocorrências`);
}
console.log('\n=== DISPOSITIVOS COM device_snmp_unreachable (últimas 10) ===');
const recent = db.prepare(`
  SELECT DISTINCT d.id, d.name, d.ipAddress, d.status, d.ignoreAlerts, d.lastReachableAt
  FROM devices d
  JOIN alerts a ON a.deviceId = d.id
  WHERE a.type = 'device_snmp_unreachable'
  ORDER BY a.lastSeenAt DESC
  LIMIT 10
`).all();
for (const d of recent) {
  console.log(`${d.name} (${d.ipAddress}) - status: ${d.status}, ignoreAlerts: ${d.ignoreAlerts}, lastReachable: ${d.lastReachableAt ? new Date(d.lastReachableAt).toLocaleString('pt-BR') : 'nunca'}`);
}
db.close();
