CREATE TABLE `environmentAlertSettings` (
`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
`enabled` integer DEFAULT 0 NOT NULL,
`targetConversationId` text DEFAULT '' NOT NULL,
`targetLabel` text,
`temperatureHigh` real DEFAULT 29 NOT NULL,
`humidityHigh` real DEFAULT 70 NOT NULL,
`repeatIntervalMinutes` integer DEFAULT 10 NOT NULL,
`alertActive` integer DEFAULT 0 NOT NULL,
`lastAlertAt` integer,
`lastNormalizedAt` integer,
`createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
`updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);