import { useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json } from "@remix-run/node";
import { Form, Link, useActionData, useLoaderData, useNavigation } from "@remix-run/react";
import { prisma } from "~/db.server";
import { AdEmbed } from "~/components/AdEmbed";
import { checkReportRateLimit, getClientIp } from "~/utils/rateLimit.server";

const getSiteUrl = () =>
  (typeof process !== "undefined" && process.env?.SITE_URL) ||
  (typeof window !== "undefined" ? window.location.origin : "http://localhost:5173");

export const meta: MetaFunction<typeof loader> = ({ data }) => {
  if (!data?.ad) {
    return [{ title: "Campaign Not Found — Brandit" }];
  }
  const ad = data.ad;
  const siteUrl = getSiteUrl();
  const canonical = `${siteUrl}/ads/${ad.id}`;
  const rawDescription =
    ad.description ||
    `Watch the campaign "${ad.title}" for ${ad.brand.name}${ad.org ? `, created by ${ad.org.name}` : ""}.`;
  const description = rawDescription.slice(0, 155);
  const ogImage = ad.imageUrl || `${siteUrl}/og-default.png`;
  const title = `${ad.title} — ${ad.brand.name} | Brandit`;

  return [
    { title },
    { name: "description", content: description },
    { tagName: "link", rel: "canonical", href: canonical },
    { property: "og:type", content: "video.other" },
    { property: "og:url", content: canonical },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:image", content: ogImage },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: description },
    { name: "twitter:image", content: ogImage },
  ];
};

export async function loader({ params }: LoaderFunctionArgs) {
  const { id } = params;

  if (!id) {
    throw new Response("Not found", { status: 404 });
  }

  const ad = await prisma.ad.findFirst({
    where: {
      id,
      status: "APPROVED",
    },
    select: {
      id: true,
      title: true,
      description: true,
      url: true,
      platform: true,
      externalId: true,
      imageUrl: true,
      medium: true,
      track: true,
      school: true,
      course: true,
      year: true,
      country: true,
      featuredAt: true,
      brand: {
        select: {
          id: true,
          name: true,
          slug: true,
          industry: true,
        },
      },
      product: {
        select: {
          id: true,
          name: true,
          slug: true,
        },
      },
      org: {
        select: {
          id: true,
          name: true,
          slug: true,
          country: true,
          website: true,
          verified: true,
        },
      },
      tags: {
        select: {
          id: true,
          name: true,
          slug: true,
        },
      },
    },
  });

  if (!ad) {
    throw new Response("Not found", { status: 404 });
  }

  return json(
    { ad },
    { headers: { "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=600" } }
  );
}

interface ActionData {
  reportError?: string;
  reportSuccess?: boolean;
}

export async function action({ request, params }: ActionFunctionArgs) {
  if (request.method.toUpperCase() !== "POST") {
    return json<ActionData>({ reportError: "Method not allowed" }, { status: 405 });
  }

  const { id } = params;
  if (!id) {
    throw new Response("Not found", { status: 404 });
  }

  const clientIp = getClientIp(request);
  if (await checkReportRateLimit(clientIp)) {
    return json<ActionData>(
      {
        reportError: "You have submitted too many reports recently. Please wait before submitting another.",
      },
      { status: 429 }
    );
  }

  const formData = await request.formData();
  const reason = (formData.get("reason") as string)?.trim();

  if (!reason || reason.length < 5) {
    return json<ActionData>(
      {
        reportError: "Please provide a detailed reason for reporting this ad (at least 5 characters).",
      },
      { status: 400 }
    );
  }

  if (reason.length > 1000) {
    return json<ActionData>(
      {
        reportError: "Report reason cannot exceed 1000 characters.",
      },
      { status: 400 }
    );
  }

  await prisma.report.create({
    data: {
      adId: id,
      reason,
    },
  });

  return json<ActionData>({ reportSuccess: true });
}

function buildJsonLd(ad: ReturnType<typeof useLoaderData<typeof loader>>["ad"]) {
  const isVideo =
    ad.platform === "YOUTUBE" || ad.platform === "VIMEO";

  if (isVideo) {
    return {
      "@context": "https://schema.org",
      "@type": "VideoObject",
      name: ad.title,
      description:
        ad.description ||
        `Campaign by ${ad.brand.name}${ad.org ? ` from ${ad.org.name}` : ""}.`,
      thumbnailUrl: ad.imageUrl || undefined,
      uploadDate: undefined,
      embedUrl:
        ad.platform === "YOUTUBE" && ad.externalId
          ? `https://www.youtube.com/embed/${ad.externalId}`
          : ad.platform === "VIMEO" && ad.externalId
          ? `https://player.vimeo.com/video/${ad.externalId}`
          : undefined,
    };
  }

  return {
    "@context": "https://schema.org",
    "@type": "CreativeWork",
    name: ad.title,
    description:
      ad.description ||
      `Campaign by ${ad.brand.name}${ad.org ? ` from ${ad.org.name}` : ""}.`,
    image: ad.imageUrl || undefined,
    creator: ad.org ? { "@type": "Organization", name: ad.org.name } : undefined,
    about: { "@type": "Brand", name: ad.brand.name },
  };
}

