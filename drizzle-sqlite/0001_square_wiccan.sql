CREATE TABLE `snmpProfiles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`manufacturer` text,
	`model` text,
	`deviceType` text,
	`builtIn` integer DEFAULT 0 NOT NULL,
	`definitionJson` text NOT NULL,
	`createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `snmpProfiles_key_unique` ON `snmpProfiles` (`key`);--> statement-breakpoint
ALTER TABLE `devices` ADD `snmpProfileMode` text DEFAULT 'automatic' NOT NULL;--> statement-breakpoint
ALTER TABLE `devices` ADD `manualSnmpProfileKey` text;