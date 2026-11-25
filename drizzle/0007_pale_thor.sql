CREATE TABLE `emailNotificationRecipients` (
	`id` int AUTO_INCREMENT NOT NULL,
	`email` varchar(320) NOT NULL,
	`enabled` int NOT NULL DEFAULT 1,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `emailNotificationRecipients_id` PRIMARY KEY(`id`),
	CONSTRAINT `emailNotificationRecipients_email_unique` UNIQUE(`email`)
);
--> statement-breakpoint
CREATE TABLE `emailNotificationSettings` (
	`id` int AUTO_INCREMENT NOT NULL,
	`smtpHost` varchar(255) NOT NULL DEFAULT 'smtp.gmail.com',
	`smtpPort` int NOT NULL DEFAULT 465,
	`security` enum('ssl','starttls') NOT NULL DEFAULT 'ssl',
	`senderEmail` varchar(320) NOT NULL,
	`appPasswordEncrypted` text NOT NULL,
	`enabled` int NOT NULL DEFAULT 0,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `emailNotificationSettings_id` PRIMARY KEY(`id`),
	CONSTRAINT `emailNotificationSettings_sender_email_unique` UNIQUE(`senderEmail`)
);
