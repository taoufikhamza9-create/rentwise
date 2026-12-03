import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pool } from "./db";

// Applique, dans l'ordre, les fichiers db/migrations/*.sql pas encore passés.
// La table schema_migrations retient ceux déjà appliqués : relancer ne refait rien.
async function migrate() {
  const dir = path.join(__dirname, "..", "db", "migrations");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();

  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename   text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
  const { rows } = await pool.query<{ filename: string }>("SELECT filename FROM schema_migrations");
  const done = new Set(rows.map((r) => r.filename));

  for (const file of files) {
    if (done.has(file)) {
      console.log(`déjà appliquée : ${file}`);
      continue;
    }
    const sql = readFileSync(path.join(dir, file), "utf8");
    const client = await pool.connect();
    try {
      // Une transaction par fichier : tout passe, ou rien.
      await client.query("BEGIN");
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [file]);
      await client.query("COMMIT");
      console.log(`appliquée : ${file}`);
    } catch (err) {
      await client.query("ROLLBACK");
      throw new Error(`Échec de ${file} : ${(err as Error).message}`);
    } finally {
      client.release();
    }
  }
}

migrate()
  .then(() => pool.end())
  .catch(async (err) => {
    console.error(err.message);
    await pool.end();
    process.exit(1);
  });
