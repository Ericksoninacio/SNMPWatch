CREATE TABLE `interfaceMetricHistory` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`deviceId` integer NOT NULL,
	`metricKey` text NOT NULL,
	`label` text NOT NULL,
	`category` text NOT NULL,
	`valueNumeric` real,
	`valueText` text,
	`unit` text,
	`observedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `interfaceMetricHistory_device_metric_observed` ON `interfaceMetricHistory` (`deviceId`,`metricKey`,`observedAt`);