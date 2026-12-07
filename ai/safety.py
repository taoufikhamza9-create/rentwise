"""Safety net on the model's checklist: the steps are read by a tenant, not a technician.

The prompt already forbids these gestures, but the model does not always obey (seen on 7 December:
"réenclenchez le disjoncteur"). A step that mentions one of them makes the whole checklist refused:
Flask answers 502 and the API shows its fixed checklist instead. Even a "do not touch the breaker" step
is refused: a fixed checklist is better than a doubt.
"""

import re
import unicodedata

# Written without accents, lowercase: the text is normalized the same way before the search.
FORBIDDEN = [
    "disjoncteur",
    "tableau electrique",
    "fusible",
    "compteur",
    "robinet de gaz",
    "vanne de gaz",
    "bouteille de gaz",
    "installation de gaz",
    "demonte",  # démonter, démontez
    "echelle",
    "tournevis",
    "fil electrique",
    "fils electriques",
    "purge",  # purger un radiateur : eau brûlante (vu le 7 décembre)
    "chimique",  # déboucheur chimique : brûlures, vapeurs (vu le 7 décembre)
]


def normalize(text):
    no_accents = unicodedata.normalize("NFD", text).encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", no_accents.lower())


def unsafe_step(answer):
    """Return the first forbidden word found in the checklist steps, or None."""
    steps = answer.get("steps")
    if not isinstance(steps, list):
        return None  # wrong format: the API's Zod schema refuses it
    for step in steps:
        text = step.get("text") if isinstance(step, dict) else None
        if isinstance(text, str):
            clean = normalize(text)
            for word in FORBIDDEN:
                if word in clean:
                    return word
    return None
