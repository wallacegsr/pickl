"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, Button, Form, ProgressBar } from "react-bootstrap";
import ListRow, { ListRows } from "@/components/ui/ListRow";
import { useWakeLock } from "@/components/recipes/useWakeLock";
import { runImport, type ImportRunResult } from "@/lib/importRun";
import { openImportFile, openJson, type OpenedFile } from "@/lib/importSources";
import type { ImportSummary } from "@/lib/recipeImport";
import { showToast } from "@/lib/toast";

/** Skipped rows shown before the rest are only counted: a second run skips nearly all of them. */
const SKIPPED_SHOWN = 10;

interface Finished extends ImportRunResult {
  from: OpenedFile["from"];
  allowedDuplicates: boolean;
}

/**
 * A whole collection at once: an export from Paprika, from Pickl, or from the
 * recipe scraper. The file is read here in the browser and sent in parts (see
 * src/lib/importRun.ts), so its size doesn't matter and there is progress to
 * watch.
 */
export default function ImportFilePane({ isAdmin }: { isAdmin: boolean }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [json, setJson] = useState("");
  const [file, setFile] = useState<File | null>(null);
  /** What is in the chosen file; null while it is being opened, or if it couldn't be. */
  const [opened, setOpened] = useState<OpenedFile | null>(null);
  const [visibility, setVisibility] = useState<"shared" | "private">(isAdmin ? "shared" : "private");
  const [allowDuplicates, setAllowDuplicates] = useState(false);
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Finished | null>(null);
  const stop = useRef<AbortController | null>(null);
  const onScreen = useRef(true);
  const busy = progress !== null;
  /** All of it has been through, so there is nothing to press Import for until something changes. */
  const finished = result !== null && !result.error && !result.stopped;

  // A phone that locks its screen stops the page, and the import with it.
  useWakeLock(busy);
  useEffect(() => {
    if (!busy) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [busy]);
  useEffect(() => {
    onScreen.current = true;
    return () => {
      onScreen.current = false;
    };
  }, []);

  async function chooseFile(chosen: File | null) {
    setFile(chosen);
    setOpened(null);
    setError(null);
    setResult(null);
    if (!chosen) {
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    try {
      const found = await openImportFile(chosen);
      // Unless another was chosen meanwhile.
      if (fileRef.current?.files?.[0] === chosen) setOpened(found);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That file couldn't be read.");
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);
    let from = opened;
    if (!file) {
      try {
        from = { from: "json", source: openJson(json) };
      } catch (err) {
        setError((err as Error).message);
        return;
      }
    }
    if (!from) return;

    const of = from.source.count;
    setProgress({ done: 0, of });
    stop.current = new AbortController();
    const outcome = await runImport(
      from.source,
      { visibility, allowDuplicates },
      { signal: stop.current.signal, onProgress: (done) => setProgress({ done, of }) }
    );
    setProgress(null);
    setResult({ ...outcome, from: from.from, allowedDuplicates: allowDuplicates });
    // It carries on if they go to another page of Pickl, and says how it went.
    if (!onScreen.current) {
      if (outcome.error) showToast("error", `The import stopped. ${outcome.error}`);
      else showToast("success", `Import finished: ${headline(outcome.summary)}.`);
    }
    // The recipe list behind this page is now stale. Not when the server has gone,
    // though: a refresh that can't reach it reloads the page, message and all.
    if (!outcome.error) router.refresh();
  }

  return (
    <Form onSubmit={submit}>
      <p className="text-muted">
        Bring in a whole collection. Recipes already in the jar are skipped, so
        it&rsquo;s safe to choose the same file twice.
      </p>
      <ul className="text-muted">
        <li>
          <strong>From Paprika:</strong> choose Export in its settings (in the File
          menu on a computer), then <em>Paprika Recipe Format</em>. Photos come
          along and categories become tags. Anything Pickl has no place for, like
          a rating, goes in the recipe&rsquo;s notes.
        </li>
        <li>
          <strong>From Pickl, or the recipe scraper:</strong> the JSON file it saved.
        </li>
      </ul>

      <Form.Group className="mb-3" controlId="import-file">
        <Form.Label>Choose a file</Form.Label>
        {/* No `accept`: phones don't know what a .paprikarecipes file is, and
            grey out anything they can't match to the list. */}
        <Form.Control
          ref={fileRef}
          type="file"
          disabled={busy}
          onChange={(e) => {
            const chosen = (e.target as HTMLInputElement).files?.[0];
            if (chosen) void chooseFile(chosen);
          }}
        />
        {file && (
          <Form.Text className="d-block" aria-live="polite">
            {opened ? `${opened.from === "paprika" ? "Paprika export" : "Recipe file"}, ${recipes(opened.source.count)}. ` : ""}
            {!busy && (
              <Button variant="link" size="sm" className="p-0 align-baseline" onClick={() => void chooseFile(null)}>
                Clear
              </Button>
            )}
          </Form.Text>
        )}
      </Form.Group>

      {!file && (
        <Form.Group className="mb-3" controlId="import-json">
          <Form.Label>…or paste JSON</Form.Label>
          <Form.Control
            as="textarea"
            rows={5}
            value={json}
            disabled={busy}
            onChange={(e) => {
              setJson(e.target.value);
              setResult(null);
            }}
            placeholder='[{ "name": "Chilli", "ingredients": "…", "mealType": ["dinner"] }]'
            style={{ fontFamily: "var(--bs-font-monospace)", fontSize: "0.85rem" }}
          />
        </Form.Group>
      )}

      <fieldset className="mb-3" disabled={busy}>
        <legend className="fs-6 fw-semibold">Add them as</legend>
        <Form.Check
          type="radio"
          id="import-shared"
          name="import-visibility"
          label={
            <>
              Shared with the household
              {!isAdmin && (
                <span className="d-block text-muted small">
                  Only admins can add shared recipes.
                </span>
              )}
            </>
          }
          checked={visibility === "shared"}
          disabled={!isAdmin}
          onChange={() => {
            setVisibility("shared");
            setResult(null);
          }}
        />
        <Form.Check
          type="radio"
          id="import-private"
          name="import-visibility"
          label="Private to me"
          checked={visibility === "private"}
          onChange={() => {
            setVisibility("private");
            setResult(null);
          }}
        />
        <Form.Text>
          This decides for every recipe in the file, whatever the file itself
          says.
        </Form.Text>
      </fieldset>

      <Form.Check
        type="checkbox"
        id="import-duplicates"
        className="mb-3"
        label="Import recipes already in the jar"
        checked={allowDuplicates}
        disabled={busy}
        onChange={(e) => {
          setAllowDuplicates(e.target.checked);
          setResult(null);
        }}
      />

      {error && <Alert variant="danger">{error}</Alert>}
      {result && <Outcome {...result} />}

      {progress ? (
        <div>
          <p className="mb-2" id="import-progress">
            Importing {progress.done.toLocaleString()} of {recipes(progress.of)}. Keep Pickl open until it&rsquo;s done.
          </p>
          <ProgressBar now={progress.done} max={progress.of} aria-labelledby="import-progress" className="mb-3" />
          <Button variant="outline-secondary" onClick={() => stop.current?.abort()}>
            Stop
          </Button>
        </div>
      ) : finished ? (
        <Link href="/recipes" className="btn btn-primary">
          Go to your recipes
        </Link>
      ) : (
        <Button type="submit" disabled={file ? !opened : !json.trim()}>
          {opened ? `Import ${recipes(opened.source.count)}` : "Import"}
        </Button>
      )}
    </Form>
  );
}

function recipes(count: number): string {
  return `${count.toLocaleString()} ${count === 1 ? "recipe" : "recipes"}`;
}

function headline({ imported, skipped, failed, photos }: ImportSummary): string {
  return (
    `${imported} imported` +
    (skipped > 0 ? `, ${skipped} skipped` : "") +
    (failed > 0 ? `, ${failed} could not be read` : "") +
    (photos > 0 ? ` · ${photos} photo${photos === 1 ? "" : "s"} stored` : "")
  );
}

/**
 * The outcome as a sentence and a list of rows, not a card wrapping a
 * three-column table: "Chicken Pie, already here" is one line of prose, and a
 * table made it three cells to read.
 */
function Outcome({ summary, error, stopped, from, allowedDuplicates }: Finished) {
  const look = summary.rows.filter((r) => r.status === "failed" || (r.photoProblems?.length ?? 0) > 0);
  const skipped = summary.rows.filter((r) => r.status === "skipped" && !look.includes(r));
  const shown = [...look, ...skipped.slice(0, SKIPPED_SHOWN)];
  const more = skipped.length - SKIPPED_SHOWN;
  return (
    <section className="mb-3" aria-live="polite">
      {(error || stopped) && (
        <Alert variant="warning">
          {error ?? "Stopped."} What was imported is in the jar. To carry on, import the same file again
          {allowedDuplicates && ", with “Import recipes already in the jar” unticked"}.
        </Alert>
      )}
      <h3 className="h6">{headline(summary)}</h3>
      {shown.length > 0 && (
        <ListRows label="Rows that need a look">
          {shown.map((r) => (
            <ListRow
              key={r.index}
              title={r.name ?? `Recipe ${r.index + 1}`}
              meta={[
                // Where to find it in a file someone can open and read.
                from === "json" ? `Row ${r.index + 1} ·` : "",
                r.reason,
                ...(r.photoProblems ?? []),
              ]
                .filter(Boolean)
                .join(" ")}
              trailing={
                r.status === "failed" ? (
                  <span className="text-danger">Failed</span>
                ) : r.status === "skipped" ? (
                  "Skipped"
                ) : (
                  "Imported"
                )
              }
            />
          ))}
        </ListRows>
      )}
      {more > 0 && <p className="text-muted small mt-2 mb-0">And {recipes(more)} more, skipped for the same reasons.</p>}
    </section>
  );
}
