import { useState, useEffect } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { Form, Link, useActionData, useLoaderData, useNavigation } from "@remix-run/react";
import { AdStatus, Medium, Track } from "@prisma/client";
import { prisma } from "~/db.server";
import { requireAdmin } from "~/session.server";
import { AdEmbed } from "~/components/AdEmbed";
import { AdminNav } from "~/components/AdminNav";
import {
  validateAdFormData,
  findOrCreateBrandAndProduct,
  upsertAdTags,
} from "~/utils/ad-validation.server";
import { slugify } from "~/utils/slugify.server";
import { logAudit } from "~/utils/audit.server";

export const meta: MetaFunction = () => {
  return [
    { title: "Add New Campaign — Admin — Brandit" },
    { name: "description", content: "Directly add and publish an ad campaign." },
  ];
};

export async function loader({ request }: LoaderFunctionArgs) {
  const user = await requireAdmin(request, { adminOnly: false });

  const organizations = await prisma.organization.findMany({
    select: { id: true, name: true, slug: true, type: true },
    orderBy: { name: "asc" },
  });

  return json({ user, organizations });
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
    orgOption?: string;
    existingOrgId?: string;
    newAgencyName?: string;
    status?: string;
  };
  formError?: string;
  existingApprovedAd?: {
    id: string;
    title: string;
  };
  fields?: Record<string, string>;
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method.toUpperCase() !== "POST") {
    return json<ActionData>({ formError: "Method not allowed" }, { status: 405 });
  }

  const user = await requireAdmin(request, { adminOnly: false });
  const formData = await request.formData();

  const orgOption = (formData.get("orgOption") as string) || "none";
  const existingOrgId = (formData.get("existingOrgId") as string)?.trim() || "";
  const existingOrgName = (formData.get("existingOrgName") as string)?.trim() || "";
  const newAgencyName = (formData.get("newAgencyName") as string)?.trim() || "";
  const statusStr = (formData.get("status") as string)?.trim() || "APPROVED";
  const isFeatured = formData.get("isFeatured") === "on";

  // Reusable ad validation
  const validation = await validateAdFormData(formData);

  const fieldErrors: ActionData["fieldErrors"] = { ...validation.fieldErrors };

  // Validate Organization selection
  let resolvedOrgId: string | null = null;

  if (orgOption === "existing") {
    let org = null;
    if (existingOrgId) {
      org = await prisma.organization.findUnique({ where: { id: existingOrgId } });
    }
    if (!org && existingOrgName) {
      org = await prisma.organization.findFirst({
        where: {
          OR: [
            { name: { equals: existingOrgName, mode: "insensitive" } },
            { slug: slugify(existingOrgName) },
          ],
        },
      });
    }

    if (!org) {
      fieldErrors.existingOrgId = "Please select a valid existing organization.";
    } else {
      resolvedOrgId = org.id;
    }
  } else if (orgOption === "new") {
    if (!newAgencyName || newAgencyName.length < 2 || newAgencyName.length > 100) {
      fieldErrors.newAgencyName = "New agency name must be between 2 and 100 characters.";
    }
  } else {
    // "none" -> not credited
    resolvedOrgId = null;
  }

  const validStatuses = Object.values(AdStatus) as string[];
  const resolvedStatus = validStatuses.includes(statusStr) ? (statusStr as AdStatus) : AdStatus.APPROVED;

  if (Object.keys(fieldErrors).length > 0 || !validation.isValid || !validation.parsedData) {
    return json<ActionData>(
      {
        fieldErrors,
        existingApprovedAd: validation.existingApprovedAd,
        fields: {
          ...validation.fields,
          orgOption,
          existingOrgId,
          existingOrgName,
          newAgencyName,
          status: statusStr,
          isFeatured: isFeatured ? "on" : "",
        },
      },
      { status: 400 }
    );
  }

  const { parsedData } = validation;

  try {
    const newAd = await prisma.$transaction(async (tx) => {
      // 1. If creating a new agency
      if (orgOption === "new" && newAgencyName) {
        const baseSlug = slugify(newAgencyName) || "agency";
        let uniqueSlug = baseSlug;
        let count = 2;
        while (await tx.organization.findUnique({ where: { slug: uniqueSlug } })) {
          uniqueSlug = `${baseSlug}-${count}`;
          count++;
        }

        const newOrg = await tx.organization.create({
          data: {
            name: newAgencyName,
            slug: uniqueSlug,
            type: "AGENCY",
            country: parsedData.country || null,
          },
        });
        resolvedOrgId = newOrg.id;

        await logAudit(tx, user.id, "ORG_CREATE", "Organization", newOrg.id, {
          name: newOrg.name,
          slug: newOrg.slug,
          createdVia: "admin_add_ad",
        });
      }

      // 2. Find or create brand and product
      const { brandRecord, productRecord } = await findOrCreateBrandAndProduct(
        tx,
        parsedData.brandName,
        parsedData.productName
      );

      // 3. Upsert tags
      const tagConnects = await upsertAdTags(tx, parsedData.rawTags);

      // 4. Create the ad
      const createdAd = await tx.ad.create({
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
          status: resolvedStatus,
          featuredAt: isFeatured ? new Date() : null,
          brandId: brandRecord.id,
          productId: productRecord ? productRecord.id : null,
          orgId: resolvedOrgId,
          tags: {
            connect: tagConnects.map((t) => ({ id: t.id })),
          },
        },
      });

      // 5. Audit log
      await logAudit(tx, user.id, "AD_CREATE", "Ad", createdAd.id, {
        title: createdAd.title,
        status: createdAd.status,
        orgId: createdAd.orgId,
        featured: isFeatured,
      });

      return createdAd;
    });

    return redirect(`/admin/ads?created=${newAd.id}`);
  } catch (error) {
    console.error("Admin add ad failed:", error);
    return json<ActionData>(
      {
        formError: "Failed to create ad campaign. Please check inputs and try again.",
        fields: validation.fields,
      },
      { status: 500 }
    );
  }
}

