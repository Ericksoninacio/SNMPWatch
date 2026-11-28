CREATE TABLE `alerts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`deviceId` integer NOT NULL,
	`type` text NOT NULL,
	`severity` text DEFAULT 'warning' NOT NULL,
	`description` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`openedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`acknowledgedAt` integer,
	`resolvedAt` integer,
	`createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `deviceMetrics` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`deviceId` integer NOT NULL,
	`category` text NOT NULL,
	`metricKey` text NOT NULL,
	`label` text NOT NULL,
	`valueNumeric` real,
	`valueText` text,
	`unit` text,
	`observedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `deviceMetrics_device_metric_key` ON `deviceMetrics` (`deviceId`,`metricKey`);--> statement-breakpoint
CREATE TABLE `devices` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`ipAddress` text NOT NULL,
	`port` integer DEFAULT 161 NOT NULL,
	`deviceType` text DEFAULT 'other' NOT NULL,
	`manufacturer` text,
	`model` text,
	`location` text,
	`department` text,
	`groupName` text,
	`snmpVersion` text DEFAULT 'v2c' NOT NULL,
	`snmpCommunity` text DEFAULT 'public' NOT NULL,
	`monitoringIntervalSec` integer DEFAULT 300 NOT NULL,
	`status` text DEFAULT 'unknown' NOT NULL,
	`lastSeenAt` integer,
	`lastCheckedAt` integer,
	`lastError` text,
	`createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `emailNotificationRecipients` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`email` text NOT NULL,
	`enabled` integer DEFAULT 1 NOT NULL,
	`createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `emailNotificationRecipients_email_unique` ON `emailNotificationRecipients` (`email`);--> statement-breakpoint
CREATE TABLE `emailNotificationSettings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`smtpHost` text DEFAULT 'smtp.gmail.com' NOT NULL,
	`smtpPort` integer DEFAULT 465 NOT NULL,
	`security` text DEFAULT 'ssl' NOT NULL,
	`senderEmail` text NOT NULL,
	`appPasswordEncrypted` text NOT NULL,
	`enabled` integer DEFAULT 0 NOT NULL,
	`createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `emailNotificationSettings_sender_email_unique` ON `emailNotificationSettings` (`senderEmail`);--> statement-breakpoint
CREATE TABLE `networkRanges` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`cidr` text NOT NULL,
	`name` text,
	`description` text,
	`enabled` integer DEFAULT 1 NOT NULL,
	`lastDiscoveryAt` integer,
	`createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `networkRanges_cidr_unique` ON `networkRanges` (`cidr`);--> statement-breakpoint
CREATE TABLE `printerCollectionStates` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`deviceId` integer NOT NULL,
	`status` text NOT NULL,
	`lastAttemptAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`lastSuccessAt` integer,
	`errorCode` text,
	`errorMessage` text,
	`durationMs` integer,
	`updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `printerCollectionStates_deviceId_unique` ON `printerCollectionStates` (`deviceId`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`openId` text NOT NULL,
	`name` text,
	`email` text,
	`loginMethod` text,
	`role` text DEFAULT 'user' NOT NULL,
	`createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`lastSignedIn` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_openId_unique` ON `users` (`openId`);--> statement-breakpoint
CREATE TABLE `weatherSettings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`enabled` integer DEFAULT 1 NOT NULL,
	`latitude` real NOT NULL,
	`longitude` real NOT NULL,
	`locationName` text NOT NULL,
	`displayName` text,
	`timezone` text NOT NULL,
	`refreshIntervalMinutes` integer DEFAULT 30 NOT NULL,
	`createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
