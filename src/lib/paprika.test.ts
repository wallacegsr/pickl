import assert from "node:assert/strict";
import { it } from "node:test";
import { gzipSync } from "node:zlib";
import { fromPaprika, openPaprikaFile, plainText, readNutrition } from "@/lib/paprika";
import { parseDurationMinutes, parseServings } from "@/lib/recipeText";
import { recipeSchema } from "@/lib/validators";
import { readZip } from "@/lib/zip";
import { makePaprikaFile, makeZip } from "@/test/zip";

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

it("reads zips as different programs write them", async () => {
  const files = [
    { name: "My Recipes/", data: Buffer.alloc(0), stored: true },
    { name: "My Recipes/Crème brûlée.txt", data: Buffer.from("one ".repeat(500)) },
    { name: "two.txt", data: Buffer.from("two"), stored: true },
  ];
  for (const options of [{}, { zip64: true }, { comment: "made by hand" }]) {
    const entries = await readZip(makeZip(files, options));
    assert.deepEqual(entries.map((e) => e.name), ["My Recipes/Crème brûlée.txt", "two.txt"]);
    assert.equal(text(await entries[0]!.read(10_000)), "one ".repeat(500));
    assert.equal(text(await entries[1]!.read(10_000)), "two");
    await assert.rejects(entries[0]!.read(100), /too big/);
  }
});

it("says so when a zip is cut short", async () => {
  const whole = makeZip([{ name: "a.txt", data: Buffer.from("a") }]);
  await assert.rejects(readZip(whole.slice(0, whole.size - 30)), /damaged or only partly downloaded/);
});

it("opens a Paprika export, or one recipe from it, whatever the file is called", async () => {
  const many = await openPaprikaFile(makePaprikaFile([{ name: "Soup" }, { name: "Pie", in_trash: true }]));
  assert.equal(many?.count, 2);
  assert.equal((await many!.read(0)).recipe.name, "Soup");
  assert.equal((await many!.read(1)).trashed, true);
  const one = await openPaprikaFile(new Blob([gzipSync(JSON.stringify({ name: "Soup, on its own" }))]));
  assert.equal(one?.count, 1);
  assert.equal((await one!.read(0)).recipe.name, "Soup, on its own");
  assert.equal(await openPaprikaFile(new Blob(['[{"name":"Not a zip"}]'])), null);
});

it("one bad recipe doesn't spoil the file, and other zips say what they are", async () => {
  const file = await openPaprikaFile(
    makeZip([
      { name: "Good.paprikarecipe", data: gzipSync('{"name":"Good"}') },
      { name: "Bad.paprikarecipe", data: Buffer.from("not gzipped at all, just some words") },
      { name: "__MACOSX/._Good.paprikarecipe", data: Buffer.from("junk") },
    ])
  );
  assert.equal(file?.count, 2);
  assert.equal((await file!.read(0)).recipe.name, "Good");
  await assert.rejects(file!.read(1));
  assert.equal(file!.label(1), "Bad");
  const page = { name: "Recipes/Soup.html", data: Buffer.from("<html>") };
  await assert.rejects(openPaprikaFile(makeZip([page])), /Paprika Recipe Format/);
  await assert.rejects(openPaprikaFile(makeZip([{ ...page, name: "Mine.paprikarecipes" }])), /Unzip it/);
  await assert.rejects(openPaprikaFile(makeZip([{ ...page, name: "a.jpg" }])), /no Paprika recipes/);
});

