"use client";

// Cadre de l'application : menu à gauche sur ordinateur, barre du haut et onglets en bas sur téléphone.
// Le menu reprend la page de connexion (fond « night », motif des toits). Les liens dépendent du rôle.
// Charte : le motif reste dans la partie vide du menu, jamais sous le logo ni sous un texte.

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Role } from "@/lib/api";
import { homeFor, useAuth } from "@/lib/auth";
import { ROLE_LABELS } from "@/lib/format";
import { useUnreadCount } from "./Notifications";
import { Icon, type IconName } from "./icons";
import { Avatar, Logo } from "./ui";

interface NavLink {
  href: string;
  label: string;
  short?: string; // libellé court pour les onglets du téléphone
  icon: IconName;
}

const STAFF_LINKS: NavLink[] = [
  { href: "/manage", label: "Accueil", icon: "home" },
  { href: "/manage/tickets", label: "Demandes", icon: "wrench" },
  { href: "/manage/rents", label: "Loyers", icon: "rent" },
  { href: "/manage/leases", label: "Baux", icon: "lease" },
  { href: "/manage/properties", label: "Biens", icon: "building" },
];
const LINKS: Record<Role, NavLink[]> = {
  ADMIN: STAFF_LINKS,
  MANAGER: STAFF_LINKS,
  TENANT: [
    { href: "/portal", label: "Accueil", icon: "home" },
    { href: "/portal/tickets", label: "Mes demandes", short: "Demandes", icon: "wrench" },
    { href: "/portal/rents", label: "Mes loyers", short: "Loyers", icon: "rent" },
    { href: "/portal/lease", label: "Mon bail", short: "Bail", icon: "lease" },
  ],
};

export function AppShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const unread = useUnreadCount();
  const home = homeFor(user.role);
  const links = LINKS[user.role];
  const notifications = `${home}/notifications`;

  // Lien actif : la page elle-même, ou une page en dessous (sauf pour l'accueil).
  const isActive = (href: string) => pathname === href || (href !== home && pathname.startsWith(`${href}/`));

  return (
    <div className="flex flex-1 flex-col lg:pl-64">
      <a href="#content" className="sr-only z-50 rounded-lg bg-white px-4 py-2 font-medium focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
        Aller au contenu
      </a>

      {/* Ordinateur : menu latéral */}
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 flex-col bg-night text-white lg:flex">
        <Link href={home} aria-label="RentWise, accueil" className="px-6 pb-8 pt-7">
          <Logo variant="dark" className="h-8" />
        </Link>
        <nav aria-label="Menu principal" className="space-y-1 px-3">
          {links.map((link) => (
            <SideLink key={link.href} href={link.href} icon={link.icon} active={isActive(link.href)}>
              {link.label}
            </SideLink>
          ))}
          <SideLink href={notifications} icon="bell" active={isActive(notifications)}>
            Notifications
            <UnreadBadge count={unread} className="ml-auto" />
          </SideLink>
        </nav>
        <div
          aria-hidden="true"
          className="mt-6 min-h-0 flex-1 bg-[url(/logo/rentwise-pattern-dark.svg)] bg-size-[351px_156px] bg-bottom-left opacity-70 mask-t-from-40% mask-t-to-100%"
        />
        <div className="flex items-center gap-3 border-t border-white/10 px-4 py-4">
          <Avatar name={user.full_name} className="bg-white/10 text-mint" />
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-sm font-medium">{user.full_name}</span>
            <span className="block text-xs text-slate-300">{ROLE_LABELS[user.role]}</span>
          </span>
          <button
            type="button"
            onClick={logout}
            aria-label="Se déconnecter"
            title="Se déconnecter"
            className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white focus-visible:outline-mint"
          >
            <Icon name="logout" />
          </button>
        </div>
      </aside>

      {/* Téléphone et tablette : logo, notifications, déconnexion */}
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-8 lg:hidden">
        <Link href={home} aria-label="RentWise, accueil">
          <Logo className="h-7" />
        </Link>
        <div className="-mr-2 flex items-center">
          <Link
            href={notifications}
            aria-label={unread ? `Notifications, ${unread} non lues` : "Notifications"}
            className="relative rounded-lg p-2.5 text-slate-600 hover:bg-slate-100"
          >
            <Icon name="bell" className="h-6 w-6" />
            <UnreadBadge count={unread} className="absolute right-0.5 top-0.5" />
          </Link>
          <button type="button" onClick={logout} aria-label="Se déconnecter" className="rounded-lg p-2.5 text-slate-600 hover:bg-slate-100">
            <Icon name="logout" className="h-6 w-6" />
          </button>
        </div>
      </header>

      {children}

      <nav
        aria-label="Menu principal"
        className="fixed inset-x-0 bottom-0 z-20 flex border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {links.map((link) => {
          const active = isActive(link.href);
          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={active ? "page" : undefined}
              className={`flex min-w-0 flex-1 flex-col items-center gap-1 border-t-2 py-2 text-xs font-medium ${
                active ? "border-primary-700 text-primary-800" : "border-transparent text-slate-600"
              }`}
            >
              <Icon name={link.icon} className="h-6 w-6" />
              {link.short ?? link.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

function SideLink({ href, icon, active, children }: { href: string; icon: IconName; active: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium focus-visible:outline-mint ${
        active ? "bg-white/10 text-white" : "text-slate-300 hover:bg-white/5 hover:text-white"
      }`}
    >
      <Icon name={icon} className={`h-5 w-5 ${active ? "text-mint" : ""}`} />
      {children}
    </Link>
  );
}

function UnreadBadge({ count, className }: { count: number; className: string }) {
  if (count === 0) return null;
  return (
    <span className={`min-w-5 rounded-full bg-red-600 px-1.5 py-0.5 text-center text-xs font-semibold leading-4 text-white tabular-nums ${className}`}>
      {count > 99 ? "99+" : count}
    </span>
  );
}
