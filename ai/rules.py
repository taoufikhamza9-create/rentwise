"""Rule-based answers for the 3 AI routes (no LLM).

Used alone today; on day 4 they become the "rules" half of
final severity = max(LLM severity, rules severity).

Pure functions, no Flask: easy to test and to explain.
Tenant-facing text is in French; codes and keys are in English.
"""

import unicodedata

SEVERITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"]  # ordered: index = rank
CATEGORIES = ["PLUMBING", "ELECTRICAL", "HVAC", "APPLIANCE", "LOCK_ACCESS", "STRUCTURAL", "GENERAL"]
STATUSES = ["OPEN", "TROUBLESHOOTING", "SCHEDULED", "IN_PROGRESS", "RESOLVED", "CLOSED", "CANCELLED"]

# Keywords per level, French and English. Matched without case or accents.
# A word only ever raises the severity: the highest level found wins.
KEYWORDS = {
    "URGENT": [
        # water
        "inondation", "inonde", "déborde", "fuite active", "eau partout", "coupure d'eau", "aucune eau",
        "flood", "overflow", "active leak", "no water",
        # electricity / fire
        "étincelle", "fumée", "odeur de brûlé", "court-circuit", "fil dénudé", "fils dénudés",
        "choc électrique", "incendie", "en feu",
        "spark", "smoke", "burning smell", "short circuit", "exposed wire", "electric shock", "on fire",
        # gas
        "odeur de gaz", "fuite de gaz", "sent le gaz", "gas leak", "smell gas", "gas smell",
        # heating / access / structure
        "aucun chauffage", "plus de chauffage du tout", "no heat",
        "porte ne ferme plus", "impossible d'entrer", "enfermé dehors", "locked out",
        "plafond effondré", "plafond qui tombe", "ceiling collapse",
    ],
    "HIGH": [
        "flaque", "eau stagne", "eau sous l'évier", "water pooling", "puddle",
        "bouché", "bouchée", "blocked", "clogged",
        "pas d'eau chaude", "plus d'eau chaude", "no hot water",
        "ne chauffe pas", "ne chauffe plus", "chauffage en panne", "radiateur froid",
        "not warming", "heating not working",
        "en panne", "ne fonctionne plus", "ne marche plus", "not working", "stopped working", "broken",
        "plus d'électricité", "panne de courant", "no power", "power outage",
    ],
    "MEDIUM": [
        "fuite", "goutte", "leak", "drip",
        "bruit", "bruyant", "grince", "noise", "noisy", "squeak",
        "écoulement lent", "s'écoule lentement", "slow drain",
    ],
}

# Default level when no keyword matches.
CATEGORY_DEFAULT = {"ELECTRICAL": "MEDIUM"}


def normalize(text):
    """Lowercase and remove accents, so 'Étincelle' matches 'etincelle'."""
    text = unicodedata.normalize("NFD", (text or "").lower())
    return "".join(c for c in text if unicodedata.category(c) != "Mn")


def max_severity(a, b):
    return a if SEVERITIES.index(a) >= SEVERITIES.index(b) else b


def severity_from_rules(title, description, category, location=None):
    text = normalize(" ".join([title, description, location or ""]))

    severity = CATEGORY_DEFAULT.get(category, "LOW")
    signals = []
    for level, words in KEYWORDS.items():
        for word in words:
            if normalize(word) in text:
                signals.append(word)
                severity = max_severity(severity, level)

    if signals:
        rationale = f"Signaux détectés dans la demande : {', '.join(signals)}. Gravité retenue : {severity}."
    else:
        rationale = f"Aucun signal de risque détecté. Gravité par défaut pour la catégorie {category} : {severity}."

    return {"severity": severity, "rationale": rationale, "risk_signals": signals}


# Always shown: the tenant must never attempt a dangerous repair.
SAFETY_WARNINGS = [
    "N'ouvrez jamais le tableau électrique et ne touchez pas de fils dénudés.",
    "Odeur de gaz : n'allumez rien, ne touchez à aucun interrupteur, sortez et appelez les secours.",
    "N'essayez aucune réparation qui demande des outils ou un démontage.",
]

