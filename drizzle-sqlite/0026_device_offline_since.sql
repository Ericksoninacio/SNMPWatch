ALTER TABLE `devices` ADD COLUMN `offlineSince` integer;--> statement-breakpoint
-- Backfill: equipamentos já offline assumem o início do incidente device_offline
-- aberto/acknowledged; sem incidente, a última vez em que foram vistos online.
UPDATE `devices` SET `offlineSince` = (
  SELECT MIN(`openedAt`) FROM `alerts`
  WHERE `alerts`.`deviceId` = `devices`.`id`
    AND `alerts`.`type` = 'device_offline'
    AND `alerts`.`status` IN ('open', 'acknowledged')
)
WHERE `status` = 'offline';--> statement-breakpoint
UPDATE `devices` SET `offlineSince` = `lastSeenAt`
WHERE `status` = 'offline' AND `offlineSince` IS NULL AND `lastSeenAt` IS NOT NULL;