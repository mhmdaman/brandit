import { useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { Form, Link, useLoaderData, useNavigation, useSearchParams } from "@remix-run/react";
import type { AdStatus } from "@prisma/client";
import { prisma } from "~/db.server";
import { requireAdmin } from "~/session.server";
import { AdminNav } from "~/components/AdminNav";
import { logAudit } from "~/utils/audit.server";

export const meta: MetaFunction = () => {
  return [
    { title: "Manage All Campaigns — Admin | Brandit" },
    { name: "description", content: "Search and manage status of all ad campaigns." },
  ];
};

export async function loader({ request }: LoaderFunctionArgs) {
  const user = await requireAdmin(request, { adminOnly: false });

  const url = new URL(request.url);
  const q = url.searchParams.get("q")?.trim() || "";
  const statusFilter = url.searchParams.get("status")?.trim() || "";

  const whereClause: any = {};

  if (statusFilter && ["PENDING", "APPROVED", "REJECTED"].includes(statusFilter)) {
    whereClause.status = statusFilter as AdStatus;
  }

  if (q) {
    whereConditionsOr(whereClause, q);
  }

  const ads = await prisma.ad.findMany({
    where: whereClause,
    include: {
      brand: true,
      product: true,
      org: true,
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return json({ user, ads, q, statusFilter });
}

function whereConditionsOr(whereClause: any, q: string) {
  whereClause.OR = [
    { title: { contains: q, mode: "insensitive" } },
    { brand: { name: { contains: q, mode: "insensitive" } } },
    { org: { name: { contains: q, mode: "insensitive" } } },
  ];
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
  const singleFeatureId = (formData.get("singleFeatureId") as string)?.trim();
  const singleApproveId = (formData.get("singleApproveId") as string)?.trim();
  const singleRejectId = (formData.get("singleRejectId") as string)?.trim();
  const adId = ((formData.get("adId") as string)?.trim()) || singleFeatureId || singleApproveId || singleRejectId;
  const adIds = formData.getAll("adIds").map((id) => (id as string).trim()).filter(Boolean);

  // Single Feature Quick Action
  if (singleFeatureId) {
    const ad = await prisma.ad.findUnique({
      where: { id: singleFeatureId },
      select: { id: true, title: true, featuredAt: true },
    });

    if (ad) {
      const newFeatured = ad.featuredAt ? null : new Date();

      await prisma.$transaction(async (tx) => {
        await tx.ad.update({
          where: { id: ad.id },
          data: { featuredAt: newFeatured },
        });

        await logAudit(
          tx,
          user.id,
          newFeatured ? "AD_FEATURE" : "AD_UNFEATURE",
          "Ad",
          ad.id,
          { title: ad.title }
        );
      });
    }
    return redirect(request.url);
  }

  // Single Approve Quick Action
  if (singleApproveId) {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.ad.update({
        where: { id: singleApproveId },
        data: { status: "APPROVED", rejectionReason: null },
      });

      await logAudit(tx, user.id, "AD_APPROVE", "Ad", singleApproveId, {
        title: updated.title,
      });
    });
    return redirect(request.url);
  }

  // Single Reject Quick Action
  if (singleRejectId) {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.ad.update({
        where: { id: singleRejectId },
        data: { status: "REJECTED", rejectionReason: "Rejected by administrator." },
      });

      await logAudit(tx, user.id, "AD_REJECT", "Ad", singleRejectId, {
        title: updated.title,
      });
    });
    return redirect(request.url);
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

      return redirect(request.url);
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

      return redirect(request.url);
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

      return redirect(request.url);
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

      return redirect(request.url);
    }
  }

  // Single row actions
  if (!adId) {
    return json<ActionData>({ error: "Ad ID is required" }, { status: 400 });
  }

  if (intent === "set-status") {
    const newStatus = (formData.get("status") as string)?.trim() as AdStatus;
    if (["PENDING", "APPROVED", "REJECTED"].includes(newStatus)) {
      await prisma.$transaction(async (tx) => {
        const updated = await tx.ad.update({
          where: { id: adId },
          data: {
            status: newStatus,
            rejectionReason: newStatus === "REJECTED" ? "Rejected by administrator." : null,
          },
        });

        await logAudit(tx, user.id, "AD_STATUS_UPDATE", "Ad", adId, {
          title: updated.title,
          status: newStatus,
        });
      });
    }
    return redirect(request.url);
  }

  if (intent === "toggle-feature") {
    const ad = await prisma.ad.findUnique({
      where: { id: adId },
      select: { id: true, title: true, featuredAt: true },
    });

    if (ad) {
      const newFeatured = ad.featuredAt ? null : new Date();

      await prisma.$transaction(async (tx) => {
        await tx.ad.update({
          where: { id: adId },
          data: { featuredAt: newFeatured },
        });

        await logAudit(
          tx,
          user.id,
          newFeatured ? "AD_FEATURE" : "AD_UNFEATURE",
          "Ad",
          adId,
          { title: ad.title }
        );
      });
    }
    return redirect(request.url);
  }

  return json<ActionData>({ error: "Invalid intent" }, { status: 400 });
}

