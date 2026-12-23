import { NextResponse, type NextRequest } from "next/server";
import { FOREIGN_WRITE_ERROR, isForeignWrite, pagePolicy } from "@/lib/requestGuards";

/**
 * Runs before every page and API route: refuses writes sent from another
 * origin, and gives each page its script policy. Who is signed in is not
 * checked here; pages and routes do that themselves.
 */
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (pathname.startsWith("/api/")) {
    // These two take an API token and never the session cookie, so there is
    // nothing another site could borrow, and tools call them from anywhere.
    const byToken = pathname.startsWith("/api/v1/") || pathname === "/api/mcp";
    if (!byToken && isForeignWrite(req.method, req.headers)) {
      return NextResponse.json({ error: FOREIGN_WRITE_ERROR }, { status: 403 });
    }
    return NextResponse.next();
  }

  const nonce = btoa(crypto.randomUUID());
  const policy = pagePolicy(nonce, { dev: process.env.NODE_ENV === "development" });
  const headers = new Headers(req.headers);
  // The root layout reads the first; Next reads the second for its own scripts.
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", policy);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("Content-Security-Policy", policy);
  return res;
}

export const config = {
  matcher: [
    /*
     * Everything except files served as they are (anything with an extension,
     * and Next's own assets), and the bulk import. That one takes bodies of up
     * to 100 MB and Next cuts what it holds for a proxy off at 10 MB, so the
     * route makes the origin check itself.
     */
    "/((?!_next/|api/recipes/import$|[^/]+\\.[a-z0-9]+$).*)",
  ],
};
