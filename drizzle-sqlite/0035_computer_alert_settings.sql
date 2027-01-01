CREATE TABLE `computerAlertSettings` (
`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
`checksJson` text DEFAULT '{}' NOT NULL,
`updatedBy` text,
`createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
`updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