export default function AdminAdsRoute() {
  const { user, ads, q, statusFilter } = useLoaderData<typeof loader>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const toggleSelectAll = () => {
    if (selectedIds.length === ads.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(ads.map((a) => a.id));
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
        <div>
          <h1>Campaign Archive ({ads.length})</h1>
          <p style={{ color: "var(--text-muted)" }}>
            Search, filter status, and perform bulk operations on advertising campaigns.
          </p>
        </div>
      </div>

      <section className="admin-queue-section">
        {/* Search & Status Filters */}
        <div className="admin-filters-bar">
          <Form method="get" className="admin-search-form">
            <input
              type="text"
              name="q"
              placeholder="Search by title, brand, or submitting org..."
              defaultValue={q}
              className="admin-search-input"
            />

            <select
              name="status"
              defaultValue={statusFilter}
              className="admin-filter-select"
            >
              <option value="">All Statuses</option>
              <option value="APPROVED">Approved Only</option>
              <option value="PENDING">Pending Only</option>
              <option value="REJECTED">Rejected Only</option>
            </select>

            <button type="submit" className="btn btn-secondary btn-sm">
              Filter
            </button>
            {(q || statusFilter) && (
              <Link to="/admin/ads" className="btn btn-secondary btn-sm">
                Clear
              </Link>
            )}
          </Form>
        </div>

        {ads.length === 0 ? (
          <div className="empty-state">
            <h3>No campaigns found</h3>
            <p>Try searching with different keywords or removing filters.</p>
          </div>
        ) : (
          <Form method="post">
            {/* Bulk Action Bar — Only appears when campaigns are selected */}
            {selectedIds.length > 0 && (
              <div className="bulk-action-bar active-selection-bar">
                <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                  <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer", fontWeight: 600 }}>
                    <input
                      type="checkbox"
                      checked={selectedIds.length === ads.length && ads.length > 0}
                      onChange={toggleSelectAll}
                    />
                    Selected ({selectedIds.length}/{ads.length})
                  </label>
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    style={{ background: "none", border: "none", color: "#aaaaaa", fontSize: "0.8125rem", textDecoration: "underline", cursor: "pointer", padding: 0 }}
                  >
                    Clear selection
                  </button>
                </div>

                <div className="bulk-actions-controls">
                  <input
                    type="text"
                    name="bulkRejectionReason"
                    placeholder="Rejection reason..."
                    style={{ fontSize: "0.8125rem", padding: "0.375rem 0.625rem", width: "180px" }}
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

            <div className="table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: "40px" }}></th>
                    <th>Campaign &amp; Brand</th>
                    <th>Submitting Org</th>
                    <th>Year</th>
                    <th>Featured</th>
                    <th>Status</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {ads.map((ad) => {
                    const isChecked = selectedIds.includes(ad.id);

                    return (
                      <tr key={ad.id} className={isChecked ? "row-selected" : ""}>
                        <td className="row-select-cell">
                          <input
                            type="checkbox"
                            name="adIds"
                            value={ad.id}
                            checked={isChecked}
                            onChange={() => toggleSelectId(ad.id)}
                            className="row-select-checkbox"
                          />
                        </td>
                        <td>
                          <div className="table-ad-cell">
                            <span className="table-ad-title">
                              <Link to={`/ads/${ad.id}`} className="ad-table-link">
                                {ad.title}
                              </Link>
                            </span>
                            <span className="table-ad-brand">
                              {ad.brand.name}
                              {ad.product && ` • ${ad.product.name}`}
                            </span>
                          </div>
                        </td>
                        <td>
                          {ad.org ? (
                            <Link to={`/agencies/${ad.org.slug}`} className="ad-table-link">
                              {ad.org.name}
                            </Link>
                          ) : (
                            <span style={{ color: "var(--text-muted)" }}>Not credited</span>
                          )}
                        </td>
                        <td>{ad.year}</td>
                        <td>
                          <button
                            type="submit"
                            name="singleFeatureId"
                            value={ad.id}
                            className={`btn-feature-pill ${
                              ad.featuredAt ? "featured-active" : ""
                            }`}
                            disabled={isSubmitting}
                            title={ad.featuredAt ? "Remove from featured" : "Feature on homepage"}
                          >
                            {ad.featuredAt ? "★ Featured" : "☆ Feature"}
                          </button>
                        </td>
                        <td>
                          <span
                            className={`status-badge ${
                              ad.status === "APPROVED"
                                ? "badge-approved"
                                : ad.status === "PENDING"
                                ? "badge-pending"
                                : "badge-rejected"
                            }`}
                          >
                            {ad.status}
                          </span>
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <div className="table-actions-cell">
                            <Link
                              to={`/dashboard/ads/${ad.id}/edit`}
                              className="btn btn-secondary btn-sm"
                            >
                              Edit
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Form>
        )}
      </section>
    </div>
  );
}
