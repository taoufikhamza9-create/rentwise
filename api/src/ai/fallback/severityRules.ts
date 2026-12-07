import { SEVERITIES, type RiskSignal, type Severity, type SeverityInput, type SeverityResult } from "../contract";

// Gravité par mots-clés : la moitié « règles » de gravité finale = max(gravité IA, gravité des règles).
// Sert seule quand l'IA ne répond pas (source = 'FALLBACK').

interface KeywordRule {
  keyword: string; // écrit avec accents pour la lisibilité ; comparé sans accents ni majuscules
  severity: Severity;
  signal: RiskSignal | null; // null : le mot fait monter la gravité sans correspondre à un code du contrat
}

// Les expressions les plus précises d'abord : un morceau de texte ne compte qu'une fois.
// Ainsi « fuite de gaz » donne GAS_SMELL sans donner aussi WATER_LEAK,
// et « pas d'eau chaude » donne NO_HEATING sans donner aussi NO_WATER.
const RULES: KeywordRule[] = [
  // Gaz
  { keyword: "odeur de gaz", severity: "URGENT", signal: "GAS_SMELL" },
  { keyword: "fuite de gaz", severity: "URGENT", signal: "GAS_SMELL" },
  { keyword: "sent le gaz", severity: "URGENT", signal: "GAS_SMELL" },
  { keyword: "gas leak", severity: "URGENT", signal: "GAS_SMELL" },
  { keyword: "gas smell", severity: "URGENT", signal: "GAS_SMELL" },
  { keyword: "smell gas", severity: "URGENT", signal: "GAS_SMELL" },

  // Feu et fumée
  { keyword: "fumée", severity: "URGENT", signal: "FIRE_SMOKE" },
  { keyword: "odeur de brûlé", severity: "URGENT", signal: "FIRE_SMOKE" },
  { keyword: "incendie", severity: "URGENT", signal: "FIRE_SMOKE" },
  { keyword: "en feu", severity: "URGENT", signal: "FIRE_SMOKE" },
  { keyword: "smoke", severity: "URGENT", signal: "FIRE_SMOKE" },
  { keyword: "burning smell", severity: "URGENT", signal: "FIRE_SMOKE" },
  { keyword: "on fire", severity: "URGENT", signal: "FIRE_SMOKE" }, // pas « fire » seul : « fireplace »

  // Danger électrique
  { keyword: "étincelle", severity: "URGENT", signal: "ELECTRICAL_HAZARD" },
  { keyword: "court-circuit", severity: "URGENT", signal: "ELECTRICAL_HAZARD" },
  { keyword: "fil dénudé", severity: "URGENT", signal: "ELECTRICAL_HAZARD" },
  { keyword: "fils dénudés", severity: "URGENT", signal: "ELECTRICAL_HAZARD" },
  { keyword: "choc électrique", severity: "URGENT", signal: "ELECTRICAL_HAZARD" },
  { keyword: "prise qui chauffe", severity: "URGENT", signal: "ELECTRICAL_HAZARD" },
  { keyword: "spark", severity: "URGENT", signal: "ELECTRICAL_HAZARD" },
  { keyword: "short circuit", severity: "URGENT", signal: "ELECTRICAL_HAZARD" },
  { keyword: "exposed wire", severity: "URGENT", signal: "ELECTRICAL_HAZARD" },
  { keyword: "electric shock", severity: "URGENT", signal: "ELECTRICAL_HAZARD" },

  // Inondation
  { keyword: "inond", severity: "URGENT", signal: "FLOODING" }, // inondation, inondé, inonde
  { keyword: "déborde", severity: "URGENT", signal: "FLOODING" },
  { keyword: "eau partout", severity: "URGENT", signal: "FLOODING" },
  { keyword: "flood", severity: "URGENT", signal: "FLOODING" },
  { keyword: "overflow", severity: "URGENT", signal: "FLOODING" },

  // Structure
  { keyword: "plafond effondré", severity: "URGENT", signal: "STRUCTURAL_DAMAGE" },
  { keyword: "plafond qui tombe", severity: "URGENT", signal: "STRUCTURAL_DAMAGE" },
  { keyword: "effondr", severity: "URGENT", signal: "STRUCTURAL_DAMAGE" }, // effondré, effondrement
  { keyword: "ceiling collapse", severity: "URGENT", signal: "STRUCTURAL_DAMAGE" },
  { keyword: "fissure", severity: "MEDIUM", signal: "STRUCTURAL_DAMAGE" },
  { keyword: "crack", severity: "MEDIUM", signal: "STRUCTURAL_DAMAGE" },

  // Accès au logement
  { keyword: "enfermé dehors", severity: "URGENT", signal: "LOCKED_OUT" },
  { keyword: "impossible d'entrer", severity: "URGENT", signal: "LOCKED_OUT" },
  { keyword: "porte ne ferme plus", severity: "HIGH", signal: "LOCKED_OUT" },
  { keyword: "locked out", severity: "URGENT", signal: "LOCKED_OUT" },

  // Chauffage et eau chaude (avant « pas d'eau » ci-dessous)
  { keyword: "pas d'eau chaude", severity: "HIGH", signal: "NO_HEATING" },
  { keyword: "plus d'eau chaude", severity: "HIGH", signal: "NO_HEATING" },
  { keyword: "no hot water", severity: "HIGH", signal: "NO_HEATING" },
  { keyword: "pas de chauffage", severity: "HIGH", signal: "NO_HEATING" },
  { keyword: "plus de chauffage", severity: "HIGH", signal: "NO_HEATING" },
  { keyword: "aucun chauffage", severity: "HIGH", signal: "NO_HEATING" },
  { keyword: "ne chauffe pas", severity: "HIGH", signal: "NO_HEATING" },
  { keyword: "ne chauffe plus", severity: "HIGH", signal: "NO_HEATING" },
  { keyword: "chauffage en panne", severity: "HIGH", signal: "NO_HEATING" }, // avant « en panne »
  { keyword: "radiateur froid", severity: "HIGH", signal: "NO_HEATING" },
  { keyword: "heating not working", severity: "HIGH", signal: "NO_HEATING" }, // avant « not working »
  { keyword: "not warming", severity: "HIGH", signal: "NO_HEATING" },
  { keyword: "no heat", severity: "HIGH", signal: "NO_HEATING" },

  // Eau coupée
  { keyword: "pas d'eau", severity: "HIGH", signal: "NO_WATER" },
  { keyword: "plus d'eau", severity: "HIGH", signal: "NO_WATER" },
  { keyword: "aucune eau", severity: "HIGH", signal: "NO_WATER" },
  { keyword: "coupure d'eau", severity: "HIGH", signal: "NO_WATER" },
  { keyword: "no water", severity: "HIGH", signal: "NO_WATER" },

  // Fuite d'eau (doc du J1 : « fuite » et « fuit » → HIGH ; une fuite active → URGENT).
  // « fuite active » avant « fuite » : sinon « fuite » effacerait le passage avant qu'il soit reconnu.
  { keyword: "fuite active", severity: "URGENT", signal: "WATER_LEAK" },
  { keyword: "active leak", severity: "URGENT", signal: "WATER_LEAK" },
  { keyword: "flaque", severity: "HIGH", signal: "WATER_LEAK" },
  { keyword: "eau stagne", severity: "HIGH", signal: "WATER_LEAK" },
  { keyword: "water pooling", severity: "HIGH", signal: "WATER_LEAK" },
  { keyword: "puddle", severity: "HIGH", signal: "WATER_LEAK" },
  { keyword: "fuite", severity: "HIGH", signal: "WATER_LEAK" },
  { keyword: "fuit", severity: "HIGH", signal: "WATER_LEAK" },
  { keyword: "leak", severity: "HIGH", signal: "WATER_LEAK" },
  { keyword: "goutte", severity: "MEDIUM", signal: "WATER_LEAK" },
  { keyword: "drip", severity: "MEDIUM", signal: "WATER_LEAK" },

  // Sans code du contrat (doc du J1 : « bouché » → HIGH)
  { keyword: "bouché", severity: "HIGH", signal: null }, // bouché, bouchée
  { keyword: "clogged", severity: "HIGH", signal: null },
  { keyword: "blocked", severity: "HIGH", signal: null },
  { keyword: "panne de courant", severity: "HIGH", signal: null },
  { keyword: "plus d'électricité", severity: "HIGH", signal: null },
  { keyword: "no power", severity: "HIGH", signal: null },
  // Grosse panne d'appareil (cahier des charges : HIGH). En dernier : les cas précis
  // (« chauffage en panne », « heating not working ») sont reconnus avant.
  { keyword: "en panne", severity: "HIGH", signal: null },
  { keyword: "ne fonctionne plus", severity: "HIGH", signal: null },
  { keyword: "ne marche plus", severity: "HIGH", signal: null },
  { keyword: "not working", severity: "HIGH", signal: null },
  { keyword: "stopped working", severity: "HIGH", signal: null },
  { keyword: "broken", severity: "HIGH", signal: null },
];

