CREATE TABLE `groqAiSettings` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `enabled` integer DEFAULT false NOT NULL,
  `provider` text DEFAULT 'groq' NOT NULL,
  `apiBaseUrl` text DEFAULT 'https://api.groq.com/openai/v1/chat/completions' NOT NULL,
  `model` text DEFAULT 'openai/gpt-oss-120b' NOT NULL,
  `apiTokenEncrypted` text,
  `temperature` real DEFAULT 0.3 NOT NULL,
  `maxCompletionTokens` integer DEFAULT 2048 NOT NULL,
  `requestCount` integer DEFAULT 0 NOT NULL,
  `lastRequestAt` integer,
  `lastError` text,
  `createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
  `updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
