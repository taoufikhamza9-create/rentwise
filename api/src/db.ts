import { Pool } from "pg";
import { env } from "./env";

// Un seul pool de connexions pour toute l'API.
// Neon exige SSL : la DATABASE_URL contient déjà ?sslmode=require.
export const pool = new Pool({
  connectionString: env.databaseUrl,
  max: 5,
});

// Sans ce handler, une coupure de Neon (mise en veille, redémarrage) fait
// planter tout le processus Node. Ici on journalise et le pool se reconnecte.
pool.on("error", (err) => {
  console.error("Connexion PostgreSQL perdue", err.message);
});

// Rappel (CLAUDE.md) : requêtes paramétrées uniquement.
//   pool.query("SELECT * FROM users WHERE id = $1", [id])
// Jamais de concaténation de chaînes dans le SQL.
