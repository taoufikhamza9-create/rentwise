"use client";

// Notifications in-app (GET /api/notifications) : le nombre de non lues pour le menu, et la page de la liste.
// Chacun ne voit que les siennes : l'API filtre par l'id du jeton. Elles sont créées par l'API
// (nouveau ticket, ticket mis à jour, loyer créé, paiement reçu).

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { formatWhen } from "@/lib/format";
import type { Notification } from "@/lib/rents";
import { errorMessage, useApi } from "@/lib/useApi";
import { Icon, type IconName } from "./icons";
import { Empty, ErrorText, LoadError, Loading, Page, PageHeader, cardClass, smallButtonClass } from "./ui";

// Prévient le menu qu'une notification a été lue sur la page de la liste.
const CHANGED = "rentwise:notifications-changed";

// Nombre de non lues, rechargé à chaque changement de page.
// Pas de rafraîchissement automatique (pas de WebSocket ni de minuterie) : suffisant pour la démo.
export function useUnreadCount(): number {
  const pathname = usePathname();
  const [count, setCount] = useState(0);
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
      .catch(() => {}); // le menu n'empêche jamais la page de s'afficher
    return () => {
      cancelled = true;
    };
  }, [pathname, version]);

  return count;
}

const ICONS: Record<Notification["type"], IconName> = {
  TICKET_NEW: "wrench",
  TICKET_URGENT: "alert",
  TICKET_UPDATE: "message",
  RENT_DUE: "rent",
  RENT_OVERDUE: "rent",
  RENT_PAID: "check",
};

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

  const unread = data?.unread_count ?? 0;

  return (
    <Page narrow>
      <PageHeader
        title="Notifications"
        subtitle={data && (unread === 0 ? "Vous avez tout lu." : `${unread} non lue${unread > 1 ? "s" : ""}`)}
        action={
          unread > 0 && (
            <button type="button" className={`${smallButtonClass} h-10`} onClick={readAll}>
              Tout marquer comme lu
            </button>
          )
        }
      />
      <LoadError message={error} onRetry={reload} />
      <ErrorText message={actionError} />
      {!data && !error && <Loading />}
      {data && (
        <div className={`${cardClass} overflow-hidden`}>
          {data.notifications.length === 0 ? (
            <Empty icon="bell">Aucune notification pour l&apos;instant. Les nouvelles demandes et les loyers apparaîtront ici.</Empty>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.notifications.map((n) => (
                <li key={n.id}>
                  <button type="button" onClick={() => open(n)} className="flex w-full items-start gap-4 px-5 py-4 text-left hover:bg-slate-50">
                    <span
                      className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg ${
                        n.type === "TICKET_URGENT" ? "bg-red-100 text-red-700" : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      <Icon name={ICONS[n.type]} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`block ${n.read_at ? "text-slate-600" : "font-semibold text-slate-900"}`}>{n.title}</span>
                      <span className="mt-0.5 block text-sm text-slate-600">{n.body}</span>
                      <span className="mt-1 block text-xs text-slate-500">{formatWhen(n.created_at)}</span>
                    </span>
                    {!n.read_at && (
                      <span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-primary-600">
                        <span className="sr-only">Non lue</span>
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Page>
  );
}
