CREATE TABLE `networkRanges` (
  `id` int AUTO_INCREMENT NOT NULL,
  `cidr` varchar(18) NOT NULL,
  `name` varchar(120),
  `description` text,
  `enabled` int NOT NULL DEFAULT 1,
  `lastDiscoveryAt` timestamp,
  `createdAt` timestamp NOT NULL DEFAULT (now()),
  `updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `networkRanges_id` PRIMARY KEY(`id`),
  CONSTRAINT `networkRanges_cidr_unique` UNIQUE(`cidr`)
);
