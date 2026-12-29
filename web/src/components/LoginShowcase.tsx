// Colonne de gauche de la page de connexion : logo, présentation et exemple de suivi d'une demande.
// Charte : fond sombre « night », logo en version « dark » sur une zone unie. Le motif (les toits) reste
// dans le bas de la colonne : jamais sous le logo ni sous le texte.
// Sur téléphone, seuls le logo, le titre et une bande de motif restent : le formulaire est visible tout de suite.

import { AiStar, BrandCheck, Logo, SeverityBadge } from "./ui";

const POINTS = [
  "Un problème signalé : sa gravité est évaluée et les premiers gestes s'affichent.",
  "Les loyers en retard et les paiements reçus se lisent d'un coup d'œil.",
  "Bailleur, gestionnaire, locataire : chacun voit ce qui le concerne.",
];

// Exemple fictif, avec les vraies étapes d'une demande dans l'application.
const STEPS = [
  { label: "Signalée", done: true },
  { label: "Vérifiée", done: true },
  { label: "Planifiée", done: true },
  { label: "Résolue", done: false },
];

export function LoginShowcase() {
  return (
    <aside aria-label="Présentation de RentWise" className="flex flex-col overflow-hidden bg-night text-white">
      <div className="px-6 pt-8 sm:px-10 lg:px-14 lg:pt-12">
        <Logo variant="dark" className="h-8 lg:h-10" />

        <p className="mt-8 max-w-xl text-3xl font-semibold leading-[1.1] tracking-tight text-balance lg:mt-14 lg:text-5xl">
          Chaque demande suivie, chaque loyer à jour.
        </p>

        <div className="hidden lg:block">
          <p className="mt-5 max-w-lg text-lg text-slate-300">
            Baux, loyers et demandes de maintenance, réunis au même endroit.
          </p>
          <ul className="mt-8 max-w-lg space-y-3 text-slate-300">
            {POINTS.map((point) => (
              <li key={point} className="flex gap-3 text-pretty">
                <BrandCheck className="mt-1 h-4 w-5 text-mint" />
                {point}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Le motif s'efface vers le haut : la zone du logo et du texte reste unie. */}
      <div className="relative mt-6 min-h-20 flex-1 lg:mt-10 lg:min-h-40">
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[url(/logo/rentwise-pattern-dark.svg)] bg-size-[468px_208px] bg-bottom-left mask-t-from-60% mask-t-to-100%"
        />
        <div className="relative hidden h-full items-end px-14 pb-12 lg:flex [@media(max-height:780px)]:hidden">
          <RequestExample />
        </div>
      </div>
    </aside>
  );
}

function RequestExample() {
  return (
    <figure className="w-full max-w-lg rounded-2xl bg-white p-5 text-slate-800 shadow-2xl shadow-black/40">
      <figcaption className="flex items-start justify-between gap-3">
        <span>
          <span className="block font-semibold text-slate-900">Fuite sous l&apos;évier</span>
          <span className="block text-sm text-slate-500">Exemple de demande, appartement 3</span>
        </span>
        <SeverityBadge severity="HIGH" />
      </figcaption>

      <p className="mt-4 flex gap-2 rounded-lg bg-ai/5 px-3 py-2.5 text-sm text-ai">
        <AiStar className="mt-0.5 h-4 w-4" />
        <span>Fermez l&apos;arrivée d&apos;eau sous l&apos;évier, puis placez un récipient sous la fuite.</span>
      </p>

      <ol className="mt-5 grid grid-cols-4">
        {STEPS.map((step, i) => (
          <li
            key={step.label}
            className="relative flex flex-col items-center gap-2 text-xs font-medium motion-safe:animate-rise"
            style={{ animationDelay: `${250 + i * 180}ms` }}
          >
            {i > 0 && (
              <span aria-hidden="true" className={`absolute right-[calc(50%+14px)] top-[13px] h-0.5 w-[calc(100%-28px)] ${step.done ? "bg-primary-700" : "bg-slate-200"}`} />
            )}
            <span
              className={`relative grid h-7 w-7 place-items-center rounded-full ${
                step.done ? "bg-primary-700 text-white" : "border-2 border-slate-300 bg-white"
              }`}
            >
              {step.done && <BrandCheck className="h-3.5 w-3.5" />}
            </span>
            <span className={step.done ? "text-slate-900" : "text-slate-500"}>
              {step.label}
              <span className="sr-only">{step.done ? " : fait" : " : à venir"}</span>
            </span>
          </li>
        ))}
      </ol>
    </figure>
  );
}
