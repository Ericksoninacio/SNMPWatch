ALTER TABLE `alerts` ADD `firstSeenAt` integer DEFAULT (unixepoch() * 1000) NOT NULL;
--> statement-breakpoint
ALTER TABLE `alerts` ADD `lastSeenAt` integer DEFAULT (unixepoch() * 1000) NOT NULL;
--> statement-breakpoint
ALTER TABLE `alerts` ADD `occurrenceCount` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `alerts` ADD `detailsJson` text;
--> statement-breakpoint
CREATE TABLE `alertOccurrences` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `alertId` integer NOT NULL,
  `deviceId` integer NOT NULL,
  `type` text NOT NULL,
  `severity` text NOT NULL,
  `description` text NOT NULL,
  `detailsJson` text,
  `observedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