# URGENT: no do-it-yourself checks, only protective actions.
URGENT_STEPS = [
    "Éloignez-vous de la zone et mettez tout le monde à l'abri.",
    "Odeur de gaz, fumée ou feu : quittez le logement et appelez les secours (15 ou 112) depuis l'extérieur.",
    "Fuite d'eau : si le robinet d'arrêt est accessible sans danger, fermez-le.",
    "Votre demande est marquée urgente : l'équipe de gestion est prévenue.",
]

CATEGORY_STEPS = {
    "PLUMBING": [
        "Placez un seau ou une serviette sous la fuite.",
        "Repérez le robinet d'arrêt de l'eau (sous l'évier ou au compteur), sans forcer ni démonter.",
        "Vérifiez si le problème touche un seul robinet ou tout le logement.",
        "Notez depuis quand le problème existe et s'il s'aggrave.",
    ],
    "ELECTRICAL": [
        "Regardez, sans ouvrir le tableau, si un disjoncteur est descendu ; s'il redescend aussitôt, ne réessayez pas.",
        "Débranchez l'appareil relié à la prise concernée, seulement si la prise et le câble ne sont pas abîmés.",
        "Testez une autre prise de la même pièce avec une lampe.",
        "Notez quelles pièces ou quelles prises sont concernées.",
    ],
    "HVAC": [
        "Vérifiez que le thermostat est en mode chauffage et réglé au-dessus de la température de la pièce.",
        "Vérifiez que les robinets visibles des radiateurs sont ouverts, sans forcer.",
        "Vérifiez si tous les radiateurs sont froids ou un seul.",
        "Notez la température de la pièce si vous avez un thermomètre.",
    ],
    "APPLIANCE": [
        "Vérifiez que l'appareil est bien branché et que la prise fonctionne (testez-la avec une lampe).",
        "Débranchez l'appareil une minute, puis rebranchez-le.",
        "Notez la marque, le modèle et tout message d'erreur affiché.",
    ],
    "LOCK_ACCESS": [
        "Essayez la clé en poussant ou en tirant bien la porte contre le cadre.",
        "Essayez le double des clés si vous en avez un.",
        "Notez si la porte ferme sans se verrouiller, ou ne ferme pas du tout.",
    ],
    "STRUCTURAL": [
        "Éloignez les meubles et les objets de la zone concernée.",
        "Prenez une photo des dégâts, avec un objet à côté pour donner l'échelle.",
        "Notez si la fissure ou le dégât s'agrandit dans les jours qui suivent.",
    ],
    "GENERAL": [
        "Décrivez précisément l'endroit et le problème.",
        "Prenez une photo si c'est possible.",
        "Notez depuis quand le problème existe.",
    ],
}


def checklist_for(category, severity):
    steps = URGENT_STEPS if severity == "URGENT" else CATEGORY_STEPS[category]
    return {"steps": list(steps), "safety_warnings": list(SAFETY_WARNINGS)}


# Fill-in templates. {ref} is the only field always present: a visit window
# or a technician name is mentioned only when the API sends it (never invented).
STATUS_TEMPLATES = {
    "OPEN": "Votre demande {ref} est bien enregistrée. Elle a été analysée et sera examinée par l'équipe de gestion.",
    "TROUBLESHOOTING": "Pour votre demande {ref}, merci de suivre la liste de vérifications proposée, puis d'indiquer si le problème est réglé ou si une intervention reste nécessaire.",
    "SCHEDULED": "Une intervention est prévue pour votre demande {ref}.",
    "IN_PROGRESS": "La réparation liée à votre demande {ref} est en cours.",
    "RESOLVED": "Votre demande {ref} est marquée comme résolue. Si le problème revient, signalez-le dans l'application.",
    "CLOSED": "Votre demande {ref} est clôturée et archivée dans votre historique.",
    "CANCELLED": "Votre demande {ref} a été annulée.",
}


def status_update_message(ticket_ref, status, scheduled_window=None, technician_name=None, note=None):
    parts = [STATUS_TEMPLATES[status].format(ref=ticket_ref)]

    if status == "SCHEDULED":
        if scheduled_window:
            parts.append(f"Créneau prévu : {scheduled_window}.")
        if technician_name:
            parts.append(f"Intervenant : {technician_name}.")
        if not scheduled_window and not technician_name:
            parts.append("Nous vous informerons du créneau dès qu'il sera fixé.")

    if note:
        parts.append(f"Note de l'équipe : {note}")

    return {"message": " ".join(parts)}
