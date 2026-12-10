CREATE TABLE `glpiComputerTypes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`glpiId` integer,
	`name` text NOT NULL,
	`normalizedName` text NOT NULL,
	`deviceType` text DEFAULT 'other' NOT NULL,
	`createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `glpiComputerTypes_glpi_id_unique` ON `glpiComputerTypes` (`glpiId`);--> statement-breakpoint
CREATE UNIQUE INDEX `glpiComputerTypes_normalized_name_unique` ON `glpiComputerTypes` (`normalizedName`);--> statement-breakpoint
ALTER TABLE `devices` ADD `glpiTypeId` integer;--> statement-breakpoint
ALTER TABLE `devices` ADD `glpiTypeName` text;