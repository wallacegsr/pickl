import { apiFetch, errorFrom, wasUnreachable } from "@/lib/apiFetch";
import { newId } from "@/lib/newId";
import type { ImportRowResult, ImportSummary } from "@/lib/recipeImport";

/**
 * Sends a file of recipes to the server a few at a time.
 *
 * A collection with its photos can be hundreds of megabytes: too much for one
 * request, for what a reverse proxy lets through, and for anyone to watch a
 * spinner over. In parts, there is progress to show, a stop button that works,
 * and a connection that drops costs one part rather than the whole import.
 *
 * Nothing needs remembering to pick up where it stopped. Recipes already in
 * the jar are skipped, so the same file again does the rest.
 */

export interface ImportPhoto {
  /** Base64. */
  data: string;
  /** The same photo made small, if this browser could. */
  thumb?: string;
}

export interface ImportItem {
  recipe: Record<string, unknown>;
  photos?: ImportPhoto[];
  /** Photos that never got as far as the server, and why. */
  photoProblems?: string[];
}

export interface ImportSource {
  count: number;
  /** What to call a recipe that couldn't be read. */
  label?(index: number): string | null;
  /** One recipe, or why it isn't being sent. Throws if it can't be read. */
  read(index: number): Promise<ImportItem | { leftOut: string; name: string | null }>;
}

export interface ImportRunOptions {
  visibility: "shared" | "private";
  allowDuplicates: boolean;
}

export interface ImportRunResult {
  summary: ImportSummary;
  /** Why it stopped before the end, if it did. */
  error: string | null;
  stopped: boolean;
}

/**
 * About what one photo upload may be (3 MB), so a proxy that lets those
 * through lets this through. One recipe with many photos can go over, and is
 * then sent alone.
 */
const PART_CHARS = 2_500_000;
const PART_RECIPES = 50;
const PART_TIMEOUT_MS = 5 * 60_000;
const RETRY_AFTER_MS = 2_000;

export async function runImport(
  source: ImportSource,
  { visibility, allowDuplicates }: ImportRunOptions,
  { onProgress, signal }: { onProgress?: (done: number) => void; signal?: AbortSignal } = {}
): Promise<ImportRunResult> {
  const run = newId();
  const rows: ImportRowResult[] = [];
  const addedUrls = new Set<string>();
  let part: { index: number; json: string; url: string; photoProblems: string[] }[] = [];
  let partSize = 0;
  let error: string | null = null;

  async function send(): Promise<boolean> {
    if (part.length === 0) return true;
    const sending = part;
    part = [];
    partSize = 0;
    const urls = [...new Set(sending.map((p) => p.url).filter((url) => addedUrls.has(url)))];
    const options = { visibility, allowDuplicates, run, addedUrls: urls };
    // Joined by hand: the photos have been through JSON.stringify once already.
    const body = `{"recipes":[${sending.map((p) => p.json).join(",")}],"options":${JSON.stringify(options)}}`;
    const res = await post(body, allowDuplicates ? 1 : 2, signal);
    if (!res) return false;
    if (!res.ok) {
      error =
        res.status === 413 && !res.headers.get("content-type")?.includes("json")
          ? "Something between this device and Pickl, usually a reverse proxy, refuses uploads this big. Whoever runs the server can raise its limit (client_max_body_size in nginx)."
          : wasUnreachable(res)
            ? "Lost touch with Pickl part way."
            : await errorFrom(res, "The import failed.");
      return false;
    }
    const answer = (await res.json().catch(() => null)) as ImportSummary | null;
    if (!Array.isArray(answer?.rows) || answer.rows.length !== sending.length) {
      error = "Pickl's answer couldn't be read, so the import stopped.";
      return false;
    }
    answer.rows.forEach((row, n) => {
      const { index, url, photoProblems } = sending[n]!;
      const problems = [...photoProblems, ...(row.photoProblems ?? [])];
      rows.push({ ...row, index, ...(problems.length > 0 ? { photoProblems: problems } : {}) });
      if (row.status === "imported" && url) addedUrls.add(url);
    });
    return true;
  }

  for (let index = 0; index < source.count && !signal?.aborted; index++) {
    let item: Awaited<ReturnType<ImportSource["read"]>>;
    try {
      item = await source.read(index);
    } catch (err) {
      rows.push({
        index,
        name: source.label?.(index) ?? null,
        status: "failed",
        reason: err instanceof Error ? err.message : "It couldn't be read.",
      });
      continue;
    }
    if ("leftOut" in item) {
      rows.push({ index, name: item.name, status: "skipped", reason: item.leftOut });
      continue;
    }
    const json = JSON.stringify(item.photos ? { ...item.recipe, photos: item.photos } : item.recipe);
    if (partSize > 0 && partSize + json.length > PART_CHARS && !(await send())) break;
    const url = typeof item.recipe.sourceUrl === "string" ? item.recipe.sourceUrl : "";
    part.push({ index, json, url, photoProblems: item.photoProblems ?? [] });
    partSize += json.length;
    if ((partSize > PART_CHARS || part.length >= PART_RECIPES) && !(await send())) break;
    onProgress?.(index + 1 - part.length);
  }
  if (!error && !signal?.aborted) await send();

  rows.sort((a, b) => a.index - b.index);
  const count = (status: ImportRowResult["status"]) => rows.filter((r) => r.status === status).length;
  return {
    summary: {
      imported: count("imported"),
      skipped: count("skipped"),
      failed: count("failed"),
      photos: rows.reduce((n, r) => n + (r.photos ?? 0), 0),
      rows,
    },
    error,
    stopped: Boolean(signal?.aborted),
  };
}

/**
 * Null when it was stopped. A part that did arrive, though the answer was
 * lost, is skipped the second time; without that check, once is all it gets.
 */
async function post(body: string, tries: 1 | 2, signal?: AbortSignal): Promise<Response | null> {
  for (let attempt = 1; ; attempt++) {
    if (signal?.aborted) return null;
    const res = await apiFetch("/api/recipes/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      timeoutMs: PART_TIMEOUT_MS,
    });
    const nobodyThere = wasUnreachable(res) || res.status === 502 || res.status === 503;
    if (!nobodyThere || attempt === tries) return res;
    await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
  }
}
