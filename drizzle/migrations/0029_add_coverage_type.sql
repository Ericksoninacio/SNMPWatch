-- Adiciona coluna coverageType na tabela shiftCoverages
-- Permite diferenciar entre "replace" (substitui quem folga) e "accompany" (trabalha junto no mesmo turno)
ALTER TABLE shiftCoverages ADD COLUMN coverageType TEXT NOT NULL DEFAULT 'replace';
