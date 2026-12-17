"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Alert, Button, Form, InputGroup } from "react-bootstrap";
import { Check, Copy, Share2 } from "lucide-react";
import Sheet from "@/components/ui/Sheet";
import type { ShareLinkView } from "@/lib/recipeShare";

/**
 * The recipe page's Share button and the sheet it opens: make a public link,
 * copy it or hand it to the phone's share menu, replace it, or stop sharing.
 *
 * Shown only to people who may edit the recipe (the server checks again), and
 * only while the household allows public links — except to an admin, who is
 * told where to turn them on. A link made earlier still shows (so it can be
 * withdrawn) when the setting has since been turned off.
 */

const subscribeNever = () => () => undefined;
const canNativeShare = () => typeof navigator !== "undefined" && typeof navigator.share === "function";
const onServer = () => false;
// The address this person reached Pickl at, which is the one to send: the
// server can't know it behind a reverse proxy.
const browserOrigin = () => window.location.origin;
const noOrigin = () => "";

export default function RecipeShareSheet({
  recipeId,
  recipeName,
  enabled,
  initialLink,
  isAdmin,
}: {
  recipeId: string;
  recipeName: string;
  /** The household's "Public recipe links" setting. */
  enabled: boolean;
  initialLink: ShareLinkView | null;
  isAdmin: boolean;
}) {
  const [show, setShow] = useState(false);
  const [link, setLink] = useState(initialLink);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [replaced, setReplaced] = useState(false);
  const nativeShare = useSyncExternalStore(subscribeNever, canNativeShare, onServer);
  const origin = useSyncExternalStore(subscribeNever, browserOrigin, noOrigin);

  if (!enabled && !isAdmin && !link) return null;

  const url = link ? `${origin}${link.path}` : "";

  async function call(method: "POST" | "DELETE") {
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      const res = await fetch(`/api/recipes/${encodeURIComponent(recipeId)}/share`, { method });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Couldn't do that. Try again.");
        return;
      }
      setReplaced(method === "POST" && link !== null);
      setLink(data.link ?? null);
    } catch {
      setError("Couldn't reach Pickl. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setError("Couldn't copy here. Select the link and copy it yourself.");
    }
  }

  async function share() {
    try {
      await navigator.share({ title: recipeName, url });
    } catch {
      // Closed the share menu: nothing to say.
    }
  }

  return (
    <>
      <Button variant="outline-secondary" onClick={() => setShow(true)}>
        <Share2 size={16} className="me-1" aria-hidden="true" />
        Share
      </Button>
      <Sheet show={show} title="Share this recipe" subtitle={recipeName} onClose={() => setShow(false)}>
        <div className="p-3">
          {error && <Alert variant="danger">{error}</Alert>}

          {!enabled ? (
            <>
              <p>
                Public recipe links are turned off for this household
                {link ? ", so this recipe's link doesn't open for anyone right now." : "."}
              </p>
              {isAdmin ? (
                <p>
                  You can turn them on in{" "}
                  <Link href="/admin?section=household" onClick={() => setShow(false)}>
                    Back of House → Household
                  </Link>
                  .
                </p>
              ) : (
                <p className="text-body-secondary">A household admin can turn them on.</p>
              )}
              {link && (
                <Button variant="outline-danger" onClick={() => call("DELETE")} disabled={busy}>
                  Stop sharing for good
                </Button>
              )}
            </>
          ) : link ? (
            <>
              <p>
                Anyone with this link can read the recipe — ingredients, method, notes and photos — without signing
                in. They won&rsquo;t see who made it, your ratings or anything else in Pickl.
              </p>
              {replaced && <Alert variant="success">New link made. The old one no longer works.</Alert>}
              <Form.Group controlId="recipe-share-link" className="mb-3">
                <Form.Label className="small text-body-secondary">Link</Form.Label>
                <InputGroup>
                  <Form.Control readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
                  <Button variant={copied ? "success" : "primary"} onClick={copy}>
                    {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                    <span className="ms-1">{copied ? "Copied" : "Copy"}</span>
                  </Button>
                </InputGroup>
              </Form.Group>
              {nativeShare && (
                <Button variant="outline-primary" className="w-100 mb-3" onClick={share}>
                  <Share2 size={16} className="me-1" aria-hidden="true" />
                  Send with…
                </Button>
              )}
              <div className="d-flex flex-wrap gap-2">
                <Button variant="outline-secondary" onClick={() => call("POST")} disabled={busy}>
                  Make a new link
                </Button>
                <Button variant="outline-danger" onClick={() => call("DELETE")} disabled={busy}>
                  Stop sharing
                </Button>
              </div>
              <p className="small text-body-secondary mt-2 mb-0">
                If the link went further than you meant, make a new one: the old one stops working straight away.
              </p>
            </>
          ) : (
            <>
              <p>
                Make a link to send this recipe to someone who isn&rsquo;t in your household. Anyone with the link can
                read it — ingredients, method, notes and photos — without signing in. They won&rsquo;t see who made it,
                your ratings or anything else in Pickl.
              </p>
              <p className="text-body-secondary">You can stop sharing at any time, and the link stops working.</p>
              <Button onClick={() => call("POST")} disabled={busy} className="w-100">
                Make a link
              </Button>
            </>
          )}
        </div>
      </Sheet>
    </>
  );
}
