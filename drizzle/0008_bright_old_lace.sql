CREATE TABLE `printerCollectionStates` (
	`id` int AUTO_INCREMENT NOT NULL,
	`deviceId` int NOT NULL,
	`status` enum('ok','not_reported','unsupported','communication_error','stale') NOT NULL,
	`lastAttemptAt` timestamp NOT NULL DEFAULT (now()),
	`lastSuccessAt` timestamp,
	`errorCode` varchar(80),
	`errorMessage` text,
	`durationMs` int,
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `printerCollectionStates_id` PRIMARY KEY(`id`),
	CONSTRAINT `printerCollectionStates_deviceId_unique` UNIQUE(`deviceId`)
);
