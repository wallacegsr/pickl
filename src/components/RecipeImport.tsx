"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Alert, Button, Form, Nav, Spinner } from "react-bootstrap";
import ImportFilePane from "@/components/recipes/ImportFilePane";
import RecipeForm, { type RecipeFormValues } from "@/components/RecipeForm";
import { preparePhoto, type PreparedPhoto } from "@/lib/photoPrepare";
import { apiFetch } from "@/lib/apiFetch";

/**
 * The three ways a recipe gets into Pickl from somewhere else.
 *
 * They are deliberately different shapes, because the situations are:
 *
 *   - LINK is one recipe on a web page. The server reads the page's
 *     structured recipe data, and the result ends in the ordinary recipe form
 *     for the person to check, exactly like a paste. First, because it is
 *     what most people have: a link in a browser tab or a message.
 *   - PASTE is one recipe a person has in front of them, and the parse is
 *     guesswork, so it ends in the ordinary recipe form for them to check. It
 *     saves through POST /api/recipes like anything typed by hand.
 *   - FILE is a whole collection from another app or another Pickl. Nobody
 *     reviews four hundred recipes one by one, so it reports per row instead
 *     (src/components/recipes/ImportFilePane.tsx).
 *
 * This page is also the share target (the web manifest's, and the Android
 * app's): a shared link arrives as `sharedUrl` and is fetched straight away;
 * shared text with no link in it arrives as `sharedText` in the Paste box.
 * Either way only a draft appears — nothing is saved without pressing Save.
 */

type Pane = "link" | "paste" | "file";

export default function RecipeImport({
  isAdmin,
  existingTags,
  sharedUrl = null,
  sharedText = null,
}: {
  isAdmin: boolean;
  existingTags: string[];
  sharedUrl?: string | null;
  sharedText?: string | null;
}) {
  const [pane, setPane] = useState<Pane>(sharedText ? "paste" : "link");

  // Labels short enough that three tabs sit on one line on a phone.
  return (
    <div>
      <Nav variant="tabs" activeKey={pane} className="mb-3">
        <Nav.Item>
          <Nav.Link eventKey="link" onClick={() => setPane("link")}>
            From a link
          </Nav.Link>
        </Nav.Item>
        <Nav.Item>
          <Nav.Link eventKey="paste" onClick={() => setPane("paste")}>
            Paste
          </Nav.Link>
        </Nav.Item>
        <Nav.Item>
          <Nav.Link eventKey="file" onClick={() => setPane("file")}>
            From a file
          </Nav.Link>
        </Nav.Item>
      </Nav>

      {pane === "link" ? (
        <LinkPane
          isAdmin={isAdmin}
          existingTags={existingTags}
          sharedUrl={sharedUrl}
          onPasteInstead={() => setPane("paste")}
        />
      ) : pane === "paste" ? (
        <PastePane isAdmin={isAdmin} existingTags={existingTags} initialText={sharedText ?? ""} />
      ) : (
        <ImportFilePane isAdmin={isAdmin} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Link
// ---------------------------------------------------------------------------

interface LinkImportResponse {
  draft: Partial<RecipeFormValues>;
  photo?: { dataUrl: string; width: number; height: number };
  /** The household already has a recipe from this address; named only if you can open it. */
  duplicate?: { recipe: { id: string; name: string } | null };
}

interface LinkDraft {
  draft: Partial<RecipeFormValues>;
  photos: PreparedPhoto[];
  duplicate: LinkImportResponse["duplicate"] | null;
  host: string;
}

/** A data: URL as a File, for preparePhoto. No fetch(), so no CSP question. */
function dataUrlToFile(dataUrl: string): File {
  const comma = dataUrl.indexOf(",");
  const type = dataUrl.slice(5, comma).split(";")[0] || "image/jpeg";
  const binary = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], "recipe-photo", { type });
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "that page";
  }
}

function LinkPane({
  isAdmin,
  existingTags,
  sharedUrl,
  onPasteInstead,
}: {
  isAdmin: boolean;
  existingTags: string[];
  sharedUrl: string | null;
  /** Switches to the Paste tab — the way out when a site can't be read. */
  onPasteInstead: () => void;
}) {
  const [url, setUrl] = useState(sharedUrl ?? "");
  const [busy, setBusy] = useState(Boolean(sharedUrl));
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LinkDraft | null>(null);
  const autoStarted = useRef(false);

  async function runImport(target: string) {
    const res = await apiFetch("/api/recipes/import-url", {
      // The recipe site has to answer first, and then its photo.
      timeoutMs: 60_000,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: target }),
    });

    const body = await res.json().catch(() => null);
    if (!res.ok) {
      setBusy(false);
      setError(body?.error ?? "Couldn't reach Pickl. Check your connection and try again.");
      return;
    }
    const data = body as LinkImportResponse;

    // The photo goes through the same shrink-and-re-encode as one picked in
    // the form, then rides along as an unsaved photo. Any trouble here costs
    // the photo, never the recipe.
    const photos: PreparedPhoto[] = [];
    if (data.photo) {
      try {
        photos.push(await preparePhoto(dataUrlToFile(data.photo.dataUrl)));
      } catch {
        // No photo, then.
      }
    }
    setBusy(false);
    setResult({
      draft: data.draft,
      photos,
      duplicate: data.duplicate ?? null,
      host: hostOf(data.draft.sourceUrl || target),
    });
  }

  // A shared link starts on its own: sharing IS the request. Once only, and
  // the address bar is tidied so a reload does not fetch it again.
  useEffect(() => {
    if (!sharedUrl || autoStarted.current) return;
    autoStarted.current = true;
    window.history.replaceState(null, "", "/recipes/import");
    void runImport(sharedUrl);
  }, [sharedUrl]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    void runImport(url);
  }

  if (result) {
    const dup = result.duplicate;
    return (
      <div>
        <Alert variant="info" className="d-flex justify-content-between align-items-center">
          <span>
            Here is the recipe from {result.host}. <strong>Check it before saving</strong> —
            sites don&rsquo;t always label their recipes tidily.
          </span>
          <Button
            variant="outline-secondary"
            size="sm"
            className="ms-3 flex-shrink-0"
            onClick={() => setResult(null)}
          >
            Start over
          </Button>
        </Alert>
        {dup && (
          <Alert variant="warning">
            {dup.recipe ? (
              <>
                You already have this one:{" "}
                <Link href={`/recipes/${encodeURIComponent(dup.recipe.id)}`}>{dup.recipe.name}</Link>.
                Saving this makes a second copy.
              </>
            ) : (
              <>Someone in your household already has a recipe from this link. Saving this makes a second copy.</>
            )}
          </Alert>
        )}
        <RecipeForm
          draft={result.draft}
          draftPhotos={result.photos}
          isAdmin={isAdmin}
          existingTags={existingTags}
        />
      </div>
    );
  }

  return (
    <Form onSubmit={submit}>
      <p className="text-muted">
        Paste a link to a recipe page. Pickl reads the recipe the site publishes
        for search engines — name, ingredients, method, times and photo — and
        shows it to you to check before anything is saved.
      </p>
      <Form.Group className="mb-3" controlId="import-link">
        <Form.Label>Recipe link</Form.Label>
        <Form.Control
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder="https://…"
          value={url}
          disabled={busy}
          onChange={(e) => setUrl(e.target.value)}
        />
      </Form.Group>
      {error && (
        <Alert variant="danger" className="d-flex flex-wrap gap-2 align-items-center">
          <span className="me-auto">{error}</span>
          <Button variant="outline-danger" size="sm" onClick={onPasteInstead}>
            Paste it instead
          </Button>
        </Alert>
      )}
      <Button type="submit" disabled={busy || !url.trim()}>
        {busy ? (
          <>
            <Spinner as="span" animation="border" size="sm" className="me-2" />
            Fetching the recipe…
          </>
        ) : (
          "Import"
        )}
      </Button>
    </Form>
  );
}

