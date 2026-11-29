CREATE TABLE `stpSnapshots` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `deviceId` integer NOT NULL UNIQUE,
  `protocol` text NOT NULL,
  `rootBridgeId` text,
  `bridgeId` text,
  `bridgePriority` integer,
  `bridgeMac` text,
  `rootPort` integer,
  `rootPathCost` integer,
  `topologyChanges` integer,
  `lastTopologyChange` text,
  `observedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `stpPorts` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `deviceId` integer NOT NULL,
  `portIndex` integer NOT NULL,
  `portName` text,
  `priority` integer,
  `state` text NOT NULL,
  `role` text,
  `pathCost` integer,
  `designatedBridge` text,
  `observedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stpPorts_device_port` ON `stpPorts` (`deviceId`,`portIndex`);
--> statement-breakpoint
CREATE TABLE `topologyLinks` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `deviceId` integer NOT NULL,
  `localPort` integer NOT NULL,
  `localPortName` text,
  `remoteChassisId` text,
  `remotePortId` text,
  `remoteSystemName` text,
  `remoteManagementAddress` text,
  `capabilities` text,
  `source` text DEFAULT 'lldp' NOT NULL,
  `observedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `topologyLinks_device_port` ON `topologyLinks` (`deviceId`,`localPort`);
