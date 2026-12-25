CREATE TABLE `userVacations` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `userId` integer NOT NULL,
  `startDate` text NOT NULL,
  `endDate` text NOT NULL,
  `createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
  FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `userVacations_user_idx` ON `userVacations` (`userId`);