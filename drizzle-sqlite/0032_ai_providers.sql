CREATE TABLE `aiProviders` (
<<<<<<< HEAD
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
=======
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `name` text DEFAULT 'Groq' NOT NULL,
  `provider` text DEFAULT 'groq' NOT NULL,
  `apiBaseUrl` text DEFAULT 'https://api.groq.com/openai/v1/chat/completions' NOT NULL,
  `model` text DEFAULT 'openai/gpt-oss-120b' NOT NULL,
  `apiTokenEncrypted` text,
  `temperature` real DEFAULT 0.3 NOT NULL,
  `topP` real,
  `maxTokens` integer DEFAULT 2048 NOT NULL,
  `extraPayloadJson` text,
  `isActive` integer DEFAULT false NOT NULL,
  `isDefault` integer DEFAULT false NOT NULL,
  `requestCount` integer DEFAULT 0 NOT NULL,
  `lastRequestAt` integer,
  `lastError` text,
  `createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
  `updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);--> statement-breakpoint
INSERT INTO `aiProviders` (`name`, `provider`, `apiBaseUrl`, `model`, `apiTokenEncrypted`, `temperature`, `topP`, `maxTokens`, `extraPayloadJson`, `isActive`, `isDefault`, `requestCount`, `lastRequestAt`, `lastError`, `createdAt`, `updatedAt`)
SELECT 'Groq', `provider`, `apiBaseUrl`, `model`, `apiTokenEncrypted`, `temperature`, 1, `maxCompletionTokens`, NULL, `enabled`, `enabled`, `requestCount`, `lastRequestAt`, `lastError`, `createdAt`, `updatedAt` FROM `groqAiSettings`;--> statement-breakpoint
DROP TABLE `groqAiSettings`;
>>>>>>> 901316c1ec8ea3a31088f55c4fbed0d53c42bbfd
