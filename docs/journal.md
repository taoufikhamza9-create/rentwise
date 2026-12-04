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

## 2026-12-04 · Service Flask sans IA : règles, JSON du contrat, pytest (PR #7) · P2

**Objectif** : les 3 routes `/ai/severity`, `/ai/checklist`, `/ai/status-update` répondent un JSON valide,
uniquement avec des règles (pas encore de LLM), testées avec pytest.

**Ce qui a été fait**
- `ai/rules.py` : fonctions pures, sans Flask.
  - Gravité par mots-clés (français et anglais, sans tenir compte des majuscules ni des accents) : le niveau le plus haut trouvé l'emporte.
    Sans mot-clé, valeur par défaut de la catégorie (ELECTRICAL → MEDIUM, sinon LOW).
  - Checklist fixe par catégorie et avertissements de sécurité toujours présents. Si URGENT : uniquement des gestes de protection, aucune vérification à faire soi-même.
  - Messages de suivi à trous, un par statut.
- `ai/app.py` : les 3 routes en POST, vérification du corps (champs obligatoires, types, valeurs permises) → 400 `VALIDATION_ERROR`.
- Chaque réponse porte `source: "RULES"` (au J4 : `"LLM"`).
- `ai/tests/test_app.py` : 63 tests (clé interne, format exact de chaque réponse, dangers → URGENT, exemples du cahier des charges, entrées invalides).

**Format des réponses** (enums en anglais, majuscules)
- `/ai/severity` : `{ title, description, category, location? }` → `{ severity, rationale, risk_signals, source }`
- `/ai/checklist` : `{ title, description, category, severity }` → `{ steps, safety_warnings, source }`
- `/ai/status-update` : `{ ticket_ref, status, scheduled_window?, technician_name?, note? }` → `{ message, source }`
- Catégories : PLUMBING, ELECTRICAL, HVAC, APPLIANCE, LOCK_ACCESS, STRUCTURAL, GENERAL.
- Gravités : LOW, MEDIUM, HIGH, URGENT.
- Statuts : OPEN, TROUBLESHOOTING, SCHEDULED, IN_PROGRESS, RESOLVED, CLOSED, CANCELLED.

**Fichiers touchés** : `ai/rules.py`, `ai/app.py`, `ai/tests/test_app.py`, `ai/pytest.ini`, `ai/requirements-dev.txt`.

