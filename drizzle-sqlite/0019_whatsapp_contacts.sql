CREATE TABLE `whatsappContacts` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `phone` text NOT NULL,
  `lid` text,
  `name` text,
  `notify` text,
  `username` text,
  `createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
  `updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `whatsappContacts_phone_unique` ON `whatsappContacts` (`phone`);
--> statement-breakpoint
CREATE TABLE `whatsappContactSyncState` (
  `id` integer PRIMARY KEY NOT NULL,
  `initialSnapshotCompletedAt` integer,
  `lastSyncAt` integer,
  `lastError` text
);
--> statement-breakpoint
INSERT INTO `whatsappContacts` (`phone`, `name`, `createdAt`, `updatedAt`)
SELECT
  m.`conversationId`,
  (
    SELECT NULLIF(TRIM(m2.`contactName`), '')
    FROM `whatsappMessages` m2
    WHERE m2.`conversationId` = m.`conversationId`
      AND m2.`contactName` IS NOT NULL
      AND TRIM(m2.`contactName`) != ''
    ORDER BY m2.`createdAt` DESC, m2.`id` DESC
    LIMIT 1
  ),
  MAX(m.`createdAt`),
  MAX(m.`createdAt`)
FROM `whatsappMessages` m
WHERE m.`conversationId` NOT LIKE '%@g.us'
  AND m.`conversationId` GLOB '[0-9]*'
GROUP BY m.`conversationId`;
