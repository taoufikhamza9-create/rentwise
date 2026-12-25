"use client";

// Fenêtre « Ajouter un bien » (POST /api/properties) ou « Modifier le bien » (PATCH /api/properties/:id). ADMIN seulement.

import { useState, type SubmitEvent } from "react";
import { apiFetch } from "@/lib/api";
import type { PropertyDetail } from "@/lib/types";
import { useAction } from "@/lib/useAction";
import { Dialog, DialogActions } from "./Dialog";
import { useToast } from "./Toast";
import { Field, inputClass } from "./ui";

export function PropertyDialog({ property, onSaved, onClose }: { property?: PropertyDetail; onSaved: () => void; onClose: () => void }) {
  const toast = useToast();
  const { busy, error, run } = useAction();
  const [name, setName] = useState(property?.name ?? "");
  const [address, setAddress] = useState(property?.address ?? "");
  const [city, setCity] = useState(property?.city ?? "");

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    void run(
      () =>
        apiFetch(property ? `/api/properties/${property.id}` : "/api/properties", {
          method: property ? "PATCH" : "POST",
          body: { name, address, city },
        }),
      () => {
        toast(property ? "Bien modifié." : `${name} est ajouté. Ouvrez-le pour créer ses logements.`);
        onSaved();
        onClose();
      },
    );
  }

  return (
    <Dialog title={property ? "Modifier le bien" : "Ajouter un bien"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nom">
          <input required placeholder="Ex. Résidence Les Orangers" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Adresse">
          <input required value={address} onChange={(e) => setAddress(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Ville">
          <input required value={city} onChange={(e) => setCity(e.target.value)} className={inputClass} />
        </Field>
        <DialogActions label={property ? "Enregistrer" : "Ajouter le bien"} busy={busy} error={error} onCancel={onClose} />
      </form>
    </Dialog>
  );
}
