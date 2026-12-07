import type { StatusUpdateInput, StatusUpdateResult, TicketStatus } from "../contract";

// Gabarits de message de suivi, utilisés quand l'IA ne répond pas (source = 'FALLBACK').
// Le message reste un brouillon (is_published = false), relu par ADMIN ou MANAGER avant publication.
//
// Rien n'est inventé : la référence et le titre viennent du ticket ; le créneau, le technicien
// et la note n'apparaissent que si l'appelant les envoie.

const TEMPLATES: Record<TicketStatus, { title: string; message: string }> = {
  OPEN: {
    title: "Demande enregistrée",
    message: "Votre demande {ref} « {title} » est bien enregistrée. L'équipe de gestion va l'examiner.",
  },
  TROUBLESHOOTING: {
    title: "Vérifications à faire",
    message:
      "Pour votre demande {ref} « {title} », merci de suivre la liste de vérifications proposée, puis d'indiquer si le problème est réglé ou si un technicien est nécessaire.",
  },
  SCHEDULED: {
    title: "Intervention planifiée",
    message: "Une intervention est prévue pour votre demande {ref} « {title} ».",
  },
  IN_PROGRESS: {
    title: "Réparation en cours",
    message: "La réparation liée à votre demande {ref} « {title} » est en cours.",
  },
  RESOLVED: {
    title: "Demande résolue",
    message:
      "Votre demande {ref} « {title} » est marquée comme résolue. Si le problème revient, signalez-le dans l'application.",
  },
  CLOSED: {
    title: "Demande clôturée",
    message: "Votre demande {ref} « {title} » est clôturée et reste visible dans votre historique.",
  },
  CANCELLED: {
    title: "Demande annulée",
    message: "Votre demande {ref} « {title} » a été annulée.",
  },
};

const MAX_TICKET_TITLE = 80; // un titre de ticket très long ne doit pas remplir tout le message
const MAX_MESSAGE = 500; // contrat : 20 à 500 caractères

function shorten(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

export function statusUpdateFromTemplate(input: StatusUpdateInput): StatusUpdateResult {
  const template = TEMPLATES[input.to_status];
  const parts = [
    template.message
      .replace("{ref}", input.reference)
      .replace("{title}", shorten(input.title, MAX_TICKET_TITLE)),
  ];

  if (input.to_status === "SCHEDULED") {
    if (input.scheduled_for) parts.push(`Créneau prévu : ${input.scheduled_for}.`);
    if (input.technician_name) parts.push(`Intervenant : ${input.technician_name}.`);
    if (!input.scheduled_for && !input.technician_name) {
      parts.push("Nous vous informerons du créneau dès qu'il sera fixé.");
    }
  }

  if (input.note) parts.push(`Note de l'équipe : ${input.note}`);

  // La note est en dernier : si le message dépasse la limite, c'est elle qui est coupée.
  return { title: template.title, message: shorten(parts.join(" "), MAX_MESSAGE) };
}
