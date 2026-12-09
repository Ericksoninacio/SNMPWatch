CREATE TABLE `glpiSettings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`baseUrl` text NOT NULL,
	`appTokenEncrypted` text NOT NULL,
	`userTokenEncrypted` text NOT NULL,
	`enabled` integer DEFAULT 0 NOT NULL,
	`syncIntervalMinutes` integer DEFAULT 30 NOT NULL,
	`lastSyncAt` integer,
	`lastError` text,
	`createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `devices` ADD `source` text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE `devices` ADD `glpiId` integer;--> statement-breakpoint
ALTER TABLE `devices` ADD `serialNumber` text;--> statement-breakpoint
ALTER TABLE `devices` ADD `osName` text;--> statement-breakpoint
ALTER TABLE `devices` ADD `osVersion` text;--> statement-breakpoint
ALTER TABLE `devices` ADD `domainName` text;--> statement-breakpoint
ALTER TABLE `devices` ADD `agentTokenHash` text;--> statement-breakpoint
ALTER TABLE `devices` ADD `agentLastSeenAt` integer;