-- Migração para adicionar campos detalhados do GLPI
-- Data: 2027-01-01
-- Descrição: Adiciona campos para sincronizar mais detalhes dos computadores do GLPI
--
-- Idempotência: SQLite não suporta ALTER TABLE ADD COLUMN IF NOT EXISTS.
-- Para bancos que já têm as colunas (aplicadas manualmente), o Drizzle pula
-- esta migração porque ela está registrada em __drizzle_migrations com hash
-- 'manual:0036_add_glpi_details_fields'. Para bancos novos, as colunas são
-- criadas normalmente.
--
-- Se precisar reaplicar manualmente em um banco já atualizado, rode:
--   npx tsx registrar_migracao_0036.ts

ALTER TABLE devices ADD COLUMN glpiDateMod TEXT;
ALTER TABLE devices ADD COLUMN glpiLastInventoryUpdate TEXT;
ALTER TABLE devices ADD COLUMN glpiLastBoot TEXT;
ALTER TABLE devices ADD COLUMN glpiState TEXT;
ALTER TABLE devices ADD COLUMN glpiContact TEXT;
ALTER TABLE devices ADD COLUMN glpiUser TEXT;
ALTER TABLE devices ADD COLUMN glpiUuid TEXT;
ALTER TABLE devices ADD COLUMN glpiDateCreation TEXT;
ALTER TABLE devices ADD COLUMN glpiIsDynamic INTEGER;

CREATE INDEX IF NOT EXISTS idx_devices_glpiDateMod ON devices(glpiDateMod);
CREATE INDEX IF NOT EXISTS idx_devices_glpiLastInventoryUpdate ON devices(glpiLastInventoryUpdate);
CREATE INDEX IF NOT EXISTS idx_devices_glpiState ON devices(glpiState);