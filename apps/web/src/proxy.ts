import { type NextRequest, NextResponse } from "next/server";

// Optimistic check only: no session cookie, no member rooms. The page itself verifies the
// session with Better Auth before reading anything (the Actor comes from the session).
const SESSION_COOKIES = ["kosha.session_token", "__Secure-kosha.session_token"];

export function proxy(request: NextRequest) {
  if (SESSION_COOKIES.some((name) => request.cookies.has(name)))
    return NextResponse.next();
  return NextResponse.redirect(new URL("/", request.url));
}

export const config = {
  matcher: ["/home"],
};
