import { defineConfig } from "drizzle-kit";

const databasePath =
  process.env.SQLITE_DATABASE_PATH || "./data/snmpwatch.sqlite";

export default defineConfig({
  schema: "./drizzle/schema.ts",
  out: "./drizzle-sqlite",
  dialect: "sqlite",
  dbCredentials: {
    url: databasePath,
  },
});
