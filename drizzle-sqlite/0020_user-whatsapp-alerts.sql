ALTER TABLE `users` ADD `phone` text;
--> statement-breakpoint
ALTER TABLE `users` ADD `whatsappAlerts` integer DEFAULT 0 NOT NULL;
