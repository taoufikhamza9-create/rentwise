// Bandeau d'urgence du portail locataire (cahier des charges, J5) : visible sur toutes les pages du portail.
// Mêmes numéros que les checklists de secours de l'API (15 ou 112).

export function EmergencyBanner() {
  return (
    <div
      role="alert"
      className="border-b border-red-200 bg-red-50 text-sm text-red-800"
    >
      <p className="mx-auto max-w-6xl px-8 py-2.5">
        <strong>En cas de danger</strong> (odeur de gaz, fumée ou feu,
        inondation, choc électrique) : quittez le logement et appelez les
        secours au{" "}
        <a href="tel:15" className="font-bold underline">
          15
        </a>{" "}
        ou au{" "}
        <a href="tel:112" className="font-bold underline">
          112
        </a>
        . Signalez ensuite le problème dans RentWise.
      </p>
    </div>
  );
}
