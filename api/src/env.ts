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
  // Service IA Flask (facultatif) : sans ces deux variables, l'API n'appelle pas Flask
  // et utilise directement le repli par règles (source = 'FALLBACK'). Rien ne casse.
  aiServiceUrl: process.env.AI_SERVICE_URL?.replace(/\/+$/, "") || null,
  internalApiKey: process.env.INTERNAL_API_KEY || null,
  // Bouton « Tester la démo » de la page de connexion (POST /api/auth/demo) : ouvre un compte de démo sans mot de passe.
  // Fermé par défaut : seulement si DEMO_LOGIN vaut exactement "true", sur une base de données fictives.
  demoLogin: process.env.DEMO_LOGIN === "true",
};
