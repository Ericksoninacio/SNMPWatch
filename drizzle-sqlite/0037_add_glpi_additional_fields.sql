-- Migração para adicionar campos adicionais do GLPI
-- Data: 2027-01-01
-- Descrição: Adiciona campos para sincronizar comentários, contagem de softwares,
-- portas de rede e lista de IPs do GLPI

-- Adicionar novos campos à tabela devices
ALTER TABLE devices ADD COLUMN glpiComment TEXT;
ALTER TABLE devices ADD COLUMN glpiSoftwareCount INTEGER;
ALTER TABLE devices ADD COLUMN glpiNetworkPortsCount INTEGER;
ALTER TABLE devices ADD COLUMN glpiIpAddresses TEXT;

-- Criar índices para melhor performance
CREATE INDEX IF NOT EXISTS idx_devices_glpiSoftwareCount ON devices(glpiSoftwareCount);
CREATE INDEX IF NOT EXISTS idx_devices_glpiNetworkPortsCount ON devices(glpiNetworkPortsCount);