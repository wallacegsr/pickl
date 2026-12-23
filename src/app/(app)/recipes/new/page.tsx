import Link from "next/link";
import { auth } from "@/lib/auth";
import { isAdmin } from "@/lib/permissions";
import RecipeForm from "@/components/RecipeForm";
import { listVisibleTags } from "@/lib/tags";

export const metadata = { title: "New recipe" };

export default async function NewRecipePage() {
  const session = await auth();

  const existingTags = session?.user
    ? listVisibleTags(session.user).map((t) => t.name)
    : [];

  return (
    <div>
      <h2 className="mb-1">Add Recipe</h2>
      <p className="text-muted mb-4">
        Found it online? <Link href="/recipes/import">Import it from a link</Link> instead.
      </p>
      <RecipeForm isAdmin={isAdmin(session?.user)} existingTags={existingTags} />
    </div>
  );
}
