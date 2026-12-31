const Database = require('better-sqlite3');
const db = new Database('data/snmpwatch.sqlite', { readonly: true, fileMustExist: true });

console.log('=== ANÁLISE DO ALERTA "SNMP indisponível" ===\n');

console.log('1. DISPOSITIVO SW-COMPRESSOR (único com alerta aberto):');
const device = db.prepare("SELECT id, name, ipAddress, deviceType, status, ignoreAlerts, lastSeenAt, lastCheckedAt, lastReachableAt, lastError FROM devices WHERE name = 'SW-COMPRESSOR'").get();
console.log(`   Nome: ${device.name}`);
console.log(`   IP: ${device.ipAddress}`);
console.log(`   Status: ${device.status}`);
console.log(`   ignoreAlerts: ${device.ignoreAlerts}`);
console.log(`   Última coleta SNMP: ${device.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString('pt-BR') : 'nunca'}`);
console.log(`   Última verificação: ${device.lastCheckedAt ? new Date(device.lastCheckedAt).toLocaleString('pt-BR') : 'nunca'}`);
console.log(`   Último ping bem-sucedido: ${device.lastReachableAt ? new Date(device.lastReachableAt).toLocaleString('pt-BR') : 'nunca'}`);
console.log(`   Último erro: ${device.lastError}\n`);

console.log('2. ALERTA ATIVO:');
const alert = db.prepare("SELECT id, type, severity, status, openedAt, firstSeenAt, lastSeenAt, occurrenceCount, detailsJson FROM alerts WHERE deviceId = ? AND type = 'device_snmp_unreachable' AND status = 'open'").get(device.id);
console.log(`   Tipo: ${alert.type}`);
console.log(`   Severidade: ${alert.severity}`);
console.log(`   Status: ${alert.status}`);
console.log(`   Aberto desde: ${new Date(alert.openedAt).toLocaleString('pt-BR')}`);
console.log(`   Última ocorrência: ${new Date(alert.lastSeenAt).toLocaleString('pt-BR')}`);
console.log(`   Total de ocorrências: ${alert.occurrenceCount}`);
const details = JSON.parse(alert.detailsJson);
console.log(`   Latência do ping: ${details.pingLatencyMs}ms`);
console.log(`   Erro SNMP: ${details.snmpError}\n`);

console.log('3. CONCLUSÃO:');
console.log('   - O ping responde (latência: ' + details.pingLatencyMs + 'ms)');
console.log('   - O SNMP não responde (erro: ' + details.snmpError + ')');
console.log('   - O dispositivo está LIGADO, mas o serviço SNMP está indisponível');
console.log('   - ignoreAlerts está como ' + device.ignoreAlerts + ' (não deve gerar alerta)');
console.log('   - MAS o alerta está aberto, o que indica um POSSÍVEL BUG\n');

console.log('4. DISPOSITIVO SW-ARMAZEM-H (com ignoreAlerts=1):');
const ignoreDevice = db.prepare("SELECT id, name, ipAddress, deviceType, status, ignoreAlerts FROM devices WHERE name = 'SW-ARMAZEM-H'").get();
console.log(`   Nome: ${ignoreDevice.name}`);
console.log(`   IP: ${ignoreDevice.ipAddress}`);
console.log(`   Status: ${ignoreDevice.status}`);
console.log(`   ignoreAlerts: ${ignoreDevice.ignoreAlerts}`);
const ignoreAlerts = db.prepare("SELECT id, type, status FROM alerts WHERE deviceId = ? AND status IN ('open', 'acknowledged')").all(ignoreDevice.id);
console.log(`   Alertas abertos: ${ignoreAlerts.length}`);
if (ignoreAlerts.length === 0) {
  console.log('   ✓ CORRETO: ignoreAlerts está funcionando para este dispositivo\n');
}

db.close();
