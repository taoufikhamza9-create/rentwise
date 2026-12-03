import { existsSync } from "node:fs";

// En local : lit api/.env, sinon le .env à la racine du dépôt.
// Sur Railway, les variables sont déjà dans process.env : aucun fichier à lire.
for (const file of [".env", "../.env"]) {
  if (existsSync(file)) {
    process.loadEnvFile(file);
    break;
  }
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Variable d'environnement manquante : ${name}`);
  }
  return value;
}

export const env = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: required("DATABASE_URL"),
  // Signe les JWT. Sans lui, l'API refuse de démarrer (plutôt qu'accepter n'importe quel jeton).
  jwtSecret: required("JWT_SECRET"),
  // Plusieurs URL possibles, séparées par des virgules (ex. Vercel + localhost).
  frontUrls: (process.env.FRONT_URL ?? "http://localhost:3000")
    .split(",")
    .map((url) => url.trim())
    .filter(Boolean),
};
