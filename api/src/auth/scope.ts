import type { AuthUser, Role } from "./jwt";

// Cloisonnement des biens (option B) : le filtre est dans le WHERE de chaque requête
// sur properties. Un bien qui n'appartient pas à l'appelant n'est pas trouvé :
// 0 ligne, donc 404 (jamais 403, pour ne pas révéler qu'il existe).
//
// Convention : la table properties a l'alias p, $1 = id de l'appelant, $2 = son rôle.
// Les autres paramètres de la requête commencent à $3.
//
// Le rôle est passé en paramètre ($2) : la condition est la même pour tout le monde,
// et il n'y a jamais de concaténation de chaînes.
export const PROPERTY_SCOPE = `(
  ($2 = 'ADMIN' AND p.owner_id = $1)
  OR ($2 = 'MANAGER' AND EXISTS (
    SELECT 1 FROM property_managers pm
    WHERE pm.property_id = p.id AND pm.user_id = $1
  ))
  OR ($2 = 'TENANT' AND FALSE) -- voulu (choix A, 4 décembre 2026), voir ci-dessous
)`;

// TENANT est volontairement exclu de PROPERTY_SCOPE (choix A, PR #10) : il ne voit pas
// des biens, il voit ses baux. Ses lectures passent par leases avec l.tenant_id = $1
// (tous ses baux, historique compris) ; il ne crée un ticket que sur son bail ACTIVE.
// Si une requête sur les biens oublie le cas TENANT, elle ne renvoie rien : on échoue
// du côté sûr (404), jamais une fuite.

// Les deux premiers paramètres de toute requête qui utilise PROPERTY_SCOPE.
// L'id vient du jeton (req.user), jamais du corps ni de l'URL de la requête.
export function scopeParams(user: AuthUser): [string, Role] {
  return [user.id, user.role];
}

// Utilisation :
//   pool.query(
//     `SELECT p.* FROM properties p WHERE ${PROPERTY_SCOPE} AND p.id = $3`,
//     [...scopeParams(req.user!), req.params.id],
//   );
// ${PROPERTY_SCOPE} insère une constante écrite dans le code, jamais une donnée
// de l'utilisateur : ce n'est donc pas une injection SQL.
