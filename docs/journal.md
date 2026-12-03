# Journal des tâches RentWise

Une entrée par tâche, la plus récente en haut. Sert à se souvenir de ce qui a été fait
et à préparer l'oral : chaque choix a sa justification en une ou deux phrases.

Modèle d'entrée :

```
## AAAA-MM-JJ · Titre de la tâche (PR #n) · P1 ou P2
**Objectif** : ce qu'on voulait obtenir.
**Ce qui a été fait** : liste courte.
**Fichiers touchés** : chemins principaux.
**Choix et justification (pour l'oral)** : pourquoi ce choix, ce qu'on répond si on nous demande.
**Comment tester** : commandes et résultat attendu.
**Reste à faire** : ce qui n'est pas dans cette tâche.
```

---

## 2026-12-03 · Squelette de l'API en ligne (PR #2) · P1

**Objectif** : avoir une API Express + TypeScript déployée sur Railway, reliée à la base
Neon, avec une route `/health` qui le prouve. P2 doit pouvoir l'appeler depuis Vercel.

**Ce qui a été fait**
- Projet `api/` : Express 5 + TypeScript, scripts `dev`, `build`, `start`, `migrate`, `test`.
- `src/env.ts` : lit les variables (`DATABASE_URL` obligatoire, `PORT`, `FRONT_URL`).
- `src/db.ts` : un pool `pg` unique vers Neon, avec un gestionnaire d'erreur.
- `GET /health` : lance `SELECT 1`, répond `{ "status": "ok", "db": "ok" }`, ou 503 au format d'erreur du projet si la base ne répond pas.
- 404 et 500 au format `{ "error": { "code", "message" } }`.
- CORS limité à `FRONT_URL` (plusieurs URL possibles, séparées par des virgules).
- Migration `db/migrations/001_init.sql` : `users` (avec le type `user_role`), `properties`, `property_managers`, `audit_logs`, copiés du doc de conception.
- `npm run migrate` : applique les fichiers `.sql` pas encore passés, un par transaction, et les note dans `schema_migrations`.
- `railway.json` : build `npm run build`, démarrage `npm start`, healthcheck sur `/health`.
- 3 tests (`npm test`) : 404 au bon format, CORS accepte le front, CORS refuse un autre site.

**Fichiers touchés** : `api/package.json`, `api/tsconfig.json`, `api/railway.json`,
`api/src/{env,db,app,index,migrate}.ts`, `api/src/routes/health.ts`,
`api/db/migrations/001_init.sql`, `api/test/*`, `.env.example`, `CLAUDE.md`, `README.md`.

**Choix et justification (pour l'oral)**
- *Dépendances* : `express`, `pg`, `cors` ; en dev `typescript`, `tsx`, `@types/*`. Pas de `dotenv` :
  Node 22 lit le fichier `.env` tout seul (`process.loadEnvFile`). Pas de framework de test : `node:test` est intégré à Node.
- *`app.ts` séparé de `index.ts`* : on peut tester l'application sans ouvrir un vrai port ni une vraie base.
- *Script de migration maison plutôt qu'un outil* : 50 lignes qu'on peut expliquer, cohérent avec « SQL écrit à la main ». La table `schema_migrations` évite de rejouer un fichier.
- *Une transaction par migration* : si un fichier plante, la base reste dans l'état d'avant.
- *`/health` teste la base, pas seulement le serveur* : sinon Railway dirait « en ligne » alors que la base est coupée.
- *`pool.on("error")`* : sans lui, une coupure de Neon (mise en veille) fait planter tout Node. Vérifié en local : base arrêtée → 503, base relancée → de nouveau 200, sans redémarrer l'API.
- *CORS sans credentials* : le JWT voyage dans l'en-tête `Authorization`, pas en cookie (décision 2). CORS ne protège que les navigateurs ; la vraie protection reste l'authentification.
- *UUID avec `gen_random_uuid()`* : natif depuis PostgreSQL 13, pas d'extension à activer ; des identifiants impossibles à deviner (on ne peut pas tester `/tickets/1`, `/tickets/2`...).
- *Seulement 4 tables dans 001* : celles du J1-J2. Les autres arrivent dans 002, 003... quand on en a besoin, chacune relue par P2.

**Comment tester**
- En local : créer `.env` à la racine (copie de `.env.example`, seulement s'il n'existe pas encore) avec `DATABASE_URL`, puis dans `api/` : `npm install`, `npm run migrate`, `npm run dev`, ouvrir http://localhost:4000/health.
- `npm test` dans `api/` : 3 tests verts (pas besoin de base).
- En ligne : `https://<service>.up.railway.app/health` doit répondre `{"status":"ok","db":"ok"}`.

**Reste à faire** : connexion JWT (J2), middleware `requireRole` + filtre par propriétaire
(écrit par l'équipe), tables `units`, `leases`, `rent_periods`, `tickets`... dans les migrations suivantes.
À mettre dans la prochaine migration (`002_...`, décidé le 2026-12-03 après la relecture d'Anas) :
un index sur `property_managers(user_id)` (toutes les requêtes MANAGER filtrent par ce champ)
et un `CHECK` sur `audit_logs.entity_type` (LEASE, PAYMENT, USER, PROPERTY).

---

## 2026-12-03 · Décisions techniques dans CLAUDE.md (PR #1) · P1

**Objectif** : graver les 6 choix techniques tranchés par l'équipe pour ne plus les rediscuter.

**Ce qui a été fait** : section « Décisions techniques » dans `CLAUDE.md`, ligne « Base »
corrigée (migrations SQL, pas Prisma), `GROQ_API_KEY` ajouté dans `.env.example`.

**Fichiers touchés** : `CLAUDE.md`, `.env.example`.

**Choix et justification (pour l'oral)**
1. `pg` + SQL à la main : rien de caché, chaque requête s'explique.
2. JWT en `Authorization: Bearer`, 8 h sans refresh : front et API sur deux domaines, donc pas de cookie cross-site. Risque XSS assumé, parade : jamais de `dangerouslySetInnerHTML`. En production : jeton de 15 min + refresh token en cookie httpOnly.
3. Statut de loyer calculé à la lecture (vue `rent_periods_with_status`) : toujours juste, aucune tâche planifiée.
4. Groq, Gemini en plan B, repli par règles obligatoire : rapide et gratuit, et l'appli marche sans IA.
5. Table `property_managers` : respecte « assigned properties » du brief.
6. Messages de suivi en brouillon relus par le personnel : aucun message faux n'arrive au locataire.

**Comment tester** : rien à exécuter, à relire par P2.
