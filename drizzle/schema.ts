import {
  int,
  mysqlEnum,
  mysqlTable,
  uniqueIndex,
  text,
  timestamp,
  varchar,
  double,
} from "drizzle-orm/mysql-core";

export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export const devices = mysqlTable("devices", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 160 }).notNull(),
  ipAddress: varchar("ipAddress", { length: 45 }).notNull(),
  port: int("port").default(161).notNull(),
  deviceType: mysqlEnum("deviceType", [
    "printer",
    "network",
    "router",
    "access_point",
    "ups",
    "server",
    "facial",
    "thermostat",
    "other",
  ])
    .default("other")
    .notNull(),
  manufacturer: varchar("manufacturer", { length: 120 }),
  model: varchar("model", { length: 160 }),
  location: varchar("location", { length: 200 }),
  department: varchar("department", { length: 120 }),
  groupName: varchar("groupName", { length: 120 }),
  snmpVersion: mysqlEnum("snmpVersion", ["v1", "v2c", "v3"])
    .default("v2c")
    .notNull(),
  snmpCommunity: varchar("snmpCommunity", { length: 160 })
    .default("public")
    .notNull(),
  monitoringIntervalSec: int("monitoringIntervalSec").default(300).notNull(),
  status: mysqlEnum("status", ["unknown", "online", "offline"])
    .default("unknown")
    .notNull(),
  lastSeenAt: timestamp("lastSeenAt"),
  lastCheckedAt: timestamp("lastCheckedAt"),
  lastError: text("lastError"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const deviceMetrics = mysqlTable(
  "deviceMetrics",
  {
    id: int("id").autoincrement().primaryKey(),
    deviceId: int("deviceId").notNull(),
    category: varchar("category", { length: 40 }).notNull(),
    metricKey: varchar("metricKey", { length: 120 }).notNull(),
    label: varchar("label", { length: 160 }).notNull(),
    valueNumeric: double("valueNumeric"),
    valueText: varchar("valueText", { length: 255 }),
    unit: varchar("unit", { length: 32 }),
    observedAt: timestamp("observedAt").defaultNow().notNull(),
  },
  table => ({
    deviceMetricKey: uniqueIndex("deviceMetrics_device_metric_key").on(
      table.deviceId,
      table.metricKey
    ),
  })
);

export const printerCollectionStates = mysqlTable("printerCollectionStates", {
  id: int("id").autoincrement().primaryKey(),
  deviceId: int("deviceId").notNull().unique(),
  status: mysqlEnum("status", [
    "ok",
    "not_reported",
    "unsupported",
    "communication_error",
    "stale",
  ]).notNull(),
  lastAttemptAt: timestamp("lastAttemptAt").defaultNow().notNull(),
  lastSuccessAt: timestamp("lastSuccessAt"),
  errorCode: varchar("errorCode", { length: 80 }),
  errorMessage: text("errorMessage"),
  durationMs: int("durationMs"),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const alerts = mysqlTable("alerts", {
  id: int("id").autoincrement().primaryKey(),
  deviceId: int("deviceId").notNull(),
  type: varchar("type", { length: 80 }).notNull(),
  severity: mysqlEnum("severity", ["info", "warning", "critical"])
    .default("warning")
    .notNull(),
  description: text("description").notNull(),
  status: mysqlEnum("status", ["open", "acknowledged", "resolved"])
    .default("open")
    .notNull(),
  openedAt: timestamp("openedAt").defaultNow().notNull(),
  acknowledgedAt: timestamp("acknowledgedAt"),
  resolvedAt: timestamp("resolvedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const emailNotificationSettings = mysqlTable(
  "emailNotificationSettings",
  {
    id: int("id").autoincrement().primaryKey(),
    smtpHost: varchar("smtpHost", { length: 255 })
      .default("smtp.gmail.com")
      .notNull(),
    smtpPort: int("smtpPort").default(465).notNull(),
    security: mysqlEnum("security", ["ssl", "starttls"])
      .default("ssl")
      .notNull(),
    senderEmail: varchar("senderEmail", { length: 320 }).notNull(),
    appPasswordEncrypted: text("appPasswordEncrypted").notNull(),
    enabled: int("enabled").default(0).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => ({
    senderEmailUnique: uniqueIndex(
      "emailNotificationSettings_sender_email_unique"
    ).on(table.senderEmail),
  })
);

export const emailNotificationRecipients = mysqlTable(
  "emailNotificationRecipients",
  {
    id: int("id").autoincrement().primaryKey(),
    email: varchar("email", { length: 320 }).notNull(),
    enabled: int("enabled").default(1).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => ({
    emailUnique: uniqueIndex("emailNotificationRecipients_email_unique").on(
      table.email
    ),
  })
);

export const weatherSettings = mysqlTable("weatherSettings", {
  id: int("id").autoincrement().primaryKey(),
  enabled: int("enabled").default(1).notNull(),
  latitude: double("latitude").notNull(),
  longitude: double("longitude").notNull(),
  locationName: varchar("locationName", { length: 200 }).notNull(),
  displayName: varchar("displayName", { length: 200 }),
  timezone: varchar("timezone", { length: 80 }).notNull(),
  refreshIntervalMinutes: int("refreshIntervalMinutes").default(30).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const networkRanges = mysqlTable("networkRanges", {
  id: int("id").autoincrement().primaryKey(),
  cidr: varchar("cidr", { length: 18 }).notNull().unique(),
  name: varchar("name", { length: 120 }),
  description: text("description"),
  enabled: int("enabled").default(1).notNull(),
  lastDiscoveryAt: timestamp("lastDiscoveryAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type Device = typeof devices.$inferSelect;
export type InsertDevice = typeof devices.$inferInsert;
export type DeviceMetric = typeof deviceMetrics.$inferSelect;
export type InsertDeviceMetric = typeof deviceMetrics.$inferInsert;
export type PrinterCollectionState =
  typeof printerCollectionStates.$inferSelect;
export type InsertPrinterCollectionState =
  typeof printerCollectionStates.$inferInsert;
export type Alert = typeof alerts.$inferSelect;
export type EmailNotificationSetting =
  typeof emailNotificationSettings.$inferSelect;
export type EmailNotificationRecipient =
  typeof emailNotificationRecipients.$inferSelect;
export type NetworkRange = typeof networkRanges.$inferSelect;
export type InsertNetworkRange = typeof networkRanges.$inferInsert;
export type WeatherSetting = typeof weatherSettings.$inferSelect;
