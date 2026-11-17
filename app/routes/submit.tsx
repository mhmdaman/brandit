import { useState, useEffect } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { Form, Link, useActionData, useNavigation } from "@remix-run/react";
import { prisma } from "~/db.server";
import { requireUser } from "~/session.server";
import { checkSubmitRateLimit } from "~/utils/rateLimit.server";
import { AdEmbed } from "~/components/AdEmbed";
import {
  validateAdFormData,
  findOrCreateBrandAndProduct,
  upsertAdTags,
} from "~/utils/ad-validation.server";

export const meta: MetaFunction = () => {
  return [
    { title: "Submit Campaign — Brandit" },
    { name: "description", content: "Submit an ad campaign for review and inclusion in the Brandit archive." },
  ];
};

export async function loader({ request }: LoaderFunctionArgs) {
  const user = await requireUser(request);
  if (!user.orgId) {
    if (user.role === "ADMIN" || user.role === "EDITOR") {
      return redirect("/admin/ads/new");
    }
    return redirect("/onboarding");
  }
  return json({ user });
}

interface ActionData {
  fieldErrors?: {
    url?: string;
    title?: string;
    description?: string;
    brand?: string;
    product?: string;
    year?: string;
    country?: string;
    medium?: string;
    track?: string;
    school?: string;
    course?: string;
    tags?: string;
    imageUrl?: string;
  };
  formError?: string;
  existingApprovedAd?: {
    id: string;
    title: string;
  };
  fields?: {
    url?: string;
    title?: string;
    description?: string;
    brand?: string;
    product?: string;
    year?: string;
    country?: string;
    medium?: string;
    track?: string;
    school?: string;
    course?: string;
    tags?: string;
    imageUrl?: string;
  };
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method.toUpperCase() !== "POST") {
    return json<ActionData>({ formError: "Method not allowed" }, { status: 405 });
  }

  const user = await requireUser(request);
  if (!user.orgId) {
    if (user.role === "ADMIN" || user.role === "EDITOR") {
      return redirect("/admin/ads/new");
    }
    return redirect("/onboarding");
  }

  // Rate limit: max 10 submissions per hour per user
  if (await checkSubmitRateLimit(user.id)) {
    return json<ActionData>(
      {
        formError: "You have reached the submission limit of 10 ads per hour. Please try again later.",
      },
      { status: 429 }
    );
  }

  const formData = await request.formData();
  const validation = await validateAdFormData(formData);

  if (!validation.isValid || !validation.parsedData) {
    return json<ActionData>(
      {
        fieldErrors: validation.fieldErrors,
        existingApprovedAd: validation.existingApprovedAd,
        fields: validation.fields,
      },
      { status: 400 }
    );
  }

  const { parsedData } = validation;

  try {
    const result = await prisma.$transaction(async (tx) => {
      // 1. Find or create brand and product
      const { brandRecord, productRecord } = await findOrCreateBrandAndProduct(
        tx,
        parsedData.brandName,
        parsedData.productName
      );

      // 2. Upsert tags
      const tagConnects = await upsertAdTags(tx, parsedData.rawTags);

      // 3. Create the ad with orgId strictly from user.orgId
      return tx.ad.create({
        data: {
          title: parsedData.title,
          description: parsedData.description,
          url: parsedData.normalisedUrl,
          platform: parsedData.platform,
          externalId: parsedData.externalId,
          imageUrl: parsedData.imageUrl,
          medium: parsedData.medium,
          track: parsedData.track,
          school: parsedData.school,
          course: parsedData.course,
          year: parsedData.year,
          country: parsedData.country,
          status: "PENDING",
          brandId: brandRecord.id,
          productId: productRecord ? productRecord.id : null,
          orgId: user.orgId,
          tags: {
            connect: tagConnects.map((t) => ({ id: t.id })),
          },
        },
      });
    });

    return redirect("/dashboard?submitted=true");
  } catch (error) {
    console.error("Ad submission failed:", error);
    return json<ActionData>(
      {
        formError: "Failed to submit ad. Please verify your fields and try again.",
        fields: validation.fields,
      },
      { status: 500 }
    );
  }
}

