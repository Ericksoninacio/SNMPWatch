ALTER TABLE devices ADD COLUMN glpiDateMod TEXT
--> statement-breakpoint
ALTER TABLE devices ADD COLUMN glpiLastInventoryUpdate TEXT
--> statement-breakpoint
ALTER TABLE devices ADD COLUMN glpiLastBoot TEXT
--> statement-breakpoint
ALTER TABLE devices ADD COLUMN glpiState TEXT
--> statement-breakpoint
ALTER TABLE devices ADD COLUMN glpiContact TEXT
--> statement-breakpoint
ALTER TABLE devices ADD COLUMN glpiUser TEXT
--> statement-breakpoint
ALTER TABLE devices ADD COLUMN glpiUuid TEXT
--> statement-breakpoint
ALTER TABLE devices ADD COLUMN glpiDateCreation TEXT
--> statement-breakpoint
ALTER TABLE devices ADD COLUMN glpiIsDynamic INTEGER
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_devices_glpiDateMod ON devices(glpiDateMod)
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_devices_glpiLastInventoryUpdate ON devices(glpiLastInventoryUpdate)
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_devices_glpiState ON devices(glpiState)