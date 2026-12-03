// Chargé avant les tests (voir le script "test" de package.json).
// Une URL factice suffit : les routes testées ne lancent aucune requête SQL.
process.env.DATABASE_URL ??= "postgres://test:test@localhost:5432/test";
process.env.FRONT_URL = "https://rentwise.vercel.app";
