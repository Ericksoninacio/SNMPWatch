CREATE TABLE `deviceIdentitySettings` (
`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
`autoUpdate` integer DEFAULT true NOT NULL,
`updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
