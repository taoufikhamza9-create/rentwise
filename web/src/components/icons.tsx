// Icônes de l'application : tracés de 24 × 24, trait arrondi, dessinés ici (aucune dépendance).
// Le toit de « home » a la pente du logo (3 pour 4).

const PATHS = {
  home: ["M3 11.5 12 4.75l9 6.75", "M5.5 9.75V20h13V9.75", "M9.75 20v-5.5h4.5V20"],
  wrench: [
    "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z",
  ],
  building: [
    "M5 21V4.5A1.5 1.5 0 0 1 6.5 3h7A1.5 1.5 0 0 1 15 4.5V21",
    "M15 9h2.5A1.5 1.5 0 0 1 19 10.5V21",
    "M3 21h18",
    "M8.5 7h3M8.5 11h3M8.5 15h3",
  ],
  lease: [
    "M14 3H7.5A1.5 1.5 0 0 0 6 4.5v15A1.5 1.5 0 0 0 7.5 21h9a1.5 1.5 0 0 0 1.5-1.5V7z",
    "M14 3v4h4",
    "M9 12h6M9 16h4",
  ],
  rent: ["M3 6.5h18v11H3z", "M12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z", "M6.25 12h.01M17.75 12h.01"],
  bell: [
    "M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0",
  ],
  logout: ["M9 21H5.5A1.5 1.5 0 0 1 4 19.5v-15A1.5 1.5 0 0 1 5.5 3H9", "M16 16.5 20.5 12 16 7.5", "M20.5 12H9.5"],
  search: ["M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z", "m20 20-4-4"],
  plus: ["M12 5v14M5 12h14"],
  close: ["M6 6l12 12M18 6 6 18"],
  chevron: ["m9 6 6 6-6 6"],
  back: ["M19 12H5", "m11 6-6 6 6 6"],
  check: ["m5 12.5 4.5 4.5L19 7.5"],
  clock: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 7v5l3 2"],
  calendar: ["M4.5 5.5h15v15h-15z", "M4.5 10h15", "M8 3v4M16 3v4"],
  phone: [
    "M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1L6.6 10.8Z",
  ],
  user: ["M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M4.5 20.5a7.5 7.5 0 0 1 15 0"],
  alert: [
    "M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z",
  ],
  message: ["M4 5.5h16v11h-8.5L7 20v-3.5H4z"],
  pencil: ["M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z", "m14.5 6.5 3 3"],
  // Types de problème
  droplet: ["M12 3.5s6.5 6.6 6.5 11a6.5 6.5 0 0 1-13 0c0-4.4 6.5-11 6.5-11z"],
  bolt: ["M13 3 5 13.5h6L10 21l8-10.5h-6z"],
  flame: ["M12 3c1 3.5 5.5 5.5 5.5 11a5.5 5.5 0 0 1-11 0c0-2 1-3.5 2-4.5.3 1.5 1 2.3 2 2.5C10 9 10.5 5.5 12 3z"],
  appliance: ["M5 3h14v18H5z", "M12 17.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M8 6.2h.01M11 6.2h.01"],
  key: ["M8 19a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "m11 12 8.5-8.5", "m16 7 3 3"],
  wall: ["M3.5 5h17v14h-17z", "M3.5 9.7h17M3.5 14.3h17", "M12 5v4.7M8 9.7v4.6M16 9.7v4.6M12 14.3V19"],
  dots: ["M6 12h.01M12 12h.01M18 12h.01"],
} as const;

export type IconName = keyof typeof PATHS;

// Décorative : le texte à côté (ou l'aria-label du bouton) porte le sens.
export function Icon({ name, className = "h-5 w-5" }: { name: IconName; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
    >
      {PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
