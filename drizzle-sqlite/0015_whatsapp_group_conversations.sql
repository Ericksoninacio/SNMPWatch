ALTER TABLE `whatsappMessages` ADD `conversationId` text DEFAULT '' NOT NULL;
--> statement-breakpoint
UPDATE `whatsappMessages` SET `conversationId` = `remotePhone` WHERE `conversationId` = '';
--> statement-breakpoint
ALTER TABLE `whatsappMessages` ADD `senderName` text;
--> statement-breakpoint
CREATE INDEX `whatsappMessages_conversation_created_idx` ON `whatsappMessages` (`conversationId`, `createdAt`);
