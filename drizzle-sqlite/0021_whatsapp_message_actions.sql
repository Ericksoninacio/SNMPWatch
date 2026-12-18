ALTER TABLE `whatsappMessages` ADD `replyToWaMessageId` text;
--> statement-breakpoint
ALTER TABLE `whatsappMessages` ADD `replyToContent` text;
--> statement-breakpoint
ALTER TABLE `whatsappMessages` ADD `replyToSenderName` text;
--> statement-breakpoint
ALTER TABLE `whatsappMessages` ADD `deletedAt` integer;
