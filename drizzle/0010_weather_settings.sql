CREATE TABLE `weatherSettings` (
  `id` int AUTO_INCREMENT NOT NULL,
  `enabled` int NOT NULL DEFAULT 1,
  `latitude` double NOT NULL,
  `longitude` double NOT NULL,
  `locationName` varchar(200) NOT NULL,
  `displayName` varchar(200),
  `timezone` varchar(80) NOT NULL,
  `refreshIntervalMinutes` int NOT NULL DEFAULT 30,
  `createdAt` timestamp NOT NULL DEFAULT (now()),
  `updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
);