it("puts each field where Pickl keeps it, and the rest in the notes", () => {
  const { recipe } = fromPaprika({
    name: " Beef  stew ",
    description: "Sunday **best**.",
    ingredients: "2 onions\r\n\r\nSauce:\r\n1 tin tomatoes",
    directions: "1. Brown the beef.\n\n2. Simmer.",
    notes: "Better the _next day_.",
    prep_time: "20 min",
    cook_time: "2 1/2 hrs",
    total_time: "overnight",
    servings: "4-6 servings",
    difficulty: "Easy",
    rating: 4,
    source: "Grandma",
    source_url: "",
    nutritional_info: "Calories: 520 kcal\nProtein: 41g\nSodium: 300mg",
    categories: ["Dinner", "Slow cooker", "slow cooker", "Soups, stews"],
  });
  assert.deepEqual(recipe, {
    name: "Beef stew",
    ingredients: "2 onions\n\nSauce:\n1 tin tomatoes",
    instructions: "1. Brown the beef.\n\n2. Simmer.",
    prepTimeMinutes: 20,
    cookTimeMinutes: 150,
    servings: 4,
    caloriesPerServing: 520,
    proteinGrams: 41,
    carbsGrams: null,
    fatGrams: null,
    sourceUrl: "",
    notes:
      "Sunday best.\n\nBetter the next day.\n\n" +
      "Source: Grandma\nTotal time: overnight\nServings: 4-6\nDifficulty: Easy\nRated 4 out of 5 in Paprika\n\n" +
      "Nutrition:\nCalories: 520 kcal\nProtein: 41g\nSodium: 300mg",
    tags: ["Slow cooker", "Soups stews"],
    mealType: ["dinner"],
  });
  assert.ok(recipeSchema.safeParse(recipe).success);
});

it("says nothing in the notes about what fitted", () => {
  const { recipe } = fromPaprika({
    name: "Toast",
    prep_time: "5 mins",
    cook_time: "10 mins",
    total_time: "15 mins",
    servings: "Serves 2",
    rating: 0,
    source: "SeriousEats.com",
    source_url: "https://www.seriouseats.com/toast?utm_source=mail#top",
    nutritional_info: "Calories: 1,200, Fat: 12.4 g, Total Carbohydrate 30g, 8g protein",
  });
  assert.equal(recipe.notes, "");
  assert.equal(recipe.sourceUrl, "https://www.seriouseats.com/toast");
  assert.deepEqual([recipe.caloriesPerServing, recipe.fatGrams, recipe.carbsGrams, recipe.proteinGrams], [1200, 12, 30, 8]);
});

it("keeps what a servings field says beyond a number", () => {
  const said = (servings: string) => {
    const { recipe } = fromPaprika({ name: "x", servings });
    return [recipe.servings, recipe.notes];
  };
  assert.deepEqual(said("Servings: 6"), [6, ""]);
  assert.deepEqual(said("Serves 4 to 6"), [4, "Servings: 4 to 6"]);
  assert.deepEqual(said("Makes 2 dozen"), [24, "Makes 2 dozen"]);
  assert.deepEqual(said("a crowd"), [null, "Servings: a crowd"]);
});

it("takes missing, null and unexpected fields in its stride", () => {
  const nothing = Object.fromEntries(
    ["description", "ingredients", "directions", "notes", "prep_time", "servings", "rating", "source_url", "categories",
      "photos", "photo_data", "photo_large", "nutritional_info"].map((key) => [key, null])
  );
  for (const fields of [{ name: "Leftovers" }, { name: "Leftovers", ...nothing }, { name: "Leftovers", servings: 4, categories: "x", photos: [null, 3, {}] }]) {
    const { recipe, photos } = fromPaprika(fields);
    assert.ok(recipeSchema.safeParse(recipe).success);
    assert.equal(recipe.notes, "");
    assert.deepEqual(photos, []);
  }
  assert.equal(recipeSchema.safeParse(fromPaprika({ ingredients: "x" }).recipe).success, false);
});

it("keeps a source that isn't an address, and never links to anything but the web", () => {
  const source = (source_url: string) => fromPaprika({ name: "x", source_url }).recipe;
  assert.equal(source("www.bbc.co.uk/food/pie").sourceUrl, "https://www.bbc.co.uk/food/pie");
  for (const odd of ["Mum's blue folder", "javascript:alert(1)", "p. 42"]) {
    assert.equal(source(odd).sourceUrl, "");
    assert.equal(source(odd).notes, `Source: ${odd}`);
  }
});

