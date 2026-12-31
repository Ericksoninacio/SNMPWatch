ALTER TABLE `devices` ADD COLUMN `sshUsername` text;--> statement-breakpoint
ALTER TABLE `devices` ADD COLUMN `sshPasswordEncrypted` text;--> statement-breakpoint
ALTER TABLE `devices` ADD COLUMN `backupIntervalMinutes` integer DEFAULT 0;--> statement-breakpoint
ALTER TABLE `devices` ADD COLUMN `backupAutoEnabled` integer DEFAULT false;--> statement-breakpoint
ALTER TABLE `devices` ADD COLUMN `backupFrequency` text DEFAULT 'daily';--> statement-breakpoint
ALTER TABLE `devices` ADD COLUMN `backupHourlyInterval` integer DEFAULT 24;--> statement-breakpoint
ALTER TABLE `devices` ADD COLUMN `backupDaysInterval` integer DEFAULT 30;--> statement-breakpoint
ALTER TABLE `devices` ADD COLUMN `backupScheduleTime` text DEFAULT '02:00';--> statement-breakpoint
ALTER TABLE `devices` ADD COLUMN `backupWeeklyWeekday` integer DEFAULT 1;--> statement-breakpoint
ALTER TABLE `devices` ADD COLUMN `backupRetentionCount` integer DEFAULT 10;--> statement-breakpoint
ALTER TABLE `devices` ADD COLUMN `backupRetentionDays` integer DEFAULT 0;--> statement-breakpoint
ALTER TABLE `devices` ADD COLUMN `lastBackupAt` integer;--> statement-breakpoint
ALTER TABLE `devices` ADD COLUMN `lastBackupPath` text;--> statement-breakpoint
ALTER TABLE `devices` ADD COLUMN `lastBackupStatus` text;--> statement-breakpoint
ALTER TABLE `devices` ADD COLUMN `lastBackupError` text;--> statement-breakpoint
ALTER TABLE `devices` ADD COLUMN `nextBackupAt` integer;