import { useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { Form, Link, useActionData, useLoaderData, useNavigation } from "@remix-run/react";
import { prisma } from "~/db.server";
import { requireAdmin } from "~/session.server";
import { AdEmbed } from "~/components/AdEmbed";
import { AdminNav } from "~/components/AdminNav";
import { logAudit } from "~/utils/audit.server";

export const meta: MetaFunction = () => {
  return [
    { title: "Review Submissions — Admin | Brandit" },
    { name: "description", content: "Review and moderate submitted advertising campaigns." },
  ];
};

export async function loader({ request }: LoaderFunctionArgs) {
  const user = await requireAdmin(request, { adminOnly: false });

  // Lists PENDING ads oldest first
  const pendingAds = await prisma.ad.findMany({
    where: { status: "PENDING" },
    include: {
      brand: true,
      product: true,
      org: true,
      tags: true,
    },
    orderBy: { createdAt: "asc" },
  });

  return json({ user, pendingAds });
}

interface ActionData {
  error?: string;
  success?: string;
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method.toUpperCase() !== "POST") {
    return json<ActionData>({ error: "Method not allowed" }, { status: 405 });
  }

  const user = await requireAdmin(request, { adminOnly: false });
  const formData = await request.formData();
  const intent = formData.get("intent") as string;
  const singleApproveId = (formData.get("singleApproveId") as string)?.trim();
  const singleRejectId = (formData.get("singleRejectId") as string)?.trim();
  const singleFeatureId = (formData.get("singleFeatureId") as string)?.trim();
  const verifyOrgId = (formData.get("verifyOrgId") as string)?.trim();
  const adIds = formData.getAll("adIds").map((id) => (id as string).trim()).filter(Boolean);

  // Single Approve
  if (singleApproveId) {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.ad.update({
        where: { id: singleApproveId },
        data: { status: "APPROVED", rejectionReason: null },
      });
      await logAudit(tx, user.id, "AD_APPROVE", "Ad", singleApproveId, { title: updated.title });
    });
    return redirect("/admin/review");
  }

  // Single Reject
  if (singleRejectId) {
    const reason = (formData.get(`reason_${singleRejectId}`) as string)?.trim() || "Rejected by administrator.";
    await prisma.$transaction(async (tx) => {
      const updated = await tx.ad.update({
        where: { id: singleRejectId },
        data: { status: "REJECTED", rejectionReason: reason },
      });
      await logAudit(tx, user.id, "AD_REJECT", "Ad", singleRejectId, { title: updated.title, reason });
    });
    return redirect("/admin/review");
  }

  // Single Feature
  if (singleFeatureId) {
    const ad = await prisma.ad.findUnique({ where: { id: singleFeatureId }, select: { id: true, title: true, featuredAt: true } });
    if (ad) {
      const newFeatured = ad.featuredAt ? null : new Date();
      await prisma.$transaction(async (tx) => {
        await tx.ad.update({ where: { id: ad.id }, data: { featuredAt: newFeatured } });
        await logAudit(tx, user.id, newFeatured ? "AD_FEATURE" : "AD_UNFEATURE", "Ad", ad.id, { title: ad.title });
      });
    }
    return redirect("/admin/review");
  }

  // Toggle Verify Org
  if (verifyOrgId) {
    const org = await prisma.organization.findUnique({ where: { id: verifyOrgId }, select: { id: true, name: true, verified: true } });
    if (org) {
      await prisma.$transaction(async (tx) => {
        await tx.organization.update({ where: { id: org.id }, data: { verified: !org.verified } });
        await logAudit(tx, user.id, "ORG_VERIFY_TOGGLE", "Organization", org.id, { name: org.name, verified: !org.verified });
      });
    }
    return redirect("/admin/review");
  }

  // Bulk actions handling
  if (intent?.startsWith("bulk_")) {
    if (adIds.length === 0) {
      return json<ActionData>({ error: "Please select at least one campaign for bulk action." }, { status: 400 });
    }

    const cappedIds = adIds.slice(0, 50);

    if (intent === "bulk_approve") {
      await prisma.$transaction(async (tx) => {
        await tx.ad.updateMany({
          where: { id: { in: cappedIds } },
          data: { status: "APPROVED", rejectionReason: null },
        });

        await logAudit(tx, user.id, "AD_BULK_APPROVE", "Ad", null, {
          count: cappedIds.length,
          adIds: cappedIds,
        });
      });

      return redirect("/admin/review");
    }

    if (intent === "bulk_reject") {
      const sharedReason = (formData.get("bulkRejectionReason") as string)?.trim() || "Rejected by administrator.";

      await prisma.$transaction(async (tx) => {
        await tx.ad.updateMany({
          where: { id: { in: cappedIds } },
          data: { status: "REJECTED", rejectionReason: sharedReason },
        });

        await logAudit(tx, user.id, "AD_BULK_REJECT", "Ad", null, {
          count: cappedIds.length,
          adIds: cappedIds,
          reason: sharedReason,
        });
      });

      return redirect("/admin/review");
    }

    if (intent === "bulk_feature") {
      await prisma.$transaction(async (tx) => {
        await tx.ad.updateMany({
          where: { id: { in: cappedIds } },
          data: { featuredAt: new Date() },
        });

        await logAudit(tx, user.id, "AD_BULK_FEATURE", "Ad", null, {
          count: cappedIds.length,
          adIds: cappedIds,
        });
      });

      return redirect("/admin/review");
    }

    if (intent === "bulk_unfeature") {
      await prisma.$transaction(async (tx) => {
        await tx.ad.updateMany({
          where: { id: { in: cappedIds } },
          data: { featuredAt: null },
        });

        await logAudit(tx, user.id, "AD_BULK_UNFEATURE", "Ad", null, {
          count: cappedIds.length,
          adIds: cappedIds,
        });
      });

      return redirect("/admin/review");
    }
  }

  return json<ActionData>({ error: "Unknown intent" }, { status: 400 });
}

