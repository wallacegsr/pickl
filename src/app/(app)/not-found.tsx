import Link from "next/link";

export const metadata = { title: "Not found" };

/** A recipe or page that isn't there, or isn't this person's to see; it never says which. */
export default function NotFoundInApp() {
  return (
    <div className="pickl-message">
      <h1 className="h3">That isn&apos;t in the jar</h1>
      <p className="text-body-secondary">
        It may have been deleted, or it belongs to someone else. Check the link, or go back to your recipes.
      </p>
      <div className="d-flex flex-wrap justify-content-center gap-2">
        <Link href="/recipes" className="btn btn-primary">
          Recipes
        </Link>
        <Link href="/plan" className="btn btn-outline-secondary">
          This week&apos;s plan
        </Link>
      </div>
    </div>
  );
}
