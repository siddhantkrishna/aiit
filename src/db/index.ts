import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { securePostgresPoolConfig } from "@/lib/database-connection";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required");
}

export const pool = new Pool(securePostgresPoolConfig(databaseUrl));

export const db = drizzle(pool);