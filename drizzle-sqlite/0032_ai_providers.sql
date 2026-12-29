CREATE TABLE `aiProviders` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`provider` text NOT NULL,
	`apiBaseUrl` text NOT NULL,
	`model` text NOT NULL,
	`apiTokenEncrypted` text,
	`temperature` real DEFAULT 0.3 NOT NULL,
	`maxCompletionTokens` integer DEFAULT 2048 NOT NULL,
	`topP` real DEFAULT 1 NOT NULL,
	`extraPayloadJson` text,
	`isActive` integer DEFAULT false NOT NULL,
	`isDefault` integer DEFAULT false NOT NULL,
	`requestCount` integer DEFAULT 0 NOT NULL,
	`lastRequestAt` integer,
	`lastError` text,
	`createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `aiProviders_name_unique` ON `aiProviders` (`name`);
