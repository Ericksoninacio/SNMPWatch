ALTER TABLE `devices` MODIFY COLUMN `deviceType` enum('printer','network','router','access_point','ups','server','facial','other') NOT NULL DEFAULT 'other';
