import Link from "next/link";
import PicklMark from "@/components/brand/PicklMark";

export const metadata = { title: "Page not found" };

/**
 * Any address Pickl doesn't have. Outside the signed-in layout, since whoever
 * mistyped it may not be signed in. Next sends this along with every page, so
 * it stays small and plain.
 */
export default function NotFound() {
  return (
    <main className="pickl-message pickl-message-page">
      <PicklMark size={40} />
      <h1 className="h3 mt-3">There&apos;s no page here</h1>
      <p className="text-body-secondary">Check the address, or start from the plan.</p>
      <Link href="/" className="btn btn-primary">
        Open Pickl
      </Link>
    </main>
  );
}