export default function AdDetail() {
  const { ad } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  const [showReportForm, setShowReportForm] = useState(false);

  const jsonLd = buildJsonLd(ad);
  const jsonLdString = JSON.stringify(jsonLd).replace(/</g, "\\u003c");

  return (
    <div id={`ad-detail-${ad.id}`} className="detail-page-container">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdString }}
      />
      {/* Breadcrumbs */}
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        <Link to="/">Home</Link>
        <span className="breadcrumbs-sep">/</span>
        <Link to={`/brands/${ad.brand.slug}`}>{ad.brand.name}</Link>
        <span className="breadcrumbs-sep">/</span>
        <span aria-current="page">{ad.title}</span>
      </nav>

      <div className="ad-detail-layout">
        {/* Main Column: Embed & Description */}
        <section className="ad-main-column">
          <AdEmbed
            platform={ad.platform}
            externalId={ad.externalId}
            url={ad.url}
            title={ad.title}
            imageUrl={ad.imageUrl}
          />

          <div className="ad-header-area">
            <h1 className="ad-title-large">{ad.title}</h1>
            {ad.description && <p className="ad-description">{ad.description}</p>}
          </div>
        </section>

        {/* Sidebar: Metadata Attributes */}
        <aside className="ad-sidebar-card" aria-label="Campaign Details">
          <h2 className="ad-sidebar-title">Campaign Information</h2>

          <div className="attributes-list">
            <div className="attribute-row">
              <span className="attr-label">Brand</span>
              <span className="attr-value">
                <Link to={`/brands/${ad.brand.slug}`}>{ad.brand.name}</Link>
              </span>
            </div>

            {ad.product && (
              <div className="attribute-row">
                <span className="attr-label">Product</span>
                <span className="attr-value">{ad.product.name}</span>
              </div>
            )}

            <div className="attribute-row">
              <span className="attr-label">Posting Agency</span>
              <span className="attr-value">
                {ad.org ? (
                  <>
                    <Link to={`/agencies/${ad.org.slug}`}>{ad.org.name}</Link>
                    {ad.org.verified && (
                      <span className="badge-verified-sm" title="Verified Creator/Agency">
                        ✓
                      </span>
                    )}
                  </>
                ) : (
                  <span style={{ color: "var(--text-muted)" }}>Agency: not credited</span>
                )}
              </span>
            </div>

            <div className="attribute-row">
              <span className="attr-label">Year</span>
              <span className="attr-value">{ad.year}</span>
            </div>

            <div className="attribute-row">
              <span className="attr-label">Country</span>
              <span className="attr-value">{ad.country}</span>
            </div>

            <div className="attribute-row">
              <span className="attr-label">Medium</span>
              <span className="attr-value">{ad.medium}</span>
            </div>

            <div className="attribute-row">
              <span className="attr-label">Track</span>
              <span className="attr-value">
                {ad.track === "STUDENT" ? (
                  <span>
                    🎓 Student Work {ad.school ? `(${ad.school}${ad.course ? ` — ${ad.course}` : ""})` : ""}
                  </span>
                ) : (
                  ad.track
                )}
              </span>
            </div>

            {ad.tags.length > 0 && (
              <div className="attribute-row">
                <span className="attr-label">Tags</span>
                <div className="tags-wrap">
                  {ad.tags.map((tag) => (
                    <span key={tag.id} className="tag-pill">
                      #{tag.name}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Takedown / Report This Ad Form */}
          <div className="report-ad-wrapper">
            {actionData?.reportSuccess ? (
              <div className="alert-banner alert-success" role="status">
                ✓ Report submitted. Moderators have been notified.
              </div>
            ) : (
              <>
                {!showReportForm ? (
                  <button
                    type="button"
                    onClick={() => setShowReportForm(true)}
                    className="btn-report-toggle"
                  >
                    🚩 Report this ad or request takedown
                  </button>
                ) : (
                  <div className="report-form-box">
                    <h4>Report this Ad</h4>
                    <p className="form-hint">
                      Flag copyright infringement, broken embeds, or inappropriate content.
                    </p>

                    {actionData?.reportError && (
                      <div className="alert-banner alert-error" role="alert">
                        {actionData.reportError}
                      </div>
                    )}

                    <Form method="post" className="form-vertical">
                      <div className="form-group">
                        <textarea
                          name="reason"
                          required
                          minLength={5}
                          maxLength={1000}
                          rows={3}
                          placeholder="Please explain the issue or reason for takedown..."
                          className="report-textarea"
                        />
                      </div>

                      <div className="form-actions-row">
                        <button
                          type="button"
                          onClick={() => setShowReportForm(false)}
                          className="btn btn-secondary btn-sm"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="btn btn-danger btn-sm"
                          disabled={isSubmitting}
                        >
                          {isSubmitting ? "Submitting..." : "Submit Report"}
                        </button>
                      </div>
                    </Form>
                  </div>
                )}
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
