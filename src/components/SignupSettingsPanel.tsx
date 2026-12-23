"use client";

import { useState } from "react";
import { Form } from "react-bootstrap";
import { apiFetch, errorFrom } from "@/lib/apiFetch";
import { showToast } from "@/lib/toast";

/** The operator's switch for whether the sign-up page makes accounts. */
export default function SignupSettingsPanel({ initialClosed }: { initialClosed: boolean }) {
  const [closed, setClosed] = useState(initialClosed);
  const [saving, setSaving] = useState(false);

  async function change(open: boolean) {
    setSaving(true);
    setClosed(!open);
    const res = await apiFetch("/api/admin/signup-settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ closed: !open }),
    });
    setSaving(false);
    if (!res.ok) {
      setClosed(open);
      showToast("error", await errorFrom(res, "Couldn't change who can sign up."));
      return;
    }
    showToast("success", open ? "Sign-up is open." : "Sign-up is closed.");
  }

  return (
    <Form.Check
      type="switch"
      id="signups-open"
      className="mb-4"
      label={
        <>
          Anyone can sign up
          <span className="d-block text-muted small">
            {closed
              ? "Only people you or a household admin invite can get an account."
              : "Anyone who can open this Pickl can make an account, with a household of their own. They can't see anyone else's."}
          </span>
        </>
      }
      checked={!closed}
      disabled={saving}
      onChange={(e) => void change(e.target.checked)}
    />
  );
}
