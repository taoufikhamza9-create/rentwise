"use client";

// Barre de liens sous l'en-tête, pour l'espace de gestion et le portail locataire.

import Link from "next/link";
import { usePathname } from "next/navigation";

export function SubNav({
  links,
}: {
  links: { href: string; label: string }[];
}) {
  const pathname = usePathname();
  return (
    <nav className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 sm:px-8">
        {links.map((link) => {
          // Lien actif : la page elle-même, ou une page en dessous (sauf pour l'accueil).
          const active =
            pathname === link.href ||
            (link.href.split("/").length > 2 &&
              pathname.startsWith(`${link.href}/`));
          return (
            <Link
              key={link.href}
              href={link.href}
              className={`-mb-px whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium ${
                active
                  ? "border-primary-700 text-primary-800"
                  : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-900"
              }`}
            >
              {link.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
