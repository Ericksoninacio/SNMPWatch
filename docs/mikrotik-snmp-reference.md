# Referência MikroTik RouterOS / SNMP

Fonte oficial consultada em 15/12/2026:

- https://manual.mikrotik.com/docs/diagnostics-monitoring-and-troubleshooting/health/

A documentação do RouterOS informa que, nos OIDs legados do `MIKROTIK-MIB`, temperatura, tensão e potência são reportadas em deci-unidades (valor SNMP dividido por 10). Corrente é reportada em mA, frequência em MHz e rotação de ventoinha em RPM.

OIDs usados pelo coletor:

- Saúde: `1.3.6.1.4.1.14988.1.1.3`
- Identidade: `1.3.6.1.4.1.14988.1.1.7`
- Filas simples: `1.3.6.1.4.1.14988.1.1.2.1`
- Queue tree: `1.3.6.1.4.1.14988.1.1.2.2`
- DHCP leases: `1.3.6.1.4.1.14988.1.1.6.1`
- Vizinhos MikroTik: `1.3.6.1.4.1.14988.1.1.11.1`
- Estatísticas estendidas de interfaces: `1.3.6.1.4.1.14988.1.1.14.1`

As tabelas e escalares são consultados como opcionais; ausência de uma MIB específica não invalida a coleta IF-MIB/HOST-RESOURCES-MIB.
