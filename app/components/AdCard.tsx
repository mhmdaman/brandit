import { useState } from "react";
import { Link } from "@remix-run/react";
import { BookmarkButton } from "./BookmarkButton";

export interface AdCardProps {
  ad: {
    id: string;
    title: string;
    platform: string;
    externalId: string | null;
    imageUrl: string | null;
    featuredAt?: string | Date | null;
    track?: string;
    school?: string | null;
    course?: string | null;
    brand: {
      name: string;
      slug: string;
    };
    org?: {
      name: string;
      slug: string;
    } | null;
  };
  isBookmarked?: boolean;
  isLoggedIn?: boolean;
}

export function AdCard({ ad, isBookmarked = false, isLoggedIn = false }: AdCardProps) {
  // null = verifying, true = valid cover image loaded, false = missing/broken/dot-dot-dot placeholder
  const [hasValidImage, setHasValidImage] = useState<boolean | null>(null);

  // Determine thumbnail URL
  let thumbnailUrl: string | null = null;
  if (ad.imageUrl) {
    thumbnailUrl = ad.imageUrl;
  } else if (ad.platform === "YOUTUBE" && ad.externalId) {
    thumbnailUrl = `https://i.ytimg.com/vi/${ad.externalId}/hqdefault.jpg`;
  }

  return (
    <article
      className="ad-card"
      id={`ad-card-${ad.id}`}
    >
      <div className="ad-card-thumb-wrap">
        <Link to={`/ads/${ad.id}`} className="ad-card-thumb-link" tabIndex={-1} aria-hidden="true">
          {thumbnailUrl && hasValidImage !== false ? (
            <img
              src={thumbnailUrl}
              alt={ad.title}
              className="ad-card-thumb"
              loading="lazy"
              width={480}
              height={270}
              ref={(node) => {
                if (node && node.complete && hasValidImage === null) {
                  // If already loaded or cached, inspect dimensions immediately:
                  // YouTube returns a 120x90 image (grey TV screen with '...') for invalid/dead IDs
                  if (node.naturalWidth <= 120 || node.naturalHeight <= 90) {
                    setHasValidImage(false);
                  } else {
                    setHasValidImage(true);
                  }
                }
              }}
              onLoad={(e) => {
                // YouTube serves a 120x90 placeholder image with 3 dots when thumbnail is unavailable
                if (e.currentTarget.naturalWidth <= 120 || e.currentTarget.naturalHeight <= 90) {
                  setHasValidImage(false);
                } else {
                  setHasValidImage(true);
                }
              }}
              onError={() => setHasValidImage(false)}
            />
          ) : (
            <div className={`ad-card-thumb-fallback platform-${(ad.platform || "other").toLowerCase()}`}>
              <div className="thumb-fallback-center">
                <div className="thumb-fallback-play">
                  <svg viewBox="0 0 24 24" fill="currentColor">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                </div>
                <span className="thumb-fallback-platform-name">{ad.platform}</span>
              </div>
            </div>
          )}

          {ad.featuredAt && (
            <span className="badge-featured" title="Featured Campaign">
              ★ Featured
            </span>
          )}

          <span className="badge-platform">{ad.platform}</span>
        </Link>

        {/* Bookmark overlay button */}
        <BookmarkButton
          adId={ad.id}
          isBookmarked={isBookmarked}
          isLoggedIn={isLoggedIn}
          className="ad-card-bookmark"
        />
      </div>

      <div className="ad-card-body">
        <h3 className="ad-card-title">
          <Link to={`/ads/${ad.id}`}>{ad.title}</Link>
        </h3>

        <div className="ad-card-meta">
          <div className="ad-card-brand-row">
            <Link to={`/brands/${ad.brand.slug}`} className="ad-card-brand">
              {ad.brand.name}
            </Link>
          </div>
          {ad.org ? (
            <div className="ad-card-agency">
              <span>By</span>
              <Link to={`/agencies/${ad.org.slug}`}>{ad.org.name}</Link>
            </div>
          ) : (
            <div className="ad-card-agency" style={{ color: "var(--text-muted)" }}>
              <span>Agency: not credited</span>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
