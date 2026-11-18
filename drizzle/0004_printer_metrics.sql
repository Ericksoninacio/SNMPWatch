CREATE TABLE `deviceMetrics` (
  `id` int AUTO_INCREMENT NOT NULL,
  `deviceId` int NOT NULL,
  `category` varchar(40) NOT NULL,
  `metricKey` varchar(120) NOT NULL,
  `label` varchar(160) NOT NULL,
  `valueNumeric` int,
  `valueText` varchar(255),
  `unit` varchar(32),
  `observedAt` timestamp NOT NULL DEFAULT (now()),
  CONSTRAINT `deviceMetrics_id` PRIMARY KEY(`id`),
  CONSTRAINT `deviceMetrics_device_metric_key` UNIQUE(`deviceId`,`metricKey`)
);
