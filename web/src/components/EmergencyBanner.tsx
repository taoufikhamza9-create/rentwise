// Bandeau d'urgence du portail locataire (cahier des charges, J5) : visible sur toutes les pages du portail.
// Mêmes numéros que les checklists de secours de l'API (15 ou 112).
// Lecture en un coup d'œil : une icône, une phrase courte, deux boutons d'appel (lien tel: sur téléphone).
// Rouge = couleur de danger, pas la couleur principale de l'application.

const NUMBERS = [
  { number: "15", label: "Secours" },
  { number: "112", label: "Urgences" },
];

export function EmergencyBanner() {
  return (
    <aside aria-label="En cas d'urgence" className="border-b border-red-100 bg-red-50/70">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 sm:px-8">
        <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-red-100 text-red-600">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-4 w-4">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z"
            />
          </svg>
        </span>

        <p className="min-w-0 grow basis-[calc(100%-4rem)] text-sm text-red-900 md:basis-0">
          <span className="font-semibold">Gaz, fumée, inondation ou choc électrique ?</span>{" "}
          <span className="text-red-800">Sortez du logement et appelez les secours, puis signalez le problème ici.</span>
        </p>

        <div className="flex gap-2">
          {NUMBERS.map(({ number, label }) => (
            <a
              key={number}
              href={`tel:${number}`}
              aria-label={`Appeler le ${number} (${label.toLowerCase()})`}
              className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-3 py-1 text-sm font-semibold text-white shadow-sm hover:bg-red-700"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className="h-3.5 w-3.5">
                <path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1L6.6 10.8Z" />
              </svg>
              {number}
              <span className="font-normal text-red-100">{label}</span>
            </a>
          ))}
        </div>
      </div>
    </aside>
  );
}
