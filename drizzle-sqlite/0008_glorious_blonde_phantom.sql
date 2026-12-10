CREATE TABLE `deviceAuditSnapshots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`deviceId` integer NOT NULL,
	`snapshotId` integer,
	`eventType` text DEFAULT 'user_change' NOT NULL,
	`previousUser` text,
	`newUser` text,
	`snapshotJson` text NOT NULL,
	`observedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `deviceMetricSnapshots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`deviceId` integer NOT NULL,
	`currentUser` text,
	`lastUser` text,
	`snapshotJson` text NOT NULL,
	`observedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `deviceMetricSnapshots_device_observed` ON `deviceMetricSnapshots` (`deviceId`,`observedAt`);