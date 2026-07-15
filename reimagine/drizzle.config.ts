import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./lib/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env.DATABASE_URL || "postgresql://placeholder:placeholder@localhost:5432/reimagine",
  },
  migrations: {
    table: "__reimagine_migrations",
    schema: "public",
  },
  strict: true,
  verbose: true,
});
