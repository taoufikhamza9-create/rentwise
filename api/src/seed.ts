import bcrypt from "bcryptjs";
import { pool } from "./db";

// npm run db:seed : un compte de démo par rôle.
// Données fictives uniquement (loi 09-08) : noms inventés, domaine example.com réservé aux tests.
// Le mot de passe vient de SEED_PASSWORD (le dépôt est public : jamais de mot de passe dans le code).
// Relancer le script ne crée pas de doublon : il remet à jour nom, rôle et mot de passe.
const ACCOUNTS = [
  { email: "admin@example.com", fullName: "Admin Démo", role: "ADMIN" },
  { email: "manager@example.com", fullName: "Gestionnaire Démo", role: "MANAGER" },
  { email: "tenant@example.com", fullName: "Locataire Démo", role: "TENANT" },
] as const;

async function seed() {
  const password = process.env.SEED_PASSWORD;
  if (!password || password.length < 8) {
    throw new Error("SEED_PASSWORD manquant ou trop court (8 caractères minimum), à mettre dans .env");
  }
  const hash = await bcrypt.hash(password, 10);

  for (const a of ACCOUNTS) {
    await pool.query(
      `INSERT INTO users (email, password_hash, full_name, role)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO UPDATE
         SET password_hash = EXCLUDED.password_hash,
             full_name     = EXCLUDED.full_name,
             role          = EXCLUDED.role,
             is_active     = true`,
      [a.email, hash, a.fullName, a.role],
    );
    console.log(`compte prêt : ${a.email} (${a.role})`);
  }
}

seed()
  .then(() => pool.end())
  .catch(async (err) => {
    console.error(err.message);
    await pool.end();
    process.exit(1);
  });
