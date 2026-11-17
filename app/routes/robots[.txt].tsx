import type { LoaderFunctionArgs } from "@remix-run/node";

export async function loader({ request }: LoaderFunctionArgs) {
  const siteUrl =
    process.env.SITE_URL ||
    (process.env.NODE_ENV === "production" ? "" : "http://localhost:5173");

  const robotsTxt = `User-agent: *
Allow: /

Disallow: /admin
Disallow: /api
Disallow: /me
Disallow: /saved
Disallow: /dashboard
Disallow: /login
Disallow: /register

Sitemap: ${siteUrl}/sitemap.xml
`;

  return new Response(robotsTxt, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=86400",
    },
  });
}
