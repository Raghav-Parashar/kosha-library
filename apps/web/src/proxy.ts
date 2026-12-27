import { type NextRequest, NextResponse } from "next/server";
import { parseLibraryHosts, slugForHost } from "@/server/library-hosts";

// Optimistic check only: no session cookie, no member rooms. The page itself verifies the
// session with Better Auth before reading anything (the Actor comes from the session).
const SESSION_COOKIES = ["kosha.session_token", "__Secure-kosha.session_token"];

export function proxy(request: NextRequest) {
  if (SESSION_COOKIES.some((name) => request.cookies.has(name)))
    return NextResponse.next();
  // The demo's way in is its cover; another library's is its sign-in card.
  const elsewhere = slugForHost(
    parseLibraryHosts(process.env.KOSHA_LIBRARY_HOSTS),
    request.headers.get("host"),
  );
  return NextResponse.redirect(
    new URL(elsewhere ? "/sign-in" : "/", request.url),
  );
}

export const config = {
  matcher: ["/home"],
};
