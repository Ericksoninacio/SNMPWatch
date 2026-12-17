ALTER TABLE `whatsappMessages` ADD `reactions` text;
--> statement-breakpoint
DELETE FROM `whatsappMessages` WHERE `mediaType` IS NULL AND `mediaFileName` IS NULL AND `content` = '[Imagem]' AND `createdAt` >= 1797500000000;
