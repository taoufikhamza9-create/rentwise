# RentWise

Projet bootcamp : suivi des baux, loyers et demandes de maintenance.
Trois rôles : ADMIN (bailleur), MANAGER (gestionnaire), TENANT (locataire).
Équipe de 2, démo le 8 décembre 2026. Gel des fonctionnalités le soir du J5.

## Structure
- web/ : Next.js + TypeScript, App Router. Déployé sur Vercel.
- api/ : Express + TypeScript. Source de vérité. Déployé sur Vercel (projet à part, Root Directory : api).
- ai/  : Flask (Python). 3 routes : /ai/severity, /ai/checklist, /ai/status-update. Vercel (projet à part, Root Directory : ai).
- Base : PostgreSQL sur Neon. Schéma dans api/db/migrations/*.sql (SQL écrit à la main, paquet pg, pas d'ORM).

## Commandes
- api/ : npm run dev (port 4000), npm run build, npm start, npm test, npm run migrate (applique api/db/migrations/*.sql)
- [npm run dev] dans web/, [flask --app app run] dans ai/
- [npm run db:seed] : données fictives uniquement (aucune vraie personne, loi 09-08)

## Règles du projet
- Must Have uniquement tant que le Must Have n'est pas fini et déployé.
- Solution la plus simple qui marche et qu'on peut expliquer à l'oral. Pas de nouvelle dépendance sans le dire.
- Si un choix est discutable : proposer 2 options avec avantages et inconvénients, ne pas trancher.
- Répondre en français. Code, noms de tables, routes et champs JSON en anglais.
- Journal : à chaque tâche, ajouter une entrée en haut de docs/journal.md dans la même PR
  (objectif, ce qui a été fait, fichiers touchés, choix et justification pour l'oral, comment tester, reste à faire).
- Une migration déjà appliquée ne se modifie jamais : on ajoute un nouveau fichier (002_..., 003_...).

## Décisions techniques (fixées le 3 décembre 2026)
Tranchées par l'équipe. Ne pas les rediscuter ni proposer d'alternative sans qu'on le demande.
1. Accès base : paquet `pg` + SQL écrit à la main. Pas de Prisma ni d'autre ORM.
   Requêtes paramétrées uniquement ($1, $2…), jamais de concaténation de chaînes.
2. Session : JWT dans l'en-tête `Authorization: Bearer <token>` (front et API sur deux domaines).
   Pas de cookie de session. Risque XSS assumé : jamais de dangerouslySetInnerHTML.
   Un seul jeton de 8 h (une journée de travail), stocké côté front, sans refresh token.
   En production : jeton de 15 min avec un refresh token en cookie httpOnly.
3. Statut de loyer : calculé à la lecture, jamais stocké (pas de colonne status, pas de tâche planifiée).
   OVERDUE = date du jour > due_date + grace_days et amount_paid < amount_due. Calcul dans la vue SQL rent_periods_with_status.
4. Modèle IA : Groq (API compatible OpenAI), Gemini en plan B. Clé dans GROQ_API_KEY, lue par Flask uniquement.
   Le repli par règles reste obligatoire quel que soit le modèle.
5. Portée du gestionnaire : table d'affectation property_managers (gestionnaire ↔ bien).
   Un MANAGER ne voit que les biens où il est affecté ; le reste renvoie 404.
6. Messages de suivi : générés par l'IA (ou gabarit de secours) en brouillon (is_published = false),
   relus et publiés par ADMIN ou MANAGER. Le locataire ne voit que les messages publiés.

## Règles techniques
- Chaque route vérifie le rôle ET la propriété de la donnée (middleware requireRole + filtre par propriétaire).
  Donnée d'un autre locataire ou d'un bien non affecté : 404.
- Cloisonnement (option B, choisie le 4 décembre 2026) : le filtre est dans le WHERE de chaque requête,
  pas dans une fonction séparée. ADMIN : properties.owner_id = id de l'appelant. MANAGER : EXISTS dans
  property_managers. TENANT : via son bail (leases). L'id vient de req.user.id, jamais du corps de la requête.
  Aucune ligne trouvée = 404. Chaque route a un test « un autre utilisateur reçoit 404 ».
  Écritures : UPDATE et DELETE gardent le filtre dans leur WHERE ; un INSERT passe par INSERT ... SELECT ... WHERE <filtre>
  (aucune ligne insérée = 404). Un id de ressource venu du corps (property_id, unit_id, tenant_id) est vérifié comme celui de l'URL.
  TENANT : voit tous ses baux en lecture (historique des loyers et tickets) ; il ne crée un ticket que sur son bail actif.
- Requêtes sur les biens : alias p sur properties, condition PROPERTY_SCOPE et scopeParams(req.user!) en premier
  dans les paramètres (api/src/auth/scope.ts) ; les paramètres de la route commencent donc à $3.
  Logements et baux font la jointure vers properties p pour réutiliser la même condition.
- Un :id d'URL qui n'est pas un UUID valide renvoie 404, jamais 500 (PostgreSQL lève sinon l'erreur 22P02).
  Contrôle fait par un middleware partagé sur :id (P1), pas répété dans chaque route.
  Chaque routeur fait router.param("id", validateId) (api/src/middleware/validateId.ts). Le paramètre d'URL
  s'appelle toujours :id (pas :propertyId) ; un autre id d'URL (ex. :unitId) s'ajoute avec router.param("unitId", validateId).
- Tests de routes : sur une branche Neon séparée (TEST_DATABASE_URL), jamais sur la base de la démo.
- Loyers : une rent_periods se crée un mois à la fois par ADMIN ou MANAGER (POST /api/leases/:id/rent-periods), jamais d'avance
  ni à l'activation du bail. Pas de ON DELETE CASCADE sur rent_periods ni payments. Choix de Rachiid, 6 décembre 2026.
- Les passages de statut de ticket sont définis dans api/src/tickets/ticketTransitions.ts et nulle part ailleurs.
- Tout passage de statut écrit une ligne ticket_events. Toute action sur bail ou paiement écrit audit_logs.
- Le front n'appelle jamais Flask. Seul l'API l'appelle, avec X-Internal-Key.
- Toute réponse de Flask est validée par un schéma Zod. Erreur, délai > 8 s ou JSON invalide :
  solution de secours (règles, checklist fixe, gabarit) et source = 'FALLBACK'.
  Créer un ticket ou changer un statut ne doit jamais échouer à cause de l'IA.
- L'IA ne reçoit que des données de la base et ne doit pas inventer d'horaire, de montant ou de nom.
- Gravité finale = max(gravité IA, gravité des mots-clés) ; sans mot-clé, la gravité de l'IA est gardée (LOW possible).
  Le défaut par catégorie ne sert qu'au repli. Un danger ne descend jamais à LOW. Choix B de Rachiid, 7 décembre 2026.
- Erreurs API au format { "error": { "code": "...", "message": "..." } }.
- Champs JSON de l'API en snake_case, comme les colonnes SQL (full_name, start_date) : pas d'alias dans les SELECT. Choix de Rachiid, 6 décembre 2026.
- Front : pages du locataire sous /portal, du personnel (ADMIN, MANAGER) sous /manage ; / redirige selon le rôle. Choix de Rachiid, 6 décembre 2026.
- Secrets uniquement dans les variables d'environnement, jamais dans le code ni dans Git.

## Répartition
- P1 (blocs A1 + B1) : auth, rôles, cloisonnement, audit, tickets et cycle de vie, loyers, notifications, messages de suivi.
- P2 (blocs B2 + A2) : service IA Flask, appel API → Flask avec repli, checklists, biens, logements, baux, tableau de bord.
- Contrat entre P1 et P2 : doc « RentWise, Conception du J1 », figé au J1. Seul P1 modifie le schéma de la base, toujours par PR relue par P2. Merge dans main au moins une fois par jour.