// Minuscules, sans accents, apostrophe typographique remplacée : « Étincelle » devient « etincelle ».
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’`]/g, "'");
}

// Le mot-clé doit commencer un mot : « fire » ne se trouve pas dans « bonfire »,
// mais « inond » se trouve dans « inondation » et « fuit » dans « fuite ».
function findAt(text: string, keyword: string): number {
  let from = 0;
  for (;;) {
    const i = text.indexOf(keyword, from);
    if (i === -1) return -1;
    if (i === 0 || !/[a-z0-9]/.test(text[i - 1])) return i;
    from = i + 1;
  }
}

export function maxSeverity(a: Severity, b: Severity): Severity {
  return SEVERITIES.indexOf(a) >= SEVERITIES.indexOf(b) ? a : b;
}

// Gravité finale (CLAUDE.md) : la plus haute des deux. Un danger trouvé par les règles ne descend jamais.
export function finalSeverity(ai: Severity, rules: Severity): Severity {
  return maxSeverity(ai, rules);
}

const MAX_SIGNALS = 5; // contrat : 0 à 5 codes
const MAX_RATIONALE = 300; // contrat : 10 à 300 caractères

// matched : au moins un mot-clé trouvé. Sans mot-clé, la gravité n'est qu'un défaut par catégorie :
// elle sert au repli, mais ne limite pas l'IA (choix B de Rachiid, 7 décembre 2026, voir client.ts).
export function severityFromRules(input: SeverityInput): SeverityResult & { matched: boolean } {
  let text = normalize([input.title, input.description, input.location ?? ""].join(" "));

  // Doc du J1 : MEDIUM par défaut, LOW seulement pour GENERAL.
  let severity: Severity = input.category === "GENERAL" ? "LOW" : "MEDIUM";
  const signals: RiskSignal[] = [];
  const found: string[] = [];

  for (const rule of RULES) {
    const keyword = normalize(rule.keyword);
    const i = findAt(text, keyword);
    if (i === -1) continue;

    // Le passage trouvé est effacé : il ne sera pas compté une deuxième fois par une règle plus vague.
    text = text.slice(0, i) + " ".repeat(keyword.length) + text.slice(i + keyword.length);

    severity = maxSeverity(severity, rule.severity);
    found.push(rule.keyword);
    if (rule.signal && !signals.includes(rule.signal) && signals.length < MAX_SIGNALS) {
      signals.push(rule.signal);
    }
  }

  return {
    severity,
    rationale: rationale(found, severity, input.category),
    risk_signals: signals,
    matched: found.length > 0,
  };
}

function rationale(found: string[], severity: Severity, category: string): string {
  if (found.length === 0) {
    return `Aucun mot-clé de risque trouvé. Gravité par défaut pour la catégorie ${category} : ${severity}.`;
  }
  const end = `. Gravité retenue : ${severity}.`;
  let words = "";
  for (const word of found) {
    const next = words ? `${words}, « ${word} »` : `« ${word} »`;
    if (`Mots-clés trouvés : ${next}${end}`.length > MAX_RATIONALE) break;
    words = next;
  }
  return `Mots-clés trouvés : ${words}${end}`;
}
