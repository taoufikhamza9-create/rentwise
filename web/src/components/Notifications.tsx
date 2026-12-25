"use client";

// Notifications in-app (GET /api/notifications) : la cloche de l'en-tête et la page de la liste.
// Chacun ne voit que les siennes : l'API filtre par l'id du jeton. Elles sont créées par l'API
// (nouveau ticket, ticket mis à jour, loyer créé, paiement reçu).

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { homeFor, useAuth } from "@/lib/auth";
import { formatDateTime, type Notification } from "@/lib/rents";
import { errorMessage, useApi } from "@/lib/useApi";
import { Empty, ErrorText, Loading, PageTitle, smallButtonClass } from "./ui";

// Prévient la cloche qu'une notification a été lue sur la page de la liste.
const CHANGED = "rentwise:notifications-changed";

// Cloche de l'en-tête : nombre de non lues, rechargé à chaque changement de page.
// Pas de rafraîchissement automatique (pas de WebSocket ni de minuterie) : suffisant pour la démo.
export function NotificationBell() {
  const { user } = useAuth();
  const pathname = usePathname();
  const [count, setCount] = useState<number | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const onChange = () => setVersion((v) => v + 1);
    window.addEventListener(CHANGED, onChange);
    return () => window.removeEventListener(CHANGED, onChange);
  }, []);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ unread_count: number }>("/api/notifications?unread=true")
      .then((r) => !cancelled && setCount(r.unread_count))
      .catch(() => {}); // la cloche n'empêche jamais la page de s'afficher
    return () => {
      cancelled = true;
    };
  }, [pathname, version]);

  return (
    <Link
      href={`${homeFor(user.role)}/notifications`}
      className="relative inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="h-5 w-5">
        <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0" />
      </svg>
      <span className="hidden sm:inline">Notifications</span>
      {count !== null && count > 0 && (
        <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-xs font-bold leading-none text-white">{count}</span>
      )}
    </Link>
  );
}

// Page « Notifications » (/portal/notifications et /manage/notifications) : les 50 plus récentes.
// Un clic ouvre la page liée (ticket, loyers) et marque la notification comme lue.
export function NotificationsPage() {
  const router = useRouter();
  const { data, error, reload } = useApi<{ notifications: Notification[]; unread_count: number }>("/api/notifications");
  const [actionError, setActionError] = useState<string | null>(null);

  async function markRead(n: Notification) {
    if (n.read_at) return;
    await apiFetch(`/api/notifications/${n.id}/read`, { method: "PATCH" });
    window.dispatchEvent(new Event(CHANGED));
  }

  async function open(n: Notification) {
    setActionError(null);
    try {
      await markRead(n);
      if (n.link) router.push(n.link);
      else reload();
    } catch (err) {
      setActionError(errorMessage(err));
    }
  }

  async function readAll() {
    setActionError(null);
    try {
      await apiFetch("/api/notifications/read-all", { method: "POST" });
      window.dispatchEvent(new Event(CHANGED));
      reload();
    } catch (err) {
      setActionError(errorMessage(err));
    }
  }

  return (
    <main className="p-4 sm:p-8">
      <div className="flex max-w-3xl items-center justify-between">
        <PageTitle>Notifications</PageTitle>
        {data && data.unread_count > 0 && (
          <button type="button" className={smallButtonClass} onClick={readAll}>
            Tout marquer comme lu
          </button>
        )}
      </div>
      <ErrorText message={error ?? actionError} />
      {!data && !error && <Loading />}
      {data && data.notifications.length === 0 && (
        <div className="mt-4">
          <Empty>Aucune notification.</Empty>
        </div>
      )}
      {data && data.notifications.length > 0 && (
        <ul className="mt-4 max-w-3xl divide-y rounded-lg border">
          {data.notifications.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                onClick={() => open(n)}
                className={`block w-full px-4 py-3 text-left hover:bg-slate-50 ${n.read_at ? "text-slate-600" : "bg-primary-50"}`}
              >
                <div className="flex items-center justify-between gap-4">
                  <span className={n.read_at ? "" : "font-semibold"}>
                    {n.type === "TICKET_URGENT" && <span className="mr-2 rounded bg-red-600 px-1.5 py-0.5 text-xs text-white">URGENT</span>}
                    {n.title}
                  </span>
                  <span className="shrink-0 text-xs text-slate-500">{formatDateTime(n.created_at)}</span>
                </div>
                <p className="mt-1 text-sm">{n.body}</p>
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
