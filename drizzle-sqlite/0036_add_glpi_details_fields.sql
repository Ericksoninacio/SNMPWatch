-- Migração para adicionar campos detalhados do GLPI
-- Data: 2027-01-01
-- Descrição: Adiciona campos para sincronizar mais detalhes dos computadores do GLPI

-- Adicionar novos campos à tabela devices
ALTER TABLE devices ADD COLUMN glpiDateMod TEXT;
ALTER TABLE devices ADD COLUMN glpiLastInventoryUpdate TEXT;
ALTER TABLE devices ADD COLUMN glpiLastBoot TEXT;
ALTER TABLE devices ADD COLUMN glpiState TEXT;
ALTER TABLE devices ADD COLUMN glpiContact TEXT;
ALTER TABLE devices ADD COLUMN glpiUser TEXT;
ALTER TABLE devices ADD COLUMN glpiUuid TEXT;
ALTER TABLE devices ADD COLUMN glpiDateCreation TEXT;
ALTER TABLE devices ADD COLUMN glpiIsDynamic INTEGER;

-- Criar índices para melhor performance
CREATE INDEX IF NOT EXISTS idx_devices_glpiDateMod ON devices(glpiDateMod);
CREATE INDEX IF NOT EXISTS idx_devices_glpiLastInventoryUpdate ON devices(glpiLastInventoryUpdate);
CREATE INDEX IF NOT EXISTS idx_devices_glpiState ON devices(glpiState);