export default function SubmitRoute() {
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  const [urlInput, setUrlInput] = useState(actionData?.fields?.url || "");
  const [brandInput, setBrandInput] = useState(actionData?.fields?.brand || "");
  const [trackInput, setTrackInput] = useState(actionData?.fields?.track || "PROFESSIONAL");
  const [brandSuggestions, setBrandSuggestions] = useState<Array<{ id: string; name: string }>>([]);
  const [previewData, setPreviewData] = useState<{
    valid: boolean;
    platform: string;
    externalId: string | null;
  } | null>(null);

  // Progressive enhancement: brand autocomplete
  useEffect(() => {
    if (!brandInput || brandInput.length < 2) {
      setBrandSuggestions([]);
      return;
    }

    const timer = setTimeout(() => {
      fetch(`/api/brands?q=${encodeURIComponent(brandInput)}`)
        .then((res) => (res.ok ? res.json() : { brands: [] }))
        .then((data) => {
          if (Array.isArray(data.brands)) {
            setBrandSuggestions(data.brands);
          }
        })
        .catch(() => setBrandSuggestions([]));
    }, 200);

    return () => clearTimeout(timer);
  }, [brandInput]);

  // Live URL preview
  useEffect(() => {
    if (!urlInput || !urlInput.startsWith("http")) {
      setPreviewData(null);
      return;
    }

    const timer = setTimeout(() => {
      fetch(`/api/parse-url?url=${encodeURIComponent(urlInput)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && data.valid) {
            setPreviewData({
              valid: true,
              platform: data.platform,
              externalId: data.externalId,
            });
          } else {
            setPreviewData(null);
          }
        })
        .catch(() => setPreviewData(null));
    }, 300);

    return () => clearTimeout(timer);
  }, [urlInput]);

  return (
    <div className="form-container">
      <div className="form-card">
        <div className="form-card-header">
          <h1>Submit an Ad Campaign</h1>
          <p>
            Share award-winning campaigns, student work, or iconic advertisements with the Brandit community.
          </p>
        </div>

        {actionData?.formError && (
          <div className="alert-banner alert-error" role="alert">
            {actionData.formError}
          </div>
        )}

        {actionData?.existingApprovedAd && (
          <div className="alert-banner alert-info" role="status">
            <span>This campaign is already approved in Brandit: </span>
            <Link
              to={`/ads/${actionData.existingApprovedAd.id}`}
              style={{ fontWeight: 600, textDecoration: "underline" }}
            >
              View &quot;{actionData.existingApprovedAd.title}&quot; ↗
            </Link>
          </div>
        )}

        <Form method="post" className="form-vertical" noValidate>
          {/* Media URL with live embed preview */}
          <div className="form-group">
            <label htmlFor="url">
              Media / Campaign URL <span className="req-star">*</span>
            </label>
            <input
              id="url"
              name="url"
              type="url"
              required
              placeholder="e.g. https://www.youtube.com/watch?v=..."
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              className={actionData?.fieldErrors?.url ? "input-error" : ""}
            />
            <span className="form-hint">
              Supports YouTube (watch, shorts, youtu.be), or web campaigns.
            </span>
            {actionData?.fieldErrors?.url && (
              <span className="form-error-msg">{actionData.fieldErrors.url}</span>
            )}
          </div>

          {/* Live Preview Embed */}
          {previewData?.valid && (
            <div className="submit-preview-box">
              <span className="preview-label">Live Preview ({previewData.platform})</span>
              <AdEmbed
                platform={previewData.platform}
                externalId={previewData.externalId}
                url={urlInput}
                title="Live Preview"
              />
            </div>
          )}

          {/* Title */}
          <div className="form-group">
            <label htmlFor="title">
              Campaign Title <span className="req-star">*</span>
            </label>
            <input
              id="title"
              name="title"
              type="text"
              required
              placeholder="e.g. Dream Crazy, 1984, The Epic Split"
              defaultValue={actionData?.fields?.title || ""}
              className={actionData?.fieldErrors?.title ? "input-error" : ""}
            />
            {actionData?.fieldErrors?.title && (
              <span className="form-error-msg">{actionData.fieldErrors.title}</span>
            )}
          </div>

          {/* Brand & Product */}
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="brand">
                Brand Name <span className="req-star">*</span>
              </label>
              <input
                id="brand"
                name="brand"
                type="text"
                required
                list="brand-datalist"
                placeholder="e.g. Nike, Apple, Volvo"
                value={brandInput}
                onChange={(e) => setBrandInput(e.target.value)}
                className={actionData?.fieldErrors?.brand ? "input-error" : ""}
                autoComplete="off"
              />
              <datalist id="brand-datalist">
                {brandSuggestions.map((b) => (
                  <option key={b.id} value={b.name} />
                ))}
              </datalist>
              <span className="form-hint">
                Type to search or enter a new brand name.
              </span>
              {actionData?.fieldErrors?.brand && (
                <span className="form-error-msg">{actionData.fieldErrors.brand}</span>
              )}
            </div>

            <div className="form-group">
              <label htmlFor="product">Product / Sub-brand (optional)</label>
              <input
                id="product"
                name="product"
                type="text"
                placeholder="e.g. Air Jordan, iPhone, Search"
                defaultValue={actionData?.fields?.product || ""}
                className={actionData?.fieldErrors?.product ? "input-error" : ""}
              />
              {actionData?.fieldErrors?.product && (
                <span className="form-error-msg">{actionData.fieldErrors.product}</span>
              )}
            </div>
          </div>

          {/* Year & Country */}
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="year">
                Year <span className="req-star">*</span>
              </label>
              <input
                id="year"
                name="year"
                type="number"
                min="1950"
                max={new Date().getFullYear() + 1}
                required
                placeholder="e.g. 2024"
                defaultValue={actionData?.fields?.year || new Date().getFullYear().toString()}
                className={actionData?.fieldErrors?.year ? "input-error" : ""}
              />
              {actionData?.fieldErrors?.year && (
                <span className="form-error-msg">{actionData.fieldErrors.year}</span>
              )}
            </div>

            <div className="form-group">
              <label htmlFor="country">
                Country <span className="req-star">*</span>
              </label>
              <input
                id="country"
                name="country"
                type="text"
                required
                placeholder="e.g. United States, United Kingdom"
                defaultValue={actionData?.fields?.country || ""}
                className={actionData?.fieldErrors?.country ? "input-error" : ""}
              />
              {actionData?.fieldErrors?.country && (
                <span className="form-error-msg">{actionData.fieldErrors.country}</span>
              )}
            </div>
          </div>

          {/* Medium & Track */}
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="medium">
                Medium <span className="req-star">*</span>
              </label>
              <select
                id="medium"
                name="medium"
                required
                defaultValue={actionData?.fields?.medium || "VIDEO"}
                className={actionData?.fieldErrors?.medium ? "input-error" : ""}
              >
                <option value="VIDEO">Video / TVC</option>
                <option value="PRINT">Print</option>
                <option value="OUTDOOR">Outdoor / OOH</option>
                <option value="DIGITAL">Digital / Interactive</option>
                <option value="SOCIAL">Social Media</option>
                <option value="AUDIO">Audio / Radio</option>
              </select>
              {actionData?.fieldErrors?.medium && (
                <span className="form-error-msg">{actionData.fieldErrors.medium}</span>
              )}
            </div>

            <div className="form-group">
              <label htmlFor="track">
                Track <span className="req-star">*</span>
              </label>
              <select
                id="track"
                name="track"
                required
                value={trackInput}
                onChange={(e) => setTrackInput(e.target.value)}
                className={actionData?.fieldErrors?.track ? "input-error" : ""}
              >
                <option value="PROFESSIONAL">Professional Work</option>
                <option value="STUDENT">Student / Spec Work</option>
              </select>
              {actionData?.fieldErrors?.track && (
                <span className="form-error-msg">{actionData.fieldErrors.track}</span>
              )}
            </div>
          </div>

          {/* Student Fields (Progressive Disclosure) */}
          {trackInput === "STUDENT" && (
            <div className="form-row">
              <div className="form-group">
                <label htmlFor="school">
                  School / University <span className="req-star">*</span>
                </label>
                <input
                  id="school"
                  name="school"
                  type="text"
                  required
                  placeholder="e.g. Miami Ad School, NFTS, Hyper Island"
                  defaultValue={actionData?.fields?.school || ""}
                  className={actionData?.fieldErrors?.school ? "input-error" : ""}
                />
                <span className="form-hint">2 to 120 characters</span>
                {actionData?.fieldErrors?.school && (
                  <span className="form-error-msg">{actionData.fieldErrors.school}</span>
                )}
              </div>

              <div className="form-group">
                <label htmlFor="course">Course / Degree (optional)</label>
                <input
                  id="course"
                  name="course"
                  type="text"
                  placeholder="e.g. Art Direction, Copywriting, Film"
                  defaultValue={actionData?.fields?.course || ""}
                  className={actionData?.fieldErrors?.course ? "input-error" : ""}
                />
                <span className="form-hint">Max 120 characters</span>
                {actionData?.fieldErrors?.course && (
                  <span className="form-error-msg">{actionData.fieldErrors.course}</span>
                )}
              </div>
            </div>
          )}

          {/* Tags */}
          <div className="form-group">
            <label htmlFor="tags">Tags (comma-separated, max 8)</label>
            <input
              id="tags"
              name="tags"
              type="text"
              placeholder="e.g. Super Bowl, Humor, Emotional, Animation"
              defaultValue={actionData?.fields?.tags || ""}
              className={actionData?.fieldErrors?.tags ? "input-error" : ""}
            />
            <span className="form-hint">Separate multiple tags with commas.</span>
            {actionData?.fieldErrors?.tags && (
              <span className="form-error-msg">{actionData.fieldErrors.tags}</span>
            )}
          </div>

          {/* Poster Image URL */}
          <div className="form-group">
            <label htmlFor="imageUrl">Poster / Image URL (optional)</label>
            <input
              id="imageUrl"
              name="imageUrl"
              type="url"
              placeholder="https://example.com/poster.jpg"
              defaultValue={actionData?.fields?.imageUrl || ""}
              className={actionData?.fieldErrors?.imageUrl ? "input-error" : ""}
            />
            <span className="form-hint">
              For Instagram and Facebook posts, paste a thumbnail image URL (optional, e.g. from the original page). Used as thumbnail or for print campaigns.
            </span>
            {actionData?.fieldErrors?.imageUrl && (
              <span className="form-error-msg">{actionData.fieldErrors.imageUrl}</span>
            )}
          </div>

          {/* Description */}
          <div className="form-group">
            <label htmlFor="description">Campaign Description</label>
            <textarea
              id="description"
              name="description"
              rows={4}
              maxLength={2000}
              placeholder="Provide background, creative strategy, awards, or context..."
              defaultValue={actionData?.fields?.description || ""}
              className={actionData?.fieldErrors?.description ? "input-error" : ""}
            />
            {actionData?.fieldErrors?.description && (
              <span className="form-error-msg">{actionData.fieldErrors.description}</span>
            )}
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-block"
            disabled={isSubmitting}
          >
            {isSubmitting ? "Submitting Campaign..." : "Submit Campaign for Review"}
          </button>
        </Form>

        <p style={{ marginTop: "1rem", fontSize: "0.825rem", color: "var(--color-text-secondary, #94a3b8)", textAlign: "center" }}>
          By submitting, you confirm you have the right to share this link. The content remains hosted on the original platform.
        </p>
      </div>
    </div>
  );
}