export default function AdminNewAdRoute() {
  const { user, organizations } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  const [urlInput, setUrlInput] = useState(actionData?.fields?.url || "");
  const [brandInput, setBrandInput] = useState(actionData?.fields?.brand || "");
  const [trackInput, setTrackInput] = useState(actionData?.fields?.track || "PROFESSIONAL");
  const [orgOption, setOrgOption] = useState(actionData?.fields?.orgOption || "none");
  const [brandSuggestions, setBrandSuggestions] = useState<Array<{ id: string; name: string }>>([]);
  const [previewData, setPreviewData] = useState<{
    valid: boolean;
    platform: string;
    externalId: string | null;
  } | null>(null);

  // Brand autocomplete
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
    <div className="admin-page-container">
      <AdminNav currentRole={user.role} />

      <div className="form-container" style={{ maxWidth: "860px", margin: "2rem auto" }}>
        <div className="form-card">
          <div className="form-card-header">
            <nav className="breadcrumbs" aria-label="Breadcrumb">
              <Link to="/admin">Admin</Link>
              <span className="breadcrumbs-sep">/</span>
              <Link to="/admin/ads">Campaigns</Link>
              <span className="breadcrumbs-sep">/</span>
              <span>New Campaign</span>
            </nav>
            <h1>Add Campaign (Admin)</h1>
            <p>Directly publish or stage a campaign into the archive.</p>
          </div>

          {actionData?.formError && (
            <div className="alert-banner alert-error" role="alert">
              {actionData.formError}
            </div>
          )}

          {actionData?.existingApprovedAd && (
            <div className="alert-banner alert-warning" role="alert">
              This URL is already published on Brandit:{" "}
              <Link to={`/ads/${actionData.existingApprovedAd.id}`} className="alert-link">
                "{actionData.existingApprovedAd.title}"
              </Link>
            </div>
          )}

          <Form method="post" noValidate>
            {/* Media URL */}
            <div className="form-group">
              <label htmlFor="url">
                Media URL <span className="req-star">*</span>
              </label>
              <input
                id="url"
                name="url"
                type="url"
                required
                placeholder="e.g. https://www.youtube.com/watch?v=... or Vimeo / TikTok"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                className={actionData?.fieldErrors?.url ? "input-error" : ""}
              />
              <span className="form-hint">
                Supports YouTube, Vimeo, TikTok, Instagram, and Facebook.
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
                  placeholder="e.g. Air Jordan, iPhone, Mac"
                  defaultValue={actionData?.fields?.product || ""}
                  className={actionData?.fieldErrors?.product ? "input-error" : ""}
                />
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
              </div>
            </div>

            {/* Student Fields */}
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
                    placeholder="e.g. Miami Ad School, NFTS"
                    defaultValue={actionData?.fields?.school || ""}
                    className={actionData?.fieldErrors?.school ? "input-error" : ""}
                  />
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
                    placeholder="e.g. Art Direction, Copywriting"
                    defaultValue={actionData?.fields?.course || ""}
                    className={actionData?.fieldErrors?.course ? "input-error" : ""}
                  />
                </div>
              </div>
            )}

            {/* Organization Crediting */}
            <div className="form-group" style={{ padding: "1.25rem", background: "var(--bg-surface)", border: "1px solid var(--border-subtle)", borderRadius: "var(--radius-sm)" }}>
              <label style={{ fontWeight: 600, display: "block", marginBottom: "0.5rem" }}>
                Agency / Organization Credit
              </label>

              <div style={{ display: "flex", gap: "1.5rem", marginBottom: "1rem", flexWrap: "wrap" }}>
                <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer" }}>
                  <input
                    type="radio"
                    name="orgOption"
                    value="none"
                    checked={orgOption === "none"}
                    onChange={() => setOrgOption("none")}
                  />
                  No agency / not credited
                </label>

                <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer" }}>
                  <input
                    type="radio"
                    name="orgOption"
                    value="existing"
                    checked={orgOption === "existing"}
                    onChange={() => setOrgOption("existing")}
                  />
                  Existing Organization
                </label>

                <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer" }}>
                  <input
                    type="radio"
                    name="orgOption"
                    value="new"
                    checked={orgOption === "new"}
                    onChange={() => setOrgOption("new")}
                  />
                  Create New Agency
                </label>
              </div>

              {orgOption === "existing" && (
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="existingOrgName">Select Organization</label>
                  <input
                    id="existingOrgName"
                    name="existingOrgName"
                    type="text"
                    list="orgs-datalist"
                    placeholder="Type to search organizations..."
                    defaultValue={actionData?.fields?.existingOrgName || ""}
                    className={actionData?.fieldErrors?.existingOrgId ? "input-error" : ""}
                    autoComplete="off"
                  />
                  <datalist id="orgs-datalist">
                    {organizations.map((org) => (
                      <option key={org.id} value={org.name}>
                        {org.name} ({org.type})
                      </option>
                    ))}
                  </datalist>
                  {actionData?.fieldErrors?.existingOrgId && (
                    <span className="form-error-msg">{actionData.fieldErrors.existingOrgId}</span>
                  )}
                </div>
              )}

              {orgOption === "new" && (
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="newAgencyName">New Agency Name <span className="req-star">*</span></label>
                  <input
                    id="newAgencyName"
                    name="newAgencyName"
                    type="text"
                    placeholder="e.g. Wieden+Kennedy, Droga5, Uncommon"
                    defaultValue={actionData?.fields?.newAgencyName || ""}
                    className={actionData?.fieldErrors?.newAgencyName ? "input-error" : ""}
                  />
                  <span className="form-hint">
                    Creates an unattached AGENCY organization with an auto-generated unique slug.
                  </span>
                  {actionData?.fieldErrors?.newAgencyName && (
                    <span className="form-error-msg">{actionData.fieldErrors.newAgencyName}</span>
                  )}
                </div>
              )}
            </div>

            {/* Publishing Status & Feature Toggle */}
            <div className="form-row" style={{ alignItems: "flex-end" }}>
              <div className="form-group">
                <label htmlFor="status">
                  Initial Status <span className="req-star">*</span>
                </label>
                <select
                  id="status"
                  name="status"
                  required
                  defaultValue={actionData?.fields?.status || "APPROVED"}
                >
                  <option value="APPROVED">APPROVED (Published Immediately)</option>
                  <option value="PENDING">PENDING (Review Queue)</option>
                  <option value="REJECTED">REJECTED (Archived)</option>
                </select>
              </div>

              <div className="form-group" style={{ display: "flex", alignItems: "center", minHeight: "44px" }}>
                <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer", fontWeight: 600 }}>
                  <input
                    type="checkbox"
                    name="isFeatured"
                    defaultChecked={actionData?.fields?.isFeatured === "on"}
                  />
                  ★ Feature this campaign on Homepage
                </label>
              </div>
            </div>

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
                Auto-fetched for Vimeo and TikTok if omitted.
              </span>
            </div>

            {/* Description */}
            <div className="form-group">
              <label htmlFor="description">Campaign Description</label>
              <textarea
                id="description"
                name="description"
                rows={4}
                maxLength={2000}
                placeholder="Creative background, awards, credits..."
                defaultValue={actionData?.fields?.description || ""}
                className={actionData?.fieldErrors?.description ? "input-error" : ""}
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-block"
              disabled={isSubmitting}
            >
              {isSubmitting ? "Creating Campaign..." : "Create Campaign"}
            </button>
          </Form>
        </div>
      </div>
    </div>
  );
}

