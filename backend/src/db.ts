import { Pool } from "pg";
import dotenv from "dotenv";

dotenv.config({ override: true });

const connectionString = process.env.DATABASE_URL?.trim();

export const pool = connectionString
  ? new Pool({ connectionString })
  : new Pool({
      host: process.env.PGHOST ?? "localhost",
      port: Number(process.env.PGPORT ?? 5432),
      user: process.env.PGUSER ?? "postgres",
      password: String(process.env.PGPASSWORD ?? ""), // must be a string
      database: process.env.PGDATABASE ?? "beesafe",
    });
