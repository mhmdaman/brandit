import type { LoaderFunctionArgs } from "@remix-run/node";
import { prisma } from "~/db.server";

const SITEMAP_LIMIT = 50_000;

export async function loader({ request }: LoaderFunctionArgs) {
  const siteUrl =
    process.env.SITE_URL ||
    (process.env.NODE_ENV === "production" ? "" : "http://localhost:5173");

  // Fetch approved ads, all brands, all orgs (capped at 50k total)
  const [ads, brands, orgs] = await Promise.all([
    prisma.ad.findMany({
      where: { status: "APPROVED" },
      select: { id: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: SITEMAP_LIMIT,
    }),
    prisma.brand.findMany({
      select: { slug: true },
      orderBy: { name: "asc" },
    }),
    prisma.organization.findMany({
      select: { slug: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const urls: Array<{ loc: string; lastmod?: string; priority?: string }> = [];

  // Static pages
  urls.push({ loc: `${siteUrl}/`, priority: "1.0" });
  urls.push({ loc: `${siteUrl}/brands`, priority: "0.8" });
  urls.push({ loc: `${siteUrl}/search`, priority: "0.6" });
  urls.push({ loc: `${siteUrl}/student`, priority: "0.7" });
  urls.push({ loc: `${siteUrl}/professional`, priority: "0.7" });

  // Brand pages
  for (const brand of brands) {
    urls.push({ loc: `${siteUrl}/brands/${brand.slug}`, priority: "0.7" });
  }

  // Agency/org pages
  for (const org of orgs) {
    urls.push({ loc: `${siteUrl}/agencies/${org.slug}`, priority: "0.7" });
  }

  // Ad pages
  for (const ad of ads) {
    urls.push({
      loc: `${siteUrl}/ads/${ad.id}`,
      lastmod: ad.createdAt.toISOString().slice(0, 10),
      priority: "0.6",
    });
  }

  const xmlItems = urls
    .slice(0, SITEMAP_LIMIT)
    .map((u) => {
      const lastmodTag = u.lastmod ? `\n    <lastmod>${u.lastmod}</lastmod>` : "";
      const priorityTag = u.priority ? `\n    <priority>${u.priority}</priority>` : "";
      return `  <url>\n    <loc>${u.loc}</loc>${lastmodTag}${priorityTag}\n  </url>`;
    })
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${xmlItems}
</urlset>`;

  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": "text/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