export default function AdminReviewRoute() {
  const { user, pendingAds } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const toggleSelectAll = () => {
    if (selectedIds.length === pendingAds.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(pendingAds.map((a) => a.id));
    }
  };

  const toggleSelectId = (id: string) => {
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter((item) => item !== id));
    } else {
      setSelectedIds([...selectedIds, id]);
    }
  };

  return (
    <div className="admin-container">
      <AdminNav currentRole={user.role} />

      <div className="admin-overview-header">
        <h1>Review Queue ({pendingAds.length})</h1>
        <p style={{ color: "var(--text-muted)" }}>
          Showing oldest submissions first. Review the media, brand attribution, and student info before approving.
        </p>
      </div>

      {actionData?.error && (
        <div className="alert-banner alert-error" role="alert" style={{ marginBottom: "1.5rem" }}>
          {actionData.error}
        </div>
      )}

      {pendingAds.length === 0 ? (
        <div className="empty-state">
          <h3>Queue is clear!</h3>
          <p>No campaign submissions are currently awaiting moderation.</p>
        </div>
      ) : (
        <Form method="post">
          {/* Bulk Action Bar — Only visible when campaigns are selected */}
          {selectedIds.length > 0 && (
            <div className="bulk-action-bar active-selection-bar">
              <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer", fontWeight: 600 }}>
                  <input
                    type="checkbox"
                    checked={selectedIds.length === pendingAds.length && pendingAds.length > 0}
                    onChange={toggleSelectAll}
                  />
                  Selected ({selectedIds.length}/{pendingAds.length})
                </label>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  style={{ background: "none", border: "none", color: "#aaaaaa", fontSize: "0.8125rem", textDecoration: "underline", cursor: "pointer", padding: 0 }}
                >
                  Clear selection
                </button>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                <input
                  type="text"
                  name="bulkRejectionReason"
                  placeholder="Bulk rejection reason (optional)"
                  style={{ fontSize: "0.8125rem", padding: "0.375rem 0.625rem", width: "220px" }}
                />

                <button
                  type="submit"
                  name="intent"
                  value="bulk_approve"
                  disabled={isSubmitting}
                  className="btn btn-success btn-sm"
                >
                  ✓ Approve ({selectedIds.length})
                </button>

                <button
                  type="submit"
                  name="intent"
                  value="bulk_reject"
                  disabled={isSubmitting}
                  className="btn btn-danger btn-sm"
                >
                  ✕ Reject ({selectedIds.length})
                </button>

                <button
                  type="submit"
                  name="intent"
                  value="bulk_feature"
                  disabled={isSubmitting}
                  className="btn btn-warning btn-sm"
                >
                  ★ Feature ({selectedIds.length})
                </button>

                <button
                  type="submit"
                  name="intent"
                  value="bulk_unfeature"
                  disabled={isSubmitting}
                  className="btn btn-secondary btn-sm"
                >
                  ☆ Unfeature
                </button>
              </div>
            </div>
          )}

          {/* Pending Submissions Cards Grid */}
          <div className="admin-queue-grid">
            {pendingAds.map((ad) => {
              const isChecked = selectedIds.includes(ad.id);

              return (
                <div key={ad.id} className="admin-review-card" style={{ position: "relative" }}>
                  {/* Card Selection Checkbox — Appears on card hover or when checked */}
                  <div
                    className={`admin-card-select-wrap ${isChecked ? "is-checked" : ""}`}
                    style={{
                      position: "absolute",
                      top: "0.75rem",
                      left: "0.75rem",
                      zIndex: 10,
                      background: "rgba(0,0,0,0.85)",
                      borderRadius: "var(--radius-xs)",
                      padding: "0.25rem 0.5rem",
                    }}
                  >
                    <label style={{ display: "flex", alignItems: "center", gap: "0.375rem", cursor: "pointer", fontSize: "0.75rem" }}>
                      <input
                        type="checkbox"
                        name="adIds"
                        value={ad.id}
                        checked={isChecked}
                        onChange={() => toggleSelectId(ad.id)}
                        className="row-select-checkbox"
                      />
                      Select
                    </label>
                  </div>

                  <div className="admin-card-embed">
                    <AdEmbed
                      platform={ad.platform}
                      externalId={ad.externalId}
                      url={ad.url}
                      title={ad.title}
                      imageUrl={ad.imageUrl}
                    />
                  </div>

                  <div className="admin-card-content">
                    <div className="admin-card-header">
                      <h3 className="admin-ad-title">{ad.title}</h3>
                      <div className="admin-meta-row">
                        <span className="meta-pill">{ad.brand.name}</span>
                        {ad.product && (
                          <span className="meta-pill product-pill">
                            {ad.product.name}
                          </span>
                        )}
                        <span className="meta-pill">{ad.year}</span>
                        <span className="meta-pill">{ad.country}</span>
                        <span className="meta-pill">{ad.medium}</span>
                        <span className="meta-pill">{ad.track}</span>
                      </div>
                    </div>

                    {/* Student note requirement */}
                    {ad.track === "STUDENT" && (
                      <div
                        className="alert-banner alert-warning"
                        style={{ fontSize: "0.8125rem", padding: "0.5rem 0.75rem", margin: "0.5rem 0" }}
                      >
                        ⚠️ Student submissions: verify the school exists before approving.
                        <div style={{ fontWeight: 600, marginTop: "0.25rem" }}>
                          School: {ad.school || "Not specified"} {ad.course ? `— ${ad.course}` : ""}
                        </div>
                      </div>
                    )}

                    {ad.description && (
                      <p className="admin-ad-desc">{ad.description}</p>
                    )}

                    {ad.tags.length > 0 && (
                      <div className="admin-tags-wrap">
                        {ad.tags.map((t) => (
                          <span key={t.id} className="tag-pill">
                            #{t.name}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="admin-org-info">
                      <span>
                        Agency:{" "}
                        {ad.org ? (
                          <strong>
                            <Link to={`/agencies/${ad.org.slug}`}>{ad.org.name}</Link>
                          </strong>
                        ) : (
                          <span style={{ color: "var(--text-muted)" }}>Not credited</span>
                        )}
                      </span>

                      {ad.org && (
                        ad.org.verified ? (
                          <span className="badge-verified" title="Verified Creator/Agency">
                            ✓ Verified
                          </span>
                        ) : (
                          <button
                            type="submit"
                            name="verifyOrgId"
                            value={ad.org.id}
                            className="btn-link-action"
                            style={{ background: "none", border: "none", cursor: "pointer", color: "var(--accent)" }}
                          >
                            + Verify Org
                          </button>
                        )
                      )}

                      <span className="admin-submission-time">
                        Submitted: {new Date(ad.createdAt).toLocaleDateString()}
                      </span>
                    </div>

                    <div className="admin-card-actions" style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
                      <button
                        type="submit"
                        name="singleApproveId"
                        value={ad.id}
                        className="btn btn-success btn-sm"
                        disabled={isSubmitting}
                      >
                        ✓ Approve
                      </button>

                      <div style={{ display: "inline-flex", gap: "0.25rem", alignItems: "center" }}>
                        <input
                          type="text"
                          name={`reason_${ad.id}`}
                          placeholder="Rejection reason..."
                          className="input-reason-sm"
                          style={{ width: "160px", fontSize: "0.75rem", padding: "0.25rem 0.5rem" }}
                        />
                        <button
                          type="submit"
                          name="singleRejectId"
                          value={ad.id}
                          className="btn btn-danger btn-sm"
                          disabled={isSubmitting}
                        >
                          ✕ Reject
                        </button>
                      </div>

                      <button
                        type="submit"
                        name="singleFeatureId"
                        value={ad.id}
                        className={`btn btn-sm ${ad.featuredAt ? "btn-warning" : "btn-secondary"}`}
                        disabled={isSubmitting}
                      >
                        {ad.featuredAt ? "★ Featured" : "☆ Feature"}
                      </button>

                      <Link
                        to={`/dashboard/ads/${ad.id}/edit`}
                        className="btn btn-secondary btn-sm"
                      >
                        ✎ Edit Details
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </Form>
      )}
    </div>
  );
}
