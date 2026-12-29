# RentWise

Projet en équipe de 2.

## Structure

| Dossier | Rôle | Stack |
|---------|------|--------------|
| `web/`  | Front-end | Next.js |
| `api/`  | API back-end | Express + TypeScript, `pg` |
| `ai/`   | Service IA | Flask (Python) |

Chaque dossier a ses commandes ci-dessous (ou dans son propre README).
Ce qui a été fait, tâche par tâche : [docs/journal.md](docs/journal.md).

## Démarrage

```bash
git clone https://github.com/taoufikhamza9-create/rentwise.git
cd rentwise
cp .env.example .env   # SEULEMENT si tu n'as pas encore de .env (sinon il est écrasé), puis remplir les valeurs
```

### API (Node 22+)

Sous Windows PowerShell 5.1, taper les commandes une par une (`&&` n'existe pas).

```bash
cd api
npm install
npm run migrate   # crée les tables dans la base de DATABASE_URL
npm run db:seed   # comptes de démo admin@, manager@, tenant@example.com (mot de passe : SEED_PASSWORD)
npm run dev       # http://localhost:4000/health -> {"status":"ok","db":"ok"}
npm test
```

Bouton « Tester la démo » de la page de connexion : il faut `DEMO_LOGIN=true` côté API (`.env` en local, variables
Railway en ligne) et les comptes créés par `npm run db:seed`. Sans cette variable, l'API refuse et la page l'indique.

## Règles de travail

- `main` est protégée : on passe par une branche + Pull Request.
- Nommage des branches : `feat/...`, `fix/...`, `chore/...`.
- Ne jamais committer `.env` ni de secrets.
