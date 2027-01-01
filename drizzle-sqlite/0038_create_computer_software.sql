-- Migração para criar tabela de softwares instalados
-- Data: 2027-01-01
-- Descrição: Cria tabela para armazenar a lista completa de softwares instalados em cada computador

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
);

-- Criar índices para melhor performance
CREATE INDEX IF NOT EXISTS idx_computerSoftware_deviceId ON computerSoftware(deviceId);
CREATE INDEX IF NOT EXISTS idx_computerSoftware_glpiSoftwareId ON computerSoftware(glpiSoftwareId);
CREATE INDEX IF NOT EXISTS idx_computerSoftware_name ON computerSoftware(name);