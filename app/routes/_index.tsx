import type { LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json } from "@remix-run/node";
import { Form, Link, useLoaderData } from "@remix-run/react";
import { prisma } from "~/db.server";
import { AdCard } from "~/components/AdCard";
import { Pagination } from "~/components/Pagination";
import { SearchBar } from "~/components/SearchBar";

const getSiteUrl = () =>
  (typeof process !== "undefined" && process.env?.SITE_URL) ||
  (typeof window !== "undefined" ? window.location.origin : "http://localhost:5173");

export const meta: MetaFunction = ({ location }) => {
  const siteUrl = getSiteUrl();
  const canonical = `${siteUrl}/`;
  const description =
    "Discover the creativity behind campaigns that captured the world's attention.";
  const tags: any[] = [
    { title: "Brandit — The Art of Advertising" },
    { name: "description", content: description },
    { tagName: "link", rel: "canonical", href: canonical },
    { property: "og:type", content: "website" },
    { property: "og:url", content: canonical },
    { property: "og:title", content: "Brandit — The Art of Advertising" },
    { property: "og:description", content: description },
    { property: "og:image", content: `${siteUrl}/og-default.png` },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: "Brandit — The Art of Advertising" },
    { name: "twitter:description", content: description },
    { name: "twitter:image", content: `${siteUrl}/og-default.png` },
  ];

  if (location?.search && location.search.includes("page=")) {
    tags.push({ name: "robots", content: "noindex, follow" });
  }

  return tags;
};

const PAGE_SIZE = 24;

// Shared select fields for ad cards
const adCardSelect = {
  id: true,
  title: true,
  platform: true,
  externalId: true,
  imageUrl: true,
  featuredAt: true,
  brand: { select: { name: true, slug: true } },
  org: { select: { name: true, slug: true } },
} as const;

// Only ads that will render an image thumbnail (no blank placeholders)
const hasImageOR = [
  { platform: "YOUTUBE" as const, externalId: { not: null } },
  { imageUrl: { not: null } },
];

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const pageParam = url.searchParams.get("page");
  const page = Math.max(1, parseInt(pageParam || "1", 10) || 1);

  const baseWhere = { status: "APPROVED" as const, OR: hasImageOR };

  const [highlightedAds, totalApprovedAds, latestAds] = await Promise.all([
    prisma.ad.findMany({
      where: { ...baseWhere, featuredAt: { not: null } },
      orderBy: { featuredAt: "desc" },
      take: 12,
      select: adCardSelect,
    }),
    prisma.ad.count({ where: baseWhere }),
    prisma.ad.findMany({
      where: baseWhere,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: adCardSelect,
    }),
  ]);

  const totalPages = Math.ceil(totalApprovedAds / PAGE_SIZE);

  return json(
    { highlightedAds, latestAds, currentPage: page, totalPages, totalApprovedAds },
    { headers: { "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=600" } }
  );
}

export default function Index() {
  const { highlightedAds, latestAds, currentPage, totalPages, totalApprovedAds } =
    useLoaderData<typeof loader>();

  return (
    <div className="home-wrapper">
      {/* ── Hero ── */}
      {currentPage === 1 && (
        <section className="hero-section" aria-label="Hero">
          {/* Spotlight overlay — rendered as a CSS layer, not SVG */}
          <div className="hero-spotlight" aria-hidden="true" />

          <div className="hero-content">
            <div className="hero-line" aria-hidden="true" />
            <h1 className="hero-title">
              The Art of
              <br />
              <span className="hero-title-dim">Advertising.</span>
            </h1>
            <p className="hero-subtitle">
              Discover the creativity behind campaigns that
              <br />
              captured the world's attention.
            </p>

            <div className="hero-search-container">
              <SearchBar
                placeholder="Search campaigns, brands, agencies..."
                className="hero-search-bar"
              />
            </div>
          </div>

          {/* ── Clapperboard photo ── */}
          <div className="hero-visual" aria-hidden="true">
            <img
              src="/images/clapperboard-hero.png"
              alt=""
              className="hero-clapperboard-img"
              draggable={false}
            />
          </div>
        </section>
      )}

      {/* ── Main content below hero ── */}
      <div className="home-content">
        {/* Highlighted Campaigns */}
        {currentPage === 1 && highlightedAds.length > 0 && (
          <section
            className="highlighted-section"
            aria-labelledby="highlighted-heading"
          >
            <div className="section-title-wrap">
              <h2 id="highlighted-heading" className="section-title">
                <span className="section-star" aria-hidden="true">★</span>
                Highlighted Campaigns
              </h2>
              <Link to="/brands" className="view-all-link">
                View all →
              </Link>
            </div>
            <div className="highlighted-grid">
              {highlightedAds.map((ad) => (
                <AdCard key={ad.id} ad={ad} />
              ))}
            </div>
          </section>
        )}

        {/* Latest Grid */}
        <section aria-labelledby="latest-heading">
          {currentPage === 1 && (
            <div className="section-title-wrap">
              <h2 id="latest-heading" className="section-title">
                Latest Campaigns
              </h2>
              <span className="section-count">{totalApprovedAds} total</span>
            </div>
          )}

          {latestAds.length > 0 ? (
            <div className="ads-grid">
              {latestAds.map((ad) => (
                <AdCard key={ad.id} ad={ad} />
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <h3>No campaigns yet</h3>
              <p>
                Check back soon as new campaigns are added to the library.
              </p>
            </div>
          )}

          <Pagination currentPage={currentPage} totalPages={totalPages} />
        </section>
      </div>
    </div>
  );
}
