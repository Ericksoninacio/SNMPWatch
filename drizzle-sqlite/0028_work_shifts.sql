CREATE TABLE `workShifts` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `name` text NOT NULL,
  `startTime` text,
  `endTime` text,
  `isActive` integer DEFAULT 1 NOT NULL,
  `createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
  `updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `workShifts_name_unique` ON `workShifts` (`name`);
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `shiftId` integer REFERENCES `workShifts`(`id`);
--> statement-breakpoint
CREATE TABLE `userShiftDays` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `userId` integer NOT NULL,
  `weekday` integer NOT NULL,
  `status` text NOT NULL,
  `createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
  `updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
  FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `userShiftDays_user_weekday` ON `userShiftDays` (`userId`, `weekday`);
--> statement-breakpoint
CREATE TABLE `shiftCoverages` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `coverUserId` integer NOT NULL,
  `coveredUserId` integer NOT NULL,
  `weekday` integer NOT NULL,
  `coverageType` text DEFAULT 'replace' NOT NULL,
  `createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
  FOREIGN KEY (`coverUserId`) REFERENCES `users`(`id`) ON DELETE cascade,
  FOREIGN KEY (`coveredUserId`) REFERENCES `users`(`id`) ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shiftCoverages_cover_covered_weekday` ON `shiftCoverages` (`coverUserId`, `coveredUserId`, `weekday`);
--> statement-breakpoint
INSERT INTO `workShifts` (`name`, `startTime`, `endTime`) VALUES
  ('Administrativo', '07:00', '16:00'),
  ('Turno A', '07:00', '16:00'),
  ('Turno B', '15:30', '00:10'),
  ('Turno C', '23:30', '07:30'),
  ('Folguista', NULL, NULL);