// ---------------------------------------------------------------------------
// Paste
// ---------------------------------------------------------------------------

function PastePane({
  isAdmin,
  existingTags,
  initialText = "",
}: {
  isAdmin: boolean;
  existingTags: string[];
  /** Text shared to Pickl that had no link in it. */
  initialText?: string;
}) {
  const [text, setText] = useState(initialText);
  const [draft, setDraft] = useState<Partial<RecipeFormValues> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function parse(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);

    const res = await apiFetch("/api/recipes/parse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    setBusy(false);

    if (!res.ok) {
      const body = await res.json().catch(() => null);
      setError(body?.error ?? "Could not read that.");
      return;
    }
    setDraft(await res.json());
  }

  if (draft) {
    return (
      <div>
        <Alert variant="info" className="d-flex justify-content-between align-items-center">
          <span>
            Here is what Pickl made of it. <strong>Check it before saving</strong> —
            splitting a recipe apart is guesswork, and it does not always guess right.
          </span>
          <Button
            variant="outline-secondary"
            size="sm"
            className="ms-3 flex-shrink-0"
            onClick={() => setDraft(null)}
          >
            Start over
          </Button>
        </Alert>
        {/* The ordinary form, saving through the ordinary route. Nothing about
            this recipe is special once it has been read. */}
        <RecipeForm draft={draft} isAdmin={isAdmin} existingTags={existingTags} />
      </div>
    );
  }

  return (
    <Form onSubmit={parse}>
      <p className="text-muted">
        Paste a recipe from anywhere — a note, an email, a web page. Pickl will
        pull out the name, the ingredients and the method, and show you what it
        worked out so you can fix anything it got wrong.
      </p>
      <Form.Group className="mb-3" controlId="paste-recipe">
        <Form.Label className="visually-hidden">Recipe text</Form.Label>
        <Form.Control
          as="textarea"
          rows={14}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={"Grandma's Chili\n\nIngredients\n2 lbs ground beef\n1 onion, diced\n\nInstructions\nBrown the beef, add everything else, simmer.\n\nServes 6"}
          style={{ fontFamily: "var(--bs-font-monospace)", fontSize: "0.9rem" }}
        />
      </Form.Group>
      {error && <Alert variant="danger">{error}</Alert>}
      <Button type="submit" disabled={busy || !text.trim()}>
        {busy ? "Reading…" : "Read it"}
      </Button>
    </Form>
  );
}
