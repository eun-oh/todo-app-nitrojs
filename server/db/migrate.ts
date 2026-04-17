import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { createDb } from "./client.ts";

const dbPath = resolve(process.env.DATABASE_URL ?? "./.data/todos.db");
mkdirSync(dirname(dbPath), { recursive: true });

const { db, sqlite } = createDb(dbPath);
migrate(db, { migrationsFolder: "./server/db/migrations" });
sqlite.close();

console.log(`[db] migrations applied against ${dbPath}`);
