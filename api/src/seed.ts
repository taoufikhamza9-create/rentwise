import bcrypt from "bcryptjs";
import { pool } from "./db";
import { type Accounts, seedDemo } from "./seedDemo";

// npm run db:seed : un compte de démo par rôle, quatre locataires de plus, puis les données de démo
// (biens, baux, loyers, paiements, tickets : voir seedDemo.ts).
// Données fictives uniquement (loi 09-08) : noms inventés, domaine example.com réservé aux tests.
// Le mot de passe vient de SEED_PASSWORD (le dépôt est public : jamais de mot de passe dans le code).
// Relancer le script ne crée pas de doublon : il remet à jour nom, rôle et mot de passe des comptes,
// et ne recrée aucune donnée de démo déjà présente.
// Tous les comptes ont le même mot de passe (SEED_PASSWORD).
const ACCOUNTS: { key: keyof Accounts; email: string; fullName: string; role: string }[] = [
  { key: "admin", email: "admin@example.com", fullName: "Admin Démo", role: "ADMIN" },
  { key: "manager", email: "manager@example.com", fullName: "Gestionnaire Démo", role: "MANAGER" },
  { key: "tenant", email: "tenant@example.com", fullName: "Locataire Démo", role: "TENANT" },
  { key: "sara", email: "sara.demo@example.com", fullName: "Sara Démo", role: "TENANT" },
  { key: "youssef", email: "youssef.demo@example.com", fullName: "Youssef Démo", role: "TENANT" },
  { key: "imane", email: "imane.demo@example.com", fullName: "Imane Démo", role: "TENANT" },
  { key: "mehdi", email: "mehdi.demo@example.com", fullName: "Mehdi Démo", role: "TENANT" },
];

async function seed() {
  const password = process.env.SEED_PASSWORD;
  if (!password || password.length < 8) {
    throw new Error("SEED_PASSWORD manquant ou trop court (8 caractères minimum), à mettre dans .env");
  }
  const hash = await bcrypt.hash(password, 10);

  // Une seule transaction : si une règle est violée, rien n'est écrit (ni comptes ni données).
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const accounts = {} as Accounts;
    for (const a of ACCOUNTS) {
      const { rows } = await client.query(
        `INSERT INTO users (email, password_hash, full_name, role)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (email) DO UPDATE
           SET password_hash = EXCLUDED.password_hash,
               full_name     = EXCLUDED.full_name,
               role          = EXCLUDED.role,
               is_active     = true
         RETURNING id`,
        [a.email, hash, a.fullName, a.role],
      );
      accounts[a.key] = rows[0].id;
      console.log(`compte prêt : ${a.email} (${a.role})`);
    }
    await seedDemo(client, accounts);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

seed()
  .then(() => pool.end())
  .catch(async (err) => {
    console.error(err.message);
    await pool.end();
    process.exit(1);
  });
