import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

// Chargé avant les tests (voir le script "test" de package.json).

// Tests de routes (CLAUDE.md) : sur la branche Neon de test, jamais sur la base de la démo.
// Du .env, on ne lit que TEST_DATABASE_URL ; DATABASE_URL (démo) n'est jamais utilisée par les tests.
if (!process.env.TEST_DATABASE_URL) {
  for (const file of [".env", "../.env"]) {
    if (existsSync(file)) {
      const url = parseEnv(readFileSync(file, "utf8")).TEST_DATABASE_URL;
      if (url) process.env.TEST_DATABASE_URL = url;
      break;
    }
  }
}

// Sans TEST_DATABASE_URL : URL factice. Les tests qui ont besoin d'une base sont alors sautés,
// les autres remplacent pool.query par un faux (voir auth.test.ts).
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://test:test@localhost:5432/test";
process.env.FRONT_URL = "https://rentwise.vercel.app";
process.env.JWT_SECRET = "test-secret-only-for-tests";

// Pas d'appel à Flask pendant les tests de routes : le repli par règles est utilisé (source = 'FALLBACK').
// Le client IA est testé à part, contre un faux Flask (test/aiClient.test.ts).
process.env.AI_SERVICE_URL = "";
process.env.INTERNAL_API_KEY = "";
