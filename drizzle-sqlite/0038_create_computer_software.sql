CREATE TABLE IF NOT EXISTS computerSoftware (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  deviceId INTEGER NOT NULL,
  glpiSoftwareId INTEGER,
  name TEXT NOT NULL,
  manufacturer TEXT,
  version TEXT,
  installDate TEXT,
  comment TEXT,
  isDynamic INTEGER DEFAULT 1,
  dateMod TEXT,
  dateCreation TEXT,
  createdAt INTEGER DEFAULT (unixepoch() * 1000) NOT NULL,
  updatedAt INTEGER DEFAULT (unixepoch() * 1000) NOT NULL,
  FOREIGN KEY (deviceId) REFERENCES devices(id) ON DELETE CASCADE
)
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_computerSoftware_deviceId ON computerSoftware(deviceId)
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_computerSoftware_glpiSoftwareId ON computerSoftware(glpiSoftwareId)
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_computerSoftware_name ON computerSoftware(name)