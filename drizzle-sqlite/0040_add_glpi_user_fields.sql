-- Migração 0040: adiciona campos de usuário do GLPI (histórico de inventário)
ALTER TABLE devices ADD COLUMN glpiLastUser TEXT
--> statement-breakpoint
ALTER TABLE devices ADD COLUMN glpiCurrentUser TEXT
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_devices_glpiLastUser ON devices(glpiLastUser)
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_devices_glpiCurrentUser ON devices(glpiCurrentUser)
