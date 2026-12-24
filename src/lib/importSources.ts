import type { ImportItem, ImportPhoto, ImportSource } from "@/lib/importRun";
import { makeThumbnail, preparePhoto } from "@/lib/photoPrepare";
import { readRecipeArray } from "@/lib/recipeFile";

/** Turns whatever file someone chose into recipes to send. Browser only: it prepares photos. */

export interface OpenedFile {
  from: "paprika" | "json";
  source: ImportSource;
}

/** As many as a recipe may hold (MAX_PHOTOS_PER_RECIPE, which is server code). */
const MAX_PHOTOS = 12;

const NOT_RECIPES =
  "That isn't a file of recipes Pickl can read. It takes a .paprikarecipes file, or JSON from Pickl or the recipe scraper.";

/** Opens a chosen file. Throws an Error to show the person when it can't be used. */
export async function openImportFile(file: File): Promise<OpenedFile> {
  // JSON says so itself. Anything else is worth loading the rest for, which is
  // a fair amount of code for one tab of one page.
  if (/^\uFEFF?\s*[[{]/.test(await file.slice(0, 64).text())) return { from: "json", source: openJson(await file.text()) };
  const paprikaLib = typeof DecompressionStream === "undefined" ? null : await import("@/lib/paprika").catch(() => null);
  if (!paprikaLib) throw new Error("This browser couldn't open that file. Try an up-to-date one, or another device.");
  const paprika = await paprikaLib.openPaprikaFile(file);
  if (paprika) {
    return {
      from: "paprika",
      source: {
        count: paprika.count,
        label: paprika.label,
        async read(index) {
          const { recipe, photos, trashed } = await paprika.read(index);
          if (!recipe.name) throw new Error("It has no name.");
          if (trashed) return { leftOut: "In Paprika's trash.", name: recipe.name };
          return { recipe: { ...recipe }, ...(await preparePhotos(photos)) };
        },
      },
    };
  }
  throw new Error(NOT_RECIPES);
}

/** Recipes in Pickl's own JSON: an export, or what the recipe scraper writes. */
export function openJson(text: string): ImportSource {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(NOT_RECIPES);
  }
  const list = readRecipeArray(body);
  if (!list.ok) throw new Error(list.error);
  if (list.items.length === 0) throw new Error("That file has no recipes in it.");
  return {
    count: list.items.length,
    async read(index): Promise<ImportItem> {
      const item = list.items[index];
      if (!item || typeof item !== "object") return { recipe: { name: item } };
      const { photos, ...recipe } = item as Record<string, unknown>;
      // Left out if there are none, and sent as it is if it isn't a list, for the server to say so.
      if (!Array.isArray(photos)) return { recipe: photos === undefined ? recipe : { ...recipe, photos } };
      return { recipe, photos: await Promise.all(photos.map(withThumbnail)) };
    },
  };
}

/** Pickl's own photos are the right size already; exports leave out the small copies. */
async function withThumbnail(photo: unknown): Promise<ImportPhoto> {
  const given = photo as ImportPhoto;
  if (!given || typeof given.data !== "string" || given.thumb) return given;
  try {
    return { ...given, thumb: await toBase64(await makeThumbnail(fromBase64(given.data))) };
  } catch {
    return given;
  }
}

/** Photos from another app, made the size Pickl keeps, one at a time so that a phone copes. */
async function preparePhotos(found: string[]): Promise<Pick<ImportItem, "photos" | "photoProblems">> {
  const photos: ImportPhoto[] = [];
  const photoProblems: string[] = [];
  for (const [n, data] of found.slice(0, MAX_PHOTOS).entries()) {
    try {
      const { blob } = await preparePhoto(new File([fromBase64(data)], `Photo ${n + 1}`));
      photos.push({ data: await toBase64(blob), thumb: await toBase64(await makeThumbnail(blob)) });
    } catch {
      photoProblems.push(`Photo ${n + 1} couldn't be read.`);
    }
  }
  if (found.length > MAX_PHOTOS) photoProblems.push(`Only the first ${MAX_PHOTOS} photos are kept.`);
  return { photos, photoProblems };
}

function fromBase64(text: string): Blob {
  const binary = atob(text.startsWith("data:") ? text.slice(text.indexOf(",") + 1) : text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes]);
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
