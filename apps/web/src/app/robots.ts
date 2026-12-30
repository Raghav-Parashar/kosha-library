import type { MetadataRoute } from "next";

/** The cover and the public catalogue may be indexed; members' and staff rooms and the API may not. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/ask",
        "/desk",
        "/home",
        "/privacy",
        "/shelf",
        "/sign-in",
        "/verify-email",
      ],
    },
  };
}
