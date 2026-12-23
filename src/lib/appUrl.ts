/**
 * The app's public base URL, for every link that leaves the server: emails,
 * the API's recipe URLs, and redirects from a link in an email.
 *
 * Never the address a request came in on. Behind a reverse proxy or inside a
 * container the server only knows the address it is bound to, which is not one
 * a browser can open.
 *
 * Its own module so code that only needs a link does not import the Google
 * OAuth client to get one.
 */
export function getAppBaseUrl(): string {
  return (
    process.env.APP_BASE_URL ||
    process.env.NEXTAUTH_URL ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");
}
