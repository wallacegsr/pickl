"use client";

import { useId, useState } from "react";
import { Button, Form } from "react-bootstrap";
import Sheet from "@/components/ui/Sheet";
import { AISLES, aisleLabel, guessAisle, type AisleId } from "@/lib/aisles";

/**
 * "Move to aisle…" for one item of the Combined list. Saved for the
 * household and remembered by food, so "tofu" stays with the veg every week
 * after. Remount per item (via `key`) so the choice starts at its current aisle.
 */
export default function AisleSheet({
  show,
  itemLabel,
  foodKey,
  current,
  corrected,
  busy,
  onClose,
  onMove,
  onReset,
}: {
  show: boolean;
  itemLabel: string;
  foodKey: string;
  current: AisleId;
  /** The household has moved this food before; offer the way back. */
  corrected: boolean;
  busy?: boolean;
  onClose: () => void;
  onMove: (aisle: AisleId) => void;
  onReset: () => void;
}) {
  const [choice, setChoice] = useState<AisleId>(current);
  const groupId = useId();
  const guess = guessAisle(foodKey);

  return (
    <Sheet
      show={show}
      title="Move to aisle"
      subtitle={itemLabel}
      onClose={onClose}
      onAction={() => onMove(choice)}
      actionLabel="Move"
      actionDisabled={choice === current}
      busy={busy}
      footerNote="For everyone in your household, every week."
    >
      <div className="p-3">
        <fieldset>
          <legend className="visually-hidden">Aisle for {itemLabel}</legend>
          {AISLES.map((aisle) => (
            <Form.Check
              key={aisle.id}
              type="radio"
              id={`${groupId}-${aisle.id}`}
              name={groupId}
              className="pickl-shop-radio"
              label={aisle.label}
              checked={choice === aisle.id}
              onChange={() => setChoice(aisle.id)}
            />
          ))}
        </fieldset>
        {corrected && (
          <Button variant="link" className="px-0 mt-2" onClick={onReset} disabled={busy}>
            Reset to default ({aisleLabel(guess)})
          </Button>
        )}
      </div>
    </Sheet>
  );
}
