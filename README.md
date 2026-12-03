# RentWise

Projet en équipe de 2.

## Structure

| Dossier | Rôle | Stack prévue |
|---------|------|--------------|
| `web/`  | Front-end | Next.js |
| `api/`  | API back-end | Express + TypeScript, `pg` |
| `ai/`   | Service IA | Flask (Python) |

`api/` est en place (voir ci-dessous) ; `web/` et `ai/` ne sont pas encore générés.
Ce qui a été fait, tâche par tâche : [docs/journal.md](docs/journal.md).

## Démarrage

```bash
git clone https://github.com/taoufikhamza9-create/rentwise.git
cd rentwise
cp .env.example .env   # puis remplir les valeurs
```

### API (Node 22+)

```bash
cd api
npm install
npm run migrate   # crée les tables dans la base de DATABASE_URL
npm run dev       # http://localhost:4000/health -> {"status":"ok","db":"ok"}
npm test
```

## Règles de travail

- `main` est protégée : on passe par une branche + Pull Request.
- Nommage des branches : `feat/...`, `fix/...`, `chore/...`.
- Ne jamais committer `.env` ni de secrets.
