import type { PoolClient } from "pg";

// Création des notifications in-app. Appelées DANS la transaction de l'action qui les déclenche :
// si l'action est annulée, la notification l'est aussi (jamais de notification d'un ticket qui n'existe pas).
//
// Qui reçoit quoi (Must Have) :
// - personnel du bien (l'ADMIN propriétaire + les MANAGER affectés) : nouveau ticket, ticket urgent,
//   et ce que le locataire fait lui-même sur son ticket (vérifications, résolu, annulé) ;
// - locataire : message de suivi publié, ticket annulé par le personnel, loyer du mois créé, paiement enregistré.

export type NotificationType = "TICKET_NEW" | "TICKET_URGENT" | "TICKET_UPDATE" | "RENT_DUE" | "RENT_OVERDUE" | "RENT_PAID";

export interface NotificationContent {
  type: NotificationType;
  title: string;
  body: string;
  link: string | null;
}

const MAX_BODY = 300;
const shorten = (text: string) => (text.length <= MAX_BODY ? text : `${text.slice(0, MAX_BODY - 1)}…`);

// Une notification pour un utilisateur.
export async function notifyUser(client: PoolClient, userId: string, n: NotificationContent): Promise<void> {
  await client.query(
    `INSERT INTO notifications (user_id, type, title, body, link) VALUES ($1, $2, $3, $4, $5)`,
    [userId, n.type, n.title, shorten(n.body), n.link],
  );
}

// Une notification pour chaque membre du personnel du bien du ticket : son propriétaire (ADMIN)
// et ses gestionnaires affectés (property_managers). UNION retire les doublons.
// Les destinataires viennent de la base, à partir du ticket : jamais du corps de la requête.
export async function notifyTicketStaff(client: PoolClient, ticketId: string, n: NotificationContent): Promise<void> {
  await client.query(
    `INSERT INTO notifications (user_id, type, title, body, link)
     SELECT staff.user_id, $2, $3, $4, $5
       FROM (
         SELECT p.owner_id AS user_id
           FROM tickets t JOIN units u ON u.id = t.unit_id JOIN properties p ON p.id = u.property_id
          WHERE t.id = $1
         UNION
         SELECT pm.user_id
           FROM tickets t JOIN units u ON u.id = t.unit_id JOIN property_managers pm ON pm.property_id = u.property_id
          WHERE t.id = $1
       ) AS staff`,
    [ticketId, n.type, n.title, shorten(n.body), n.link],
  );
}

// Une notification pour le locataire d'un bail (loyers). Le destinataire est lu sur le bail, dans la base.
export async function notifyLeaseTenant(client: PoolClient, leaseId: string, n: NotificationContent): Promise<void> {
  await client.query(
    `INSERT INTO notifications (user_id, type, title, body, link)
     SELECT l.tenant_id, $2, $3, $4, $5 FROM leases l WHERE l.id = $1`,
    [leaseId, n.type, n.title, shorten(n.body), n.link],
  );
}

// Montant et dates lisibles dans une notification : « 4 500,00 MAD », « 5 décembre 2026 ».
export const formatMoney = (amount: number | string) =>
  `${Number(amount).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MAD`;
export const formatDay = (isoDate: string) =>
  new Date(`${isoDate}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

// Liens vers les pages du front (CLAUDE.md : locataire sous /portal, personnel sous /manage).
export const tenantTicketLink = (ticketId: string) => `/portal/tickets/${ticketId}`;
export const staffTicketLink = (ticketId: string) => `/manage/tickets/${ticketId}`;
export const TENANT_RENTS_LINK = "/portal/rents";
