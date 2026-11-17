import type { LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData, useLocation } from "@remix-run/react";
import { AdCard } from "~/components/AdCard";
import { FilterChipsBar, FilterForm, SearchPagination } from "~/components/FilterControls";
import { getUser } from "~/session.server";
import { getUserBookmarkedSet } from "~/utils/bookmarks.server";
import {
  buildFilterChips,
  getSearchFilterOptions,
  parseSearchParams,
  searchAds,
} from "~/utils/search.server";

const getSiteUrl = () =>
  (typeof process !== "undefined" && process.env?.SITE_URL) ||
  (typeof window !== "undefined" ? window.location.origin : "http://localhost:5173");

export const meta: MetaFunction = ({ location }) => {
  const siteUrl = getSiteUrl();
  const canonical = `${siteUrl}/professional`;
  const description =
    "Explore industry-leading professional advertising campaigns from the world's best agencies and brands.";
  const title = "Professional Advertising Campaigns — Brandit";
  const tags: any[] = [
    { title },
    { name: "description", content: description },
    { tagName: "link", rel: "canonical", href: canonical },
    { property: "og:type", content: "website" },
    { property: "og:url", content: canonical },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:image", content: `${siteUrl}/og-default.png` },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: description },
    { name: "twitter:image", content: `${siteUrl}/og-default.png` },
  ];

  if (location?.search && location.search.length > 1) {
    tags.push({ name: "robots", content: "noindex, follow" });
  }

  return tags;
};

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const user = await getUser(request);
  const params = parseSearchParams(url, "PROFESSIONAL" as any);

  const [{ ads, totalCount, totalPages, currentPage }, options] = await Promise.all([
    searchAds(params),
    getSearchFilterOptions(),
  ]);

  const adIds = ads.map((a) => a.id);
  const bookmarkedSet = await getUserBookmarkedSet(user?.id, adIds);
  const bookmarkedIds = Array.from(bookmarkedSet);

  // Lock "track" from being removed via chips since this is the dedicated professional feed
  const chips = buildFilterChips(url, params, ["track"]);

  const cacheControl = user
    ? "private, no-store"
    : "public, max-age=60, s-maxage=300, stale-while-revalidate=600";

  return json(
    {
      ads,
      totalCount,
      totalPages,
      currentPage,
      params,
      options,
      chips,
      bookmarkedIds,
      isLoggedIn: Boolean(user),
    },
    { headers: { "Cache-Control": cacheControl } }
  );
}

export default function ProfessionalPage() {
  const { ads, totalCount, totalPages, currentPage, params, options, chips, bookmarkedIds, isLoggedIn } =
    useLoaderData<typeof loader>();
  const location = useLocation();
  const currentUrl = new URL(`${location.pathname}${location.search}`, "http://localhost");

  return (
    <div className="track-feed-container">
      <header className="page-header">
        <h1 className="page-title">Professional Work</h1>
        <p className="page-subtitle">
          Commercial campaigns produced by world-class advertising agencies, studios, and production houses.
        </p>
      </header>

      {/* Filter Form with Track selector hidden */}
      <FilterForm
        params={params}
        actionUrl="/professional"
        options={options}
        hideTrackSelect={true}
        showSearchInput={true}
      />

      {/* Filter Chips */}
      <FilterChipsBar chips={chips} clearAllUrl="/professional" />

      {/* Results Grid */}
      <section className="search-results-section" aria-label="Professional campaigns">
        <div className="section-title-wrap">
          <h2 className="section-title">
            <span>Commercial Campaigns</span>
          </h2>
          <span className="section-count">{totalCount.toLocaleString()} total</span>
        </div>

        {ads.length > 0 ? (
          <div className="ads-grid">
            {ads.map((ad) => (
              <AdCard
                key={ad.id}
                ad={ad}
                isBookmarked={bookmarkedIds.includes(ad.id)}
                isLoggedIn={isLoggedIn}
              />
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <h3>No professional campaigns found</h3>
            <p>Try clearing filters or checking back soon.</p>
          </div>
        )}

        <SearchPagination
          currentPage={currentPage}
          totalPages={totalPages}
          url={currentUrl}
        />
      </section>
    </div>
  );
}

