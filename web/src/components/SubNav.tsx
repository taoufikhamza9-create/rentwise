"use client";

// Barre de liens sous l'en-tête, pour l'espace de gestion et le portail locataire.

import Link from "next/link";
import { usePathname } from "next/navigation";

export function SubNav({ links }: { links: { href: string; label: string }[] }) {
  const pathname = usePathname();
  return (
    <nav className="flex gap-1 border-b px-8">
      {links.map((link) => {
        // Lien actif : la page elle-même, ou une page en dessous (sauf pour l'accueil).
        const active = pathname === link.href || (link.href.split("/").length > 2 && pathname.startsWith(`${link.href}/`));
        return (
          <Link
            key={link.href}
            href={link.href}
            className={`px-3 py-2 text-sm ${active ? "border-b-2 border-black font-semibold" : "text-gray-600 hover:text-black"}`}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
