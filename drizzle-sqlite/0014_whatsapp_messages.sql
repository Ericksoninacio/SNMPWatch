CREATE TABLE `whatsappMessages` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `waMessageId` text,
  `direction` text NOT NULL,
  `remotePhone` text NOT NULL,
  `snmpUserId` integer REFERENCES `users`(`id`) ON DELETE SET NULL,
  `snmpUserName` text,
  `contactName` text,
  `content` text NOT NULL,
  `status` text NOT NULL,
  `failureReason` text,
  `createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `whatsappMessages_wa_id_unique` ON `whatsappMessages` (`waMessageId`);
--> statement-breakpoint
CREATE INDEX `whatsappMessages_phone_created_idx` ON `whatsappMessages` (`remotePhone`, `createdAt`);
