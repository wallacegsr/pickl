import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";

/**
 * Where "Share → Pickl" lands: the web app's share target and the Android
 * app both open `/share?url=…`.
 *
 * It exists because the signed-in pages can't do this themselves. The (app)
 * layout sends anyone without a session to /login, and a layout is not told
 * which page was asked for, so a share made while signed out used to arrive at
 * the login page with the link gone. This page sits outside that layout: it
 * sends a signed-in person straight on to the import, and anyone else to log
 * in first with the import as `next`, so the link survives signing in.
 *
 * It only forwards the three share fields, never anything else from the query.
 */
export default async function SharePage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await props.searchParams;
  const forward = new URLSearchParams();
  for (const key of ["url", "text", "title"] as const) {
    const value = query[key];
    const first = Array.isArray(value) ? value[0] : value;
    if (first) forward.set(key, first.slice(0, 4000));
  }
  const target = `/recipes/import${forward.size > 0 ? `?${forward}` : ""}`;

  const session = await auth();
  if (!session?.user) redirect(`/login?next=${encodeURIComponent(target)}`);
  redirect(target);
}
