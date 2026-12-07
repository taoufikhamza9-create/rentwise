import { pool } from "../db";
import type { StatusUpdateInput } from "../ai/contract";
import { draftStatusUpdate } from "../ai/statusUpdate";

// Brouillon de message de suivi (décision n° 6) : créé APRÈS la transaction du passage de statut,
// de l'affectation ou de la note, pour deux raisons :
// - on ne garde pas le ticket verrouillé pendant l'appel à l'IA (jusqu'à 8 s) ;
// - si l'IA ou même l'écriture du brouillon échoue, le passage de statut est déjà enregistré :
//   il ne doit jamais échouer à cause de l'IA (CLAUDE.md). On l'écrit dans les logs, c'est tout.
// Le brouillon n'est pas visible du locataire tant que le personnel ne l'a pas publié.
export async function createStatusDraft(ticketId: string, eventId: string, actorId: string, input: StatusUpdateInput) {
  try {
    const draft = await draftStatusUpdate(input);
    await pool.query(
      `INSERT INTO status_updates (ticket_id, event_id, title, body, source, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [ticketId, eventId, draft.title, draft.message, draft.source, actorId],
    );
  } catch (err) {
    console.error(`Brouillon de message de suivi non créé pour le ticket ${ticketId}`, err);
  }
}
