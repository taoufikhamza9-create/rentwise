import dns from "node:dns";
import { attachDatabasePool } from "@vercel/functions";
import { Pool } from "pg";
import { env } from "./env";

// IPv4 d'abord : sur Railway (hébergeur jusqu'en décembre 2026), la connexion IPv6 vers Neon part dans le vide
// et finit en ETIMEDOUT. Constaté au déploiement du 3 décembre 2026.
dns.setDefaultResultOrder("ipv4first");

// Un seul pool de connexions pour toute l'API.
// Neon exige SSL : la DATABASE_URL contient déjà ?sslmode=require.
export const pool = new Pool({
  connectionString: env.databaseUrl,
  max: 5,
  idleTimeoutMillis: 5000,
});

// Vercel met l'instance en pause après la réponse : les connexions inactives doivent être fermées avant,
// sinon la requête suivante pourrait en reprendre une que Neon a déjà coupée. Sans effet hors de Vercel.
attachDatabasePool(pool);

// Sans ce handler, une coupure de Neon (mise en veille, redémarrage) fait
// planter tout le processus Node. Ici on journalise et le pool se reconnecte.
pool.on("error", (err) => {
  console.error("Connexion PostgreSQL perdue", err.message);
});

// Rappel (CLAUDE.md) : requêtes paramétrées uniquement.
//   pool.query("SELECT * FROM users WHERE id = $1", [id])
// Jamais de concaténation de chaînes dans le SQL.
