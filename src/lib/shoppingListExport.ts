import { csvField } from "@/lib/csv";
import type { MealType } from "@/db/schema";
import { sourcesSummary, type CombinedShoppingList } from "@/lib/shoppingCombine";
import type { DateRange, ShoppingDays } from "@/lib/shoppingDates";

export interface ExportIngredient {
  ingredientText: string;
  onHand: boolean;
}

export interface ExportMeal {
  mealType: MealType;
  recipeName: string;
  ingredients: ExportIngredient[];
}

export interface ExportDay {
  date: string;
  dayOfWeek: string;
  meals: ExportMeal[];
}

/** Something added to the list by hand rather than by a planned recipe. */
export interface ExportExtra {
  text: string;
  onHand: boolean;
}

const MEAL_LABELS: Record<MealType, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
};

/** Plain-text checklist, grouped by day/meal, using unicode checkbox glyphs; extras last. */
export function buildShoppingListText(days: ExportDay[], extras: ExportExtra[] = []): string {
  if (days.length === 0 && extras.length === 0) return "No meals planned.";

  const lines: string[] = [];
  for (const day of days) {
    lines.push(`${day.dayOfWeek}, ${day.date}`);
    lines.push("=".repeat(`${day.dayOfWeek}, ${day.date}`.length));
    lines.push("");
    for (const meal of day.meals) {
      lines.push(`${MEAL_LABELS[meal.mealType]} — ${meal.recipeName}`);
      if (meal.ingredients.length === 0) {
        // Ingredients are optional on a recipe; a bare heading reads like a
        // truncated file, so say why it is empty.
        lines.push("  (no ingredients listed)");
      }
      for (const ing of meal.ingredients) {
        lines.push(`  ${ing.onHand ? "☑" : "☐"} ${ing.ingredientText}`);
      }
      lines.push("");
    }
  }
  if (extras.length > 0) {
    lines.push("Extras");
    lines.push("======");
    lines.push("");
    for (const extra of extras) lines.push(`  ${extra.onHand ? "☑" : "☐"} ${extra.text}`);
  }
  return lines.join("\n").trimEnd() + "\n";
}

