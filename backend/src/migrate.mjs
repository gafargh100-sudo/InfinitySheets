import { readFile } from "node:fs/promises";
import pg from "pg";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.PGSSL === "disable" ? false : { rejectUnauthorized: true },
  max: 1
});
try {
  for (const name of ["001_initial.sql", "002_manual_usdt.sql"]) {
    const sql = await readFile(new URL("../migrations/" + name, import.meta.url), "utf8");
    await pool.query(sql);
  }
  process.stdout.write("INFINITY SHEETS database migrations applied.\\n");
} finally {
  await pool.end();
}
