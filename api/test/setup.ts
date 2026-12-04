// Chargé avant les tests (voir le script "test" de package.json).
// URL factice : les tests remplacent pool.query par un faux (voir auth.test.ts).
process.env.DATABASE_URL ??= "postgres://test:test@localhost:5432/test";
process.env.FRONT_URL = "https://rentwise.vercel.app";
process.env.JWT_SECRET = "test-secret-only-for-tests";
