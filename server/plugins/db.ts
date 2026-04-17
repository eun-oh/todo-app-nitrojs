import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { definePlugin } from "nitro";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { createDb } from "~/server/db/client.ts";

export default definePlugin((nitroApp) => {
  const dbPath = resolve(process.env.DATABASE_URL ?? "./.data/todos.db");
  mkdirSync(dirname(dbPath), { recursive: true });

  const { db, sqlite } = createDb(dbPath);
  migrate(db, { migrationsFolder: "./server/db/migrations" });

  nitroApp.db = db;

  if (import.meta.dev) {
    console.log(`[db] ready at ${dbPath}`);
  }

  nitroApp.hooks.hook("close", () => {
    sqlite.close();
  });
});