it("works out the cooking time from a total", () => {
  const times = (fields: Record<string, string>) => {
    const { recipe } = fromPaprika({ name: "x", ...fields });
    return [recipe.prepTimeMinutes, recipe.cookTimeMinutes, recipe.notes];
  };
  assert.deepEqual(times({ total_time: "1 hour" }), [null, 60, ""]);
  assert.deepEqual(times({ prep_time: "15 min", total_time: "1 hour" }), [15, 45, ""]);
  assert.deepEqual(times({ prep_time: "15 min", cook_time: "30 min", total_time: "3 hours" }), [15, 30, "Total time: 3 hours"]);
  assert.deepEqual(times({ prep_time: "15 min plus overnight" }), [15, null, "Prep time: 15 min plus overnight"]);
  assert.deepEqual(times({ prep_time: "0 min" }), [null, null, ""]);
});

it("takes out markup and leaves everything that only looks like it", () => {
  assert.equal(plainText("# Sauce\n**Mix** the *flour* and [recipe:Best Gravy]."), "Sauce:\nMix the flour and Best Gravy.");
  assert.equal(plainText("Fold.\n[photo:Folding]\nBake [photo:1] well.\n\n\n\nEat."), "Fold.\nBake well.\n\nEat.");
  assert.equal(plainText("See [this](https://a.example/b)."), "See this (https://a.example/b).");
  for (const same of ["2 * 3 * 4", "1 cup flour*\n* sifted", "my_file_name", "- one\n- two", "½ cup [packed] sugar"]) {
    assert.equal(plainText(same), same);
  }
});

it("only takes nutrition it is sure of", () => {
  assert.equal(readNutrition("Calories: 400 (whole recipe)").values.caloriesPerServing, null);
  assert.equal(readNutrition("Energy: 1200 kJ").values.caloriesPerServing, null);
  assert.equal(readNutrition("Saturated Fat: 5g").values.fatGrams, null);
  assert.equal(readNutrition("Saturated Fat: 5g").complete, false);
  assert.equal(readNutrition("350 calories").values.caloriesPerServing, 350);
});

it("treats a category as a meal only when it is nothing else", () => {
  const sorted = (...categories: string[]) => {
    const { tags, mealType } = fromPaprika({ name: "x", categories }).recipe;
    return { tags, mealType };
  };
  assert.deepEqual(sorted("Desserts"), { tags: [], mealType: ["any", "dessert"] });
  assert.deepEqual(sorted("Breakfast", "Lunches", "Main Course"), { tags: [], mealType: ["breakfast", "lunch", "dinner"] });
  assert.deepEqual(sorted("Dinner party", "Lunch box"), { tags: ["Dinner party", "Lunch box"], mealType: undefined });
});

it("doesn't keep the cropped copy of a photo that is there whole", () => {
  const picture = (letter: string) => letter.repeat(400);
  const photos = (fields: Record<string, unknown>) => fromPaprika({ name: "x", ...fields }).photos.map((p) => p[0]).join("");
  assert.equal(photos({ photo_data: picture("s"), photo: "s.jpg" }), "s");
  assert.equal(photos({ photo_data: picture("s"), photo_large: picture("L") }), "L");
  const list = [{ filename: "1.jpg", data: picture("a") }, { filename: "2.jpg", data: picture("b") }];
  assert.equal(photos({ photo_data: picture("s"), photo_large: "2.jpg", photos: list }), "ba");
  // Nothing says the square is one of them, so it stays.
  assert.equal(photos({ photo_data: picture("s"), photo_large: null, photos: list }), "sab");
});

it("reads times and servings the way people write them", () => {
  const minutes: Record<string, number | null> = {
    "20": 20, "1 hr 10 mins": 70, "1h30": 90, "1:30": 90, "1 1/2 hours": 90, "1½ hrs": 90, "1 and 1/2 hours": 90, "1,5 hours": 90,
    "½ hour": 30, "30-40 min": 40, "1 to 1 1/2 hours": 90, "30 min to 1 hour": 60, "1-2 hours": 120, "10-min": 10, "2 days": 2880,
    "1.5 hours": 90, overnight: null, "": null, "2 dishes": null,
  };
  for (const [typed, expected] of Object.entries(minutes)) assert.equal(parseDurationMinutes(typed), expected, typed);
  const servings: Record<string, number | null> = { "6": 6, "about 4 people": 4, "4-6": 4, "2 dozen cookies": 24, "a dozen": 12, "one loaf": null };
  for (const [typed, expected] of Object.entries(servings)) assert.equal(parseServings(typed), expected, typed);
});
