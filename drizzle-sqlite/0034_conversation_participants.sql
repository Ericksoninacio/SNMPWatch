CREATE TABLE IF NOT EXISTS `conversation_participants` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`conversationId` text NOT NULL,
	`userId` integer NOT NULL,
	`muted` integer DEFAULT false NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `conversation_participants_conv_user` ON `conversation_participants` (`conversationId`,`userId`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_conv_participants` ON `conversation_participants` (`conversationId`,`userId`);
