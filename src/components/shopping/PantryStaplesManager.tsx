"use client";

import { useId, useState } from "react";
import { Button, Form } from "react-bootstrap";
import { Plus, X } from "lucide-react";
import { SUGGESTED_STAPLES, type StapleLike } from "@/lib/pantryStapleMatch";

/**
 * "Always in the cupboard": the household's pantry staples as removable
 * chips, with a field to add one. Recipes' lines for these are ticked off on
 * their own, on every list in the household.
 *
 * The add and remove requests live in the panel, which owns the staples (the
 * list re-sorts the moment one changes); this is the controls only.
 */
export default function PantryStaplesManager({
  staples,
  busy,
  onAdd,
  onRemove,
}: {
  staples: StapleLike[];
  busy: boolean;
  onAdd: (name: string) => Promise<boolean>;
  onRemove: (staple: StapleLike) => void;
}) {
  const [name, setName] = useState("");
  const headingId = useId();
  const have = new Set(staples.map((s) => s.name.toLowerCase()));
  const suggestions = SUGGESTED_STAPLES.filter((s) => !have.has(s.toLowerCase()));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const text = name.trim();
    if (!text) return;
    if (await onAdd(text)) setName("");
  }

  return (
    <section aria-labelledby={headingId} className="pickl-shop-staples">
      <h6 id={headingId} className="pickl-shop-staples-title">
        Always in the cupboard
      </h6>
      <p className="pickl-shop-staples-help">
        Things your household always has. They stay off the list, under &ldquo;Already in the
        cupboard&rdquo;.
      </p>
      {staples.length > 0 && (
        <ul className="pickl-staples" aria-label="Your staples">
          {staples.map((staple) => (
            <li key={staple.id} className="pickl-staple">
              <span>{staple.name}</span>
              <button
                type="button"
                className="pickl-staple-remove"
                onClick={() => onRemove(staple)}
                disabled={busy}
                aria-label={`Remove ${staple.name}`}
                title="Remove"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {staples.length === 0 && suggestions.length > 0 && (
        <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
          <span className="small text-body-secondary">Start with:</span>
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              className="pickl-chip"
              onClick={() => void onAdd(s)}
              disabled={busy}
            >
              + {s}
            </button>
          ))}
        </div>
      )}
      <Form onSubmit={submit} className="pickl-shop-add pickl-shop-add-sm">
        <Plus size={16} className="pickl-shop-add-icon" aria-hidden="true" />
        <Form.Control
          size="sm"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Add one — salt, olive oil…"
          aria-label="Add something you always have"
          maxLength={80}
        />
        <Button type="submit" size="sm" variant="outline-secondary" disabled={busy || !name.trim()}>
          Add
        </Button>
      </Form>
    </section>
  );
}
