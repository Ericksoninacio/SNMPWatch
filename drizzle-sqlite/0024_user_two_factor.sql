ALTER TABLE `users` ADD `twoFactorEnabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `twoFactorSecret` text;--> statement-breakpoint
ALTER TABLE `users` ADD `twoFactorPendingSecret` text;--> statement-breakpoint
ALTER TABLE `users` ADD `twoFactorConfirmedAt` integer;
--> statement-breakpoint
UPDATE `users`
SET
  `twoFactorEnabled` = COALESCE((SELECT `enabled` FROM `userTwoFactor` WHERE `userId` = `users`.`id`), 0),
  `twoFactorSecret` = (SELECT `secretEncrypted` FROM `userTwoFactor` WHERE `userId` = `users`.`id`),
  `twoFactorConfirmedAt` = CASE
    WHEN COALESCE((SELECT `enabled` FROM `userTwoFactor` WHERE `userId` = `users`.`id`), 0) = 1
      THEN COALESCE((SELECT `updatedAt` FROM `userTwoFactor` WHERE `userId` = `users`.`id`), `users`.`updatedAt`)
    ELSE NULL
  END
WHERE EXISTS (SELECT 1 FROM `userTwoFactor` WHERE `userId` = `users`.`id`);