/** One row per ingredient: Date, Day, Meal, Recipe, Ingredient, On Hand. Extras have Meal "Extra". */
export function buildShoppingListCsv(days: ExportDay[], extras: ExportExtra[] = []): string {
  const header = ["Date", "Day", "Meal", "Recipe", "Ingredient", "On Hand"];
  const rows = [header];
  for (const day of days) {
    for (const meal of day.meals) {
      for (const ing of meal.ingredients) {
        rows.push([
          day.date,
          day.dayOfWeek,
          MEAL_LABELS[meal.mealType],
          meal.recipeName,
          ing.ingredientText,
          ing.onHand ? "Yes" : "No",
        ]);
      }
    }
  }
  for (const extra of extras) {
    rows.push(["", "", "Extra", "", extra.text, extra.onHand ? "Yes" : "No"]);
  }
  return rows.map((row) => row.map(csvField).join(",")).join("\r\n") + "\r\n";
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Rich-text HTML checklist for the clipboard: real (disabled, pre-checked
 * where on-hand) checkbox inputs inside a plain list, for apps that honor
 * pasted HTML (Google Docs, Word, Notion, Apple Notes). Apps that only
 * accept plain text (e.g. Google Keep, which auto-itemizes pasted lines
 * into an existing checklist note) fall back to the text/plain payload
 * written alongside this.
 */
export function buildShoppingListHtml(days: ExportDay[], extras: ExportExtra[] = []): string {
  if (days.length === 0 && extras.length === 0) return "<p>No meals planned.</p>";

  const parts: string[] = [];
  for (const day of days) {
    parts.push(`<h3>${escapeHtml(day.dayOfWeek)}, ${escapeHtml(day.date)}</h3>`);
    for (const meal of day.meals) {
      parts.push(
        `<p><strong>${escapeHtml(MEAL_LABELS[meal.mealType])} — ${escapeHtml(
          meal.recipeName
        )}</strong></p>`
      );
      parts.push('<ul style="list-style:none;padding-left:0;margin:0 0 12px 0;">');
      for (const ing of meal.ingredients) {
        parts.push(
          `<li><label><input type="checkbox" disabled${
            ing.onHand ? " checked" : ""
          } /> ${escapeHtml(ing.ingredientText)}</label></li>`
        );
      }
      parts.push("</ul>");
    }
  }
  if (extras.length > 0) {
    parts.push("<h3>Extras</h3>");
    parts.push('<ul style="list-style:none;padding-left:0;margin:0 0 12px 0;">');
    for (const extra of extras) {
      parts.push(
        `<li><label><input type="checkbox" disabled${
          extra.onHand ? " checked" : ""
        } /> ${escapeHtml(extra.text)}</label></li>`
      );
    }
    parts.push("</ul>");
  }
  return parts.join("\n");
}

/*
 * The Combined view's exports: things to buy by aisle, in store-walk order.
 * Pantry staples ("Already in the cupboard") are left out — they are not
 * things to buy, and a list to take to the shop is what these are for.
 */

const NOTHING_TO_BUY = "Nothing to buy.";

/** Plain-text checklist grouped by aisle, same glyphs as the By meal file. */
export function buildCombinedText(list: CombinedShoppingList): string {
  if (list.groups.length === 0) return `${NOTHING_TO_BUY}\n`;
  const lines: string[] = [];
  for (const group of list.groups) {
    lines.push(group.label);
    lines.push("=".repeat(group.label.length));
    lines.push("");
    for (const item of group.items) lines.push(`  ${item.onHand ? "☑" : "☐"} ${item.label}`);
    lines.push("");
  }
  return lines.join("\n").trimEnd() + "\n";
}

/** One row per combined item: Aisle, Item, On Hand, For ("Bolognese · Mon, Added by hand"). */
export function buildCombinedCsv(list: CombinedShoppingList): string {
  const rows = [["Aisle", "Item", "On Hand", "For"]];
  for (const group of list.groups) {
    for (const item of group.items) {
      rows.push([group.label, item.label, item.onHand ? "Yes" : "No", sourcesSummary(item.sources)]);
    }
  }
  return rows.map((row) => row.map(csvField).join(",")).join("\r\n") + "\r\n";
}

/** The clipboard's rich-text twin of buildCombinedText; see buildShoppingListHtml. */
export function buildCombinedHtml(list: CombinedShoppingList): string {
  if (list.groups.length === 0) return `<p>${NOTHING_TO_BUY}</p>`;
  const parts: string[] = [];
  for (const group of list.groups) {
    parts.push(`<h3>${escapeHtml(group.label)}</h3>`);
    parts.push('<ul style="list-style:none;padding-left:0;margin:0 0 12px 0;">');
    for (const item of group.items) {
      parts.push(
        `<li><label><input type="checkbox" disabled${item.onHand ? " checked" : ""} /> ${escapeHtml(
          item.label
        )}</label></li>`
      );
    }
    parts.push("</ul>");
  }
  return parts.join("\n");
}

export type ShoppingListView = "meal" | "combined";

const FILENAME_DAYS: Record<ShoppingDays, string> = { today: "today", next7: "next-7-days", week: "week" };

/**
 * By meal keeps the name it always had, so nothing changes for anyone who
 * never switches; the combined file says so in its name.
 */
export function shoppingListFilename(
  range: DateRange,
  days: ShoppingDays | "dates",
  format: "txt" | "csv",
  view: ShoppingListView = "meal"
): string {
  const which = days === "dates" ? `to-${range.to}` : FILENAME_DAYS[days];
  return `shopping-list-${range.from}-${which}${view === "combined" ? "-combined" : ""}.${format}`;
}
