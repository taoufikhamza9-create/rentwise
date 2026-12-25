"use client";

// Fenêtre de dialogue : l'élément HTML <dialog>, sans dépendance. showModal() garde le focus dans la fenêtre,
// ferme avec Échap et rend le focus au bouton d'ouverture. Sur téléphone, elle monte du bas de l'écran.
// On l'affiche seulement quand elle est ouverte ({open && <Dialog …>}) : le formulaire repart vide à chaque fois.
// Un clic à côté ne ferme pas : on ne perd pas une saisie par erreur.

import { useEffect, useId, useRef, type ReactNode } from "react";
import { Icon } from "./icons";
import { ErrorText, buttonClass, dangerButtonClass, smallButtonClass } from "./ui";

export function Dialog({
  title,
  description,
  wide = false,
  onClose,
  children,
}: {
  title: string;
  description?: ReactNode;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      // En développement, React monte le composant deux fois : on ignore la fermeture qui suit une réouverture.
      onClose={() => !ref.current?.open && onClose()}
      className={`m-auto max-h-[92dvh] w-[calc(100%-2rem)] overflow-y-auto overscroll-contain rounded-2xl bg-white p-0 text-slate-800 shadow-2xl backdrop:bg-night/60 motion-safe:animate-rise max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none ${
        wide ? "max-w-3xl" : "max-w-lg"
      }`}
    >
      <div className="flex items-start justify-between gap-4 px-5 pt-5 sm:px-6 sm:pt-6">
        <div>
          <h2 id={titleId} className="text-lg font-semibold text-brand">
            {title}
          </h2>
          {description && <div className="mt-1 text-sm text-slate-600">{description}</div>}
        </div>
        <button
          type="button"
          aria-label="Fermer"
          onClick={onClose}
          className="-mr-2 -mt-2 rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="px-5 pb-6 pt-5 sm:px-6">{children}</div>
    </dialog>
  );
}

// Bas d'un formulaire de dialogue : annuler, puis l'action. L'erreur de l'API s'affiche juste au-dessus.
export function DialogActions({
  label,
  busyLabel = "Enregistrement…",
  cancelLabel = "Annuler",
  busy,
  disabled = false,
  danger = false,
  error,
  onCancel,
  onConfirm,
}: {
  label: string;
  busyLabel?: string;
  cancelLabel?: string;
  busy: boolean;
  disabled?: boolean;
  danger?: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm?: () => void; // absent : le bouton envoie le formulaire
}) {
  return (
    <div className="mt-6">
      <ErrorText message={error} />
      <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={onCancel} className={`${smallButtonClass} h-10 px-4`}>
          {cancelLabel}
        </button>
        <button
          type={onConfirm ? "button" : "submit"}
          onClick={onConfirm}
          disabled={busy || disabled}
          className={`${danger ? dangerButtonClass : buttonClass} h-10`}
        >
          {busy ? busyLabel : label}
        </button>
      </div>
    </div>
  );
}

// Confirmation d'une action importante, à la place de window.confirm.
export function ConfirmDialog({
  title,
  children,
  label,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  title: string;
  children: ReactNode;
  label: string;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="text-sm text-slate-700">{children}</div>
      <DialogActions danger label={label} busyLabel="Un instant…" cancelLabel="Retour" busy={busy} error={error} onCancel={onClose} onConfirm={onConfirm} />
    </Dialog>
  );
}