**Choix et justification (pour l'oral)**
- *Règles avant le LLM* : elles servent de repli et, au J4, de plancher : gravité finale = max(LLM, règles).
  Un danger détecté par mot-clé ne peut donc jamais redescendre à LOW, même si le LLM se trompe.
- *Le texte l'emporte sur la catégorie* : « fil dénudé » donne URGENT même si le locataire a choisi GENERAL.
- *Mots-clés précis plutôt que larges* : « lent » a été retiré, car il se trouve aussi dans « silent » ou « excellent » ; « pas d'eau » aussi, car il se trouve dans « pas d'eau chaude ».
- *Rien d'inventé dans les messages* : le créneau et le nom de l'intervenant n'apparaissent que si l'API les envoie ;
  sinon « Nous vous informerons du créneau dès qu'il sera fixé ». Un test le vérifie.
- *Checklist URGENT sans bricolage* : on ne propose pas de vérifier un disjoncteur quand ça fait des étincelles.
- *Validation à la main, sans bibliothèque* : une petite fonction `read_body` suffit pour 3 routes.
- *Dépendance* : `pytest` en développement seulement (`requirements-dev.txt`), rien de nouveau en production.

**Comment tester**
- Dans `ai/` : `pip install -r requirements-dev.txt`, puis `python -m pytest -q` → 63 tests verts.
- `flask --app app run`, puis en PowerShell :
  `Invoke-RestMethod -Method Post -Uri http://localhost:5000/ai/severity -Headers @{ "X-Internal-Key" = "VOTRE_CLE" } -ContentType "application/json" -Body '{"title":"Radiateur","description":"Le radiateur ne chauffe pas","category":"HVAC"}'`
  → `severity: HIGH`. Sans l'en-tête → 401.

**Reste à faire** : J4 : LLM (Groq) dans Flask avec gravité = max(LLM, règles) ; côté API, le client vers Flask
(délai de 8 s, Zod, repli `FALLBACK`). P1 : utiliser les mêmes valeurs de catégories, gravités et statuts dans la migration des tickets.

---

## 2026-12-03 · Connexion par JWT (PR #6) · P1

**Objectif** : se connecter avec un e-mail et un mot de passe, recevoir un jeton, et que l'API sache
qui appelle (`req.user`) sur les routes protégées.

**Ce qui a été fait**
- `POST /api/auth/login` `{ email, password }` → `{ token, user }`. Mot de passe vérifié avec bcrypt,
  jeton JWT signé HS256, valable 8 h, sans refresh token (décision 2).
- Middleware `requireAuth` : lit `Authorization: Bearer <jeton>`, vérifie signature et expiration,
  remplit `req.user = { id, role }`. Sinon 401 `UNAUTHENTICATED`.
- `GET /api/auth/me` : profil de l'utilisateur connecté (relu en base).
- `npm run db:seed` : un compte fictif par rôle (`admin@example.com`, `manager@example.com`, `tenant@example.com`),
  mot de passe lu dans `SEED_PASSWORD`. Relançable sans doublon.
- `JWT_SECRET` devient obligatoire au démarrage (déjà présent dans Railway).
- 5 tests (`test/auth.test.ts`) sans vraie base : `pool.query` est remplacé par un faux.
- Nouvelles dépendances (annoncées) : `bcryptjs`, `jsonwebtoken`, et `@types/jsonwebtoken` en dev.

**Fichiers touchés** : `api/src/auth/jwt.ts`, `api/src/auth/requireAuth.ts`, `api/src/routes/auth.ts`,
`api/src/seed.ts`, `api/src/app.ts`, `api/src/env.ts`, `api/package.json`, `api/test/auth.test.ts`,
`api/test/setup.ts`, `.env.example`, `README.md`.

**Choix et justification (pour l'oral)**
- *JWT de 8 h sans refresh* : « Jeton de 8 h, la durée d'une journée de travail, stocké côté front.
  En production, on passerait à un jeton de 15 min avec un refresh token en cookie httpOnly. »
- *bcrypt* : le mot de passe n'est jamais stocké, seulement son hash salé et volontairement lent (coût 10),
  ce qui rend une attaque par force brute coûteuse si la base fuit. `bcryptjs` est en pur JavaScript :
  rien à compiler, ça s'installe pareil sous Windows et sur Railway.
- *Même erreur 401 pour e-mail inconnu, mauvais mot de passe et compte désactivé*, et un bcrypt fait même
  quand l'e-mail n'existe pas : on ne révèle pas quels e-mails ont un compte.
- *Le jeton ne contient que l'id (`sub`) et le rôle*, jamais d'e-mail ni de donnée perso : un JWT se lit sans clé
  (il est signé, pas chiffré).
- *HS256 imposé à la vérification* : un jeton signé avec un autre algorithme est refusé.
- *Pas d'inscription publique* : les comptes sont créés par le seed (puis par l'ADMIN). Un locataire ne
  s'inscrit pas seul, il est rattaché à un bail.
- *Pas de route logout* : rien à effacer côté serveur, le front oublie le jeton.
- *`requireAuth` s'arrête à « qui es-tu »* : le contrôle du rôle et de la propriété (`requireRole`, filtre par bien)
  vient après, écrit par Rachiid.
- *Mot de passe du seed dans une variable* : le dépôt est public, aucun mot de passe dans le code.

**Comment tester**
1. Dans `api/` : `npm test` (8/8) et `npm run build`.
2. Mettre `SEED_PASSWORD=...` dans `.env`, puis `npm run db:seed`, puis `npm run dev`.
3. PowerShell :
   `$r = Invoke-RestMethod -Method Post -Uri http://localhost:4000/api/auth/login -ContentType "application/json" -Body '{"email":"admin@example.com","password":"VOTRE_SEED_PASSWORD"}'`
   puis `Invoke-RestMethod -Uri http://localhost:4000/api/auth/me -Headers @{ Authorization = "Bearer $($r.token)" }`
   → le profil ADMIN. Sans l'en-tête → erreur 401.

**Reste à faire** : `requireRole` + filtres par propriétaire (Rachiid), page de connexion côté front,
création de comptes par l'ADMIN, seed des biens et baux quand leurs tables existeront.

---

## 2026-12-03 · Mise en ligne de l'API sur Railway (PR #5) · P1

**Objectif** : `/health` qui répond `ok` en ligne. C'est fait : https://rentwise-production-95d04e93.up.railway.app/health
renvoie `{"status":"ok","db":"ok"}`.

**Ce qui a été fait**
- Réglages Railway du service `rentwise` : Root Directory `api`, Config file path `/api/railway.json`,
  Watch Paths `/api/**`, variables `DATABASE_URL`, `JWT_SECRET`, `FRONT_URL`, `PORT=8080`, domaine public sur le port 8080.
- `api/src/db.ts` : `dns.setDefaultResultOrder("ipv4first")`. Cette ligne remplace la variable Railway `NODE_OPTIONS`
  qui a servi à débloquer la mise en ligne.

**Fichiers touchés** : `api/src/db.ts`, `docs/journal.md`.

**Problèmes rencontrés et leur cause (utile à l'oral)**
1. « Railpack failed to prepare the build » : Root Directory pas réglé, Railway construisait depuis la racine du dépôt (pas de `package.json`).
2. Réglages sans effet : sur Railway, un changement de Settings ou de Variables reste « en attente » tant qu'on ne clique pas sur **Deploy**.
3. Crash en boucle « Variable d'environnement manquante : DATABASE_URL » : le `.env` du PC n'est jamais envoyé, il faut saisir les variables dans Railway.
   C'est voulu : `env.ts` refuse de démarrer sans base, plutôt que de planter plus tard.
4. « Application failed to respond » : le domaine visait un autre port que celui écouté par l'API. Fixé à 8080 des deux côtés.
5. `/health` en 503 avec `AggregateError [ETIMEDOUT]` : Node essayait Neon en IPv6, que Railway ne fait pas sortir. Corrigé en forçant IPv4.

**Comment tester** : ouvrir l'URL `/health` ci-dessus. Pour la PR : `npm test` dans `api/` (3/3) et `npm run build`.

**Reste à faire** : après le merge de cette PR, supprimer la variable `NODE_OPTIONS` dans Railway, puis vérifier que `/health` reste à `ok`.
Mettre l'URL Vercel dans `FRONT_URL` quand le front sera déployé.

---

## 2026-12-03 · Squelette du service IA Flask (PR #4) · P2

**Objectif** : avoir le service Flask déployé sur Railway, joignable uniquement par l'API,
avant d'écrire les routes `/ai/severity`, `/ai/checklist`, `/ai/status-update`.

**Ce qui a été fait**
- `GET /health` ouvert : `{ "status": "ok" }` (même forme que le `/health` de l'API).
- Contrôle `X-Internal-Key` sur toutes les routes `/ai/*` (`before_request`) : clé absente ou fausse → 401.
  Si `INTERNAL_API_KEY` n'est pas configurée, tout est refusé.
- 404, 405 et 500 au format `{ "error": { "code", "message" } }` au lieu des pages HTML de Flask.
- `Procfile` : `gunicorn app:app --bind 0.0.0.0:$PORT` pour Railway.
- Port local lu dans `AI_PORT` (5000 par défaut, comme `.env.example`).
- `requirements.txt` réencodé en UTF-8 (`pip freeze` sous PowerShell l'avait écrit en UTF-16).

**Fichiers touchés** : `ai/app.py`, `ai/requirements.txt`, `ai/Procfile`, `ai/.gitignore`.

**Choix et justification (pour l'oral)**
- *Dépendances* : `Flask` et `gunicorn` (serveur de production ; le serveur intégré de Flask n'est fait que pour le développement).
- *Clé interne plutôt que JWT* : Flask n'est appelé que par l'API, jamais par le front. Le JWT de l'utilisateur n'est pas transmis à Flask.
- *`hmac.compare_digest`* : comparaison en temps constant, on ne peut pas deviner la clé en mesurant le temps de réponse.
- *Refus si la clé n'est pas configurée* : un oubli de variable sur Railway ferme le service au lieu de l'ouvrir à tous.
- *Erreurs en JSON* : la validation Zod côté API reçoit toujours du JSON et bascule proprement sur le repli.
- *Clés différentes en local et en production* : une fuite de la clé locale n'ouvre pas le service déployé.

**Comment tester**
- Dans `ai/` : `flask --app app run`, puis http://localhost:5000/health → `{"status":"ok"}`.
- Une route `/ai/...` sans en-tête `X-Internal-Key` → 401 au format d'erreur du projet.
- En ligne : `https://<service>.up.railway.app/health` → `{"status":"ok"}`.

**Reste à faire** : les 3 routes IA (appel Groq, réponses JSON strictes) ; côté API, le client
vers Flask (délai 8 s, Zod, repli `source = 'FALLBACK'`), avec `AI_SERVICE_URL` et
`INTERNAL_API_KEY` facultatives dans `api/src/env.ts` : sans elles, on passe directement au repli.

---

## 2026-12-03 · Squelette du front Next.js (PR #3) · P2

**Objectif** : avoir le front Next.js + TypeScript (App Router) dans `web/`, prêt à déployer sur Vercel.

**Ce qui a été fait**
- Projet `web/` généré avec `create-next-app` (TypeScript, App Router, ESLint, dossier `src/`).
- Restes du modèle retirés : page d'accueil minimale « RentWise », titre RentWise, `lang="fr"`, README court.
- `next.config.ts` : seul le bloc `turbopack` qui charge Tailwind est gardé
  (`cacheComponents` et `partialPrefetching` retirés).

**Fichiers touchés** : `web/` (surtout `src/app/layout.tsx`, `src/app/page.tsx`, `next.config.ts`, `README.md`).

**Choix et justification (pour l'oral)**
- *Dépendances* : `tailwindcss` et `@tailwindcss/turbopack` (styles), police Geist via `next/font/google`.
- *Pas de `cacheComponents` ni `partialPrefetching`* : non demandés, et nos appels à l'API se font
  côté client (JWT dans le navigateur), donc ces optimisations serveur n'apportent rien.
- *Tailwind sans `postcss.config`* : la règle `turbopack` sur `*.css` suffit à le charger.

**Comment tester**
- Dans `web/` : `npm run dev`, puis http://localhost:3000 affiche « RentWise ».
- `npm run build` et `npm run lint` passent sans erreur.
- Vercel : Root Directory = `web`, variable `NEXT_PUBLIC_API_URL`.

**Reste à faire** : pages de connexion et par rôle, appels à l'API avec le JWT.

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
