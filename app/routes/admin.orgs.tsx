import { useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json } from "@remix-run/node";
import { Form, Link, useActionData, useLoaderData, useNavigation } from "@remix-run/react";
import { OrgType } from "@prisma/client";
import { prisma } from "~/db.server";
import { requireAdmin } from "~/session.server";
import { AdminNav } from "~/components/AdminNav";
import { slugify } from "~/utils/slugify.server";
import { isValidHttpUrl } from "~/utils/url.server";
import { logAudit } from "~/utils/audit.server";

export const meta: MetaFunction = () => {
  return [
    { title: "Manage Organizations — Admin — Brandit" },
    { name: "description", content: "Manage Brandit organizations, agencies, and creators." },
  ];
};

const PAGE_SIZE = 25;

export async function loader({ request }: LoaderFunctionArgs) {
  const user = await requireAdmin(request, { adminOnly: true });

  const url = new URL(request.url);
  const q = url.searchParams.get("q")?.trim() || "";
  const typeFilter = url.searchParams.get("type")?.trim() || "";
  const page = Math.max(1, parseInt(url.searchParams.get("page") || "1", 10) || 1);

  const whereConditions: any = {};

  if (q) {
    whereConditions.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { slug: { contains: q, mode: "insensitive" } },
      { country: { contains: q, mode: "insensitive" } },
    ];
  }

  if (typeFilter && Object.values(OrgType).includes(typeFilter as OrgType)) {
    whereConditions.type = typeFilter as OrgType;
  }

  const [organizations, totalCount, allOrgsForReassign] = await Promise.all([
    prisma.organization.findMany({
      where: whereConditions,
      orderBy: { name: "asc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        _count: {
          select: {
            ads: true,
            users: true,
          },
        },
      },
    }),
    prisma.organization.count({ where: whereConditions }),
    prisma.organization.findMany({
      select: { id: true, name: true, slug: true, type: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const totalPages = Math.ceil(totalCount / PAGE_SIZE) || 1;

  return json({
    user,
    organizations,
    allOrgsForReassign,
    totalCount,
    totalPages,
    currentPage: page,
    filters: { q, type: typeFilter },
  });
}

interface ActionData {
  successMessage?: string;
  formError?: string;
  deleteOrgNeedsReassign?: {
    orgId: string;
    orgName: string;
    adCount: number;
  };
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method.toUpperCase() !== "POST") {
    return json<ActionData>({ formError: "Method not allowed" }, { status: 405 });
  }

  const currentUser = await requireAdmin(request, { adminOnly: true });
  const formData = await request.formData();
  const intent = formData.get("intent") as string;
  const orgId = (formData.get("orgId") as string)?.trim();

  if (!orgId) {
    return json<ActionData>({ formError: "Organization ID is required." }, { status: 400 });
  }

  const existingOrg = await prisma.organization.findUnique({
    where: { id: orgId },
    include: { _count: { select: { ads: true } } },
  });

  if (!existingOrg) {
    return json<ActionData>({ formError: "Organization not found." }, { status: 404 });
  }

  try {
    if (intent === "toggle_verified") {
      const newVerified = !existingOrg.verified;

      await prisma.$transaction(async (tx) => {
        await tx.organization.update({
          where: { id: existingOrg.id },
          data: { verified: newVerified },
        });

        await logAudit(tx, currentUser.id, "ORG_VERIFY_TOGGLE", "Organization", existingOrg.id, {
          name: existingOrg.name,
          verified: newVerified,
        });
      });

      return json<ActionData>({
        successMessage: `✓ Updated verification status for "${existingOrg.name}" to ${newVerified ? "Verified" : "Unverified"}.`,
      });
    }

    if (intent === "edit_org") {
      const name = (formData.get("name") as string)?.trim() || "";
      const rawSlug = (formData.get("slug") as string)?.trim() || "";
      const type = (formData.get("type") as string)?.trim() as OrgType;
      const country = (formData.get("country") as string)?.trim() || null;
      const website = (formData.get("website") as string)?.trim() || null;
      const logoUrl = (formData.get("logoUrl") as string)?.trim() || null;
      const bio = (formData.get("bio") as string)?.trim() || null;
      const verified = formData.get("verified") === "on";

      if (!name || name.length < 2 || name.length > 100) {
        return json<ActionData>(
          { formError: "Organization name must be between 2 and 100 characters." },
          { status: 400 }
        );
      }

      const slug = slugify(rawSlug);
      if (!slug) {
        return json<ActionData>({ formError: "Valid slug is required." }, { status: 400 });
      }

      // Slug uniqueness check
      const slugCollision = await prisma.organization.findFirst({
        where: {
          slug,
          id: { not: existingOrg.id },
        },
      });

      if (slugCollision) {
        return json<ActionData>(
          { formError: `Slug "${slug}" is already in use by "${slugCollision.name}".` },
          { status: 400 }
        );
      }

      if (website && !isValidHttpUrl(website)) {
        return json<ActionData>(
          { formError: "Website URL must start with http:// or https://" },
          { status: 400 }
        );
      }

      if (logoUrl && !isValidHttpUrl(logoUrl)) {
        return json<ActionData>(
          { formError: "Logo URL must start with http:// or https://" },
          { status: 400 }
        );
      }

      await prisma.$transaction(async (tx) => {
        await tx.organization.update({
          where: { id: existingOrg.id },
          data: {
            name,
            slug,
            type: Object.values(OrgType).includes(type) ? type : existingOrg.type,
            country,
            website,
            logoUrl,
            bio,
            verified,
          },
        });

        await logAudit(tx, currentUser.id, "ORG_UPDATE", "Organization", existingOrg.id, {
          name,
          slug,
          type,
          verified,
        });
      });

      return json<ActionData>({
        successMessage: `✓ Organization "${name}" updated successfully.`,
      });
    }

    if (intent === "delete_org") {
      const adCount = existingOrg._count.ads;
      const reassignTarget = (formData.get("reassignTarget") as string)?.trim();

      // If org has ads and no reassignment target was confirmed
      if (adCount > 0 && !reassignTarget) {
        return json<ActionData>({
          deleteOrgNeedsReassign: {
            orgId: existingOrg.id,
            orgName: existingOrg.name,
            adCount,
          },
          formError: `"${existingOrg.name}" has ${adCount} campaign(s). Please choose a reassignment target below.`,
        });
      }

      await prisma.$transaction(async (tx) => {
        // Reassign ads if any
        if (adCount > 0) {
          const targetOrgId = reassignTarget === "none" ? null : reassignTarget;
          await tx.ad.updateMany({
            where: { orgId: existingOrg.id },
            data: { orgId: targetOrgId },
          });
        }

        // Unlink users
        await tx.user.updateMany({
          where: { orgId: existingOrg.id },
          data: { orgId: null },
        });

        // Delete organization
        await tx.organization.delete({
          where: { id: existingOrg.id },
        });

        await logAudit(tx, currentUser.id, "ORG_DELETE", "Organization", existingOrg.id, {
          name: existingOrg.name,
          adCount,
          reassignTarget: reassignTarget || "none",
        });
      });

      return json<ActionData>({
        successMessage: `✓ Organization "${existingOrg.name}" was deleted. Associated campaigns were reassigned.`,
      });
    }

    return json<ActionData>({ formError: "Unknown action intent." }, { status: 400 });
  } catch (error) {
    console.error("Organization action error:", error);
    return json<ActionData>({ formError: "Action failed. Please try again." }, { status: 500 });
  }
}

export default function AdminOrgsRoute() {
  const { user, organizations, allOrgsForReassign, totalCount, totalPages, currentPage, filters } =
    useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  const [editingOrgId, setEditingOrgId] = useState<string | null>(null);
  const [deleteConfirmOrgId, setDeleteConfirmOrgId] = useState<string | null>(
    actionData?.deleteOrgNeedsReassign?.orgId || null
  );

  return (
    <div className="admin-page-container">
      <AdminNav currentRole={user.role} />

      <div className="admin-overview-header" style={{ margin: "2rem 0 1rem" }}>
        <h1>Organizations ({totalCount})</h1>
        <p style={{ color: "var(--text-muted)" }}>
          Manage agencies, creative studios, and brand entity profiles.
        </p>
      </div>

      {actionData?.successMessage && (
        <div className="alert-banner alert-success" role="alert" style={{ marginBottom: "1.5rem" }}>
          {actionData.successMessage}
        </div>
      )}

      {actionData?.formError && (
        <div className="alert-banner alert-error" role="alert" style={{ marginBottom: "1.5rem" }}>
          {actionData.formError}
        </div>
      )}

      {/* Filter / Search Bar */}
      <Form method="get" className="search-filter-form" style={{ marginBottom: "1.5rem" }}>
        <div className="filter-input-group filter-q-group" style={{ flex: 2 }}>
          <input
            type="search"
            name="q"
            defaultValue={filters.q}
            placeholder="Search by name, slug, or country..."
            className="filter-search-input"
          />
        </div>

        <div className="filter-select-group" style={{ flex: 1 }}>
          <select name="type" defaultValue={filters.type} className="filter-select">
            <option value="">All Types</option>
            <option value="AGENCY">AGENCY</option>
            <option value="CREATOR">CREATOR</option>
            <option value="BRAND">BRAND</option>
          </select>
        </div>

        <button type="submit" className="btn btn-primary">
          Filter
        </button>
      </Form>

      {/* Organizations Table */}
      <div style={{ background: "var(--bg-surface)", border: "1px solid var(--border-subtle)", borderRadius: "var(--radius-md)", overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
          <thead>
            <tr style={{ borderBottom: "1px solid var(--border-subtle)", textAlign: "left", background: "rgba(255,255,255,0.02)" }}>
              <th style={{ padding: "0.875rem 1rem" }}>Organization</th>
              <th style={{ padding: "0.875rem 1rem" }}>Type</th>
              <th style={{ padding: "0.875rem 1rem" }}>Country</th>
              <th style={{ padding: "0.875rem 1rem" }}>Campaigns</th>
              <th style={{ padding: "0.875rem 1rem" }}>Users</th>
              <th style={{ padding: "0.875rem 1rem" }}>Verified</th>
              <th style={{ padding: "0.875rem 1rem", textAlign: "right" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {organizations.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ padding: "2rem", textAlign: "center", color: "var(--text-muted)" }}>
                  No organizations found matching current filters.
                </td>
              </tr>
            ) : (
              organizations.map((org) => {
                const isEditing = editingOrgId === org.id;
                const isDeleting = deleteConfirmOrgId === org.id;

                return (
                  <tr key={org.id} style={{ borderBottom: "1px solid var(--border-subtle)" }}>
                    <td style={{ padding: "0.875rem 1rem" }}>
                      <div style={{ fontWeight: 600 }}>
                        <Link to={`/agencies/${org.slug}`} style={{ color: "var(--text-primary)" }}>
                          {org.name}
                        </Link>
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>/{org.slug}</div>
                    </td>

                    <td style={{ padding: "0.875rem 1rem" }}>
                      <span className="badge-platform">{org.type}</span>
                    </td>

                    <td style={{ padding: "0.875rem 1rem", color: "var(--text-muted)" }}>
                      {org.country || "—"}
                    </td>

                    <td style={{ padding: "0.875rem 1rem" }}>
                      <strong>{org._count.ads}</strong>
                    </td>

                    <td style={{ padding: "0.875rem 1rem", color: "var(--text-muted)" }}>
                      {org._count.users}
                    </td>

                    <td style={{ padding: "0.875rem 1rem" }}>
                      <Form method="post" style={{ display: "inline" }}>
                        <input type="hidden" name="orgId" value={org.id} />
                        <input type="hidden" name="intent" value="toggle_verified" />
                        <button
                          type="submit"
                          disabled={isSubmitting}
                          style={{
                            background: "transparent",
                            border: "none",
                            cursor: "pointer",
                            fontSize: "1rem",
                            color: org.verified ? "var(--success)" : "var(--text-muted)",
                          }}
                          title={org.verified ? "Click to unverify" : "Click to verify"}
                        >
                          {org.verified ? "✓ Verified" : "○ Unverified"}
                        </button>
                      </Form>
                    </td>

                    <td style={{ padding: "0.875rem 1rem", textAlign: "right" }}>
                      <div style={{ display: "inline-flex", gap: "0.5rem", alignItems: "center" }}>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: "0.25rem 0.625rem", fontSize: "0.75rem" }}
                          onClick={() => {
                            setEditingOrgId(isEditing ? null : org.id);
                            setDeleteConfirmOrgId(null);
                          }}
                        >
                          {isEditing ? "Cancel" : "Edit"}
                        </button>

                        <button
                          type="button"
                          className="btn btn-danger"
                          style={{ padding: "0.25rem 0.625rem", fontSize: "0.75rem" }}
                          onClick={() => {
                            setDeleteConfirmOrgId(isDeleting ? null : org.id);
                            setEditingOrgId(null);
                          }}
                        >
                          Delete
                        </button>
                      </div>

                      {/* Edit Org Form Modal/Row */}
                      {isEditing && (
                        <div style={{ marginTop: "1rem", padding: "1rem", background: "var(--bg-main)", border: "1px solid var(--border-subtle)", borderRadius: "var(--radius-sm)", textAlign: "left" }}>
                          <Form method="post">
                            <input type="hidden" name="orgId" value={org.id} />
                            <input type="hidden" name="intent" value="edit_org" />

                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem", marginBottom: "0.75rem" }}>
                              <div>
                                <label style={{ display: "block", fontSize: "0.75rem", marginBottom: "0.25rem" }}>Name</label>
                                <input type="text" name="name" defaultValue={org.name} required style={{ width: "100%", padding: "0.375rem" }} />
                              </div>
                              <div>
                                <label style={{ display: "block", fontSize: "0.75rem", marginBottom: "0.25rem" }}>Slug</label>
                                <input type="text" name="slug" defaultValue={org.slug} required style={{ width: "100%", padding: "0.375rem" }} />
                              </div>
                            </div>

                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.75rem", marginBottom: "0.75rem" }}>
                              <div>
                                <label style={{ display: "block", fontSize: "0.75rem", marginBottom: "0.25rem" }}>Type</label>
                                <select name="type" defaultValue={org.type} style={{ width: "100%", padding: "0.375rem" }}>
                                  <option value="AGENCY">AGENCY</option>
                                  <option value="CREATOR">CREATOR</option>
                                  <option value="BRAND">BRAND</option>
                                </select>
                              </div>
                              <div>
                                <label style={{ display: "block", fontSize: "0.75rem", marginBottom: "0.25rem" }}>Country</label>
                                <input type="text" name="country" defaultValue={org.country || ""} style={{ width: "100%", padding: "0.375rem" }} />
                              </div>
                              <div>
                                <label style={{ display: "block", fontSize: "0.75rem", marginBottom: "0.25rem" }}>Website</label>
                                <input type="url" name="website" defaultValue={org.website || ""} placeholder="https://" style={{ width: "100%", padding: "0.375rem" }} />
                              </div>
                            </div>

                            <div style={{ marginBottom: "0.75rem" }}>
                              <label style={{ display: "block", fontSize: "0.75rem", marginBottom: "0.25rem" }}>Logo URL</label>
                              <input type="url" name="logoUrl" defaultValue={org.logoUrl || ""} placeholder="https://" style={{ width: "100%", padding: "0.375rem" }} />
                            </div>

                            <div style={{ marginBottom: "0.75rem" }}>
                              <label style={{ display: "block", fontSize: "0.75rem", marginBottom: "0.25rem" }}>Bio</label>
                              <textarea name="bio" rows={2} defaultValue={org.bio || ""} style={{ width: "100%", padding: "0.375rem" }} />
                            </div>

                            <div style={{ marginBottom: "1rem" }}>
                              <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.8125rem" }}>
                                <input type="checkbox" name="verified" defaultChecked={org.verified} />
                                Verified Agency Badge
                              </label>
                            </div>

                            <div style={{ display: "flex", gap: "0.5rem" }}>
                              <button type="submit" disabled={isSubmitting} className="btn btn-primary" style={{ fontSize: "0.8125rem", padding: "0.375rem 0.75rem" }}>
                                Save Changes
                              </button>
                              <button type="button" className="btn btn-secondary" style={{ fontSize: "0.8125rem", padding: "0.375rem 0.75rem" }} onClick={() => setEditingOrgId(null)}>
                                Cancel
                              </button>
                            </div>
                          </Form>
                        </div>
                      )}

                      {/* Delete Org Confirmation & Reassignment */}
                      {isDeleting && (
                        <div style={{ marginTop: "1rem", padding: "1rem", background: "rgba(239, 68, 68, 0.08)", border: "1px solid var(--error)", borderRadius: "var(--radius-sm)", textAlign: "left" }}>
                          <Form method="post">
                            <input type="hidden" name="orgId" value={org.id} />
                            <input type="hidden" name="intent" value="delete_org" />

                            <p style={{ fontWeight: 600, color: "var(--error)", marginBottom: "0.5rem" }}>
                              Delete "{org.name}"?
                            </p>

                            {org._count.ads > 0 ? (
                              <div style={{ marginBottom: "0.75rem" }}>
                                <p style={{ fontSize: "0.8125rem", marginBottom: "0.5rem" }}>
                                  This organization has <strong>{org._count.ads}</strong> campaign(s). Please select where to reassign them:
                                </p>
                                <select
                                  name="reassignTarget"
                                  required
                                  defaultValue="none"
                                  style={{ width: "100%", padding: "0.375rem", marginBottom: "0.5rem" }}
                                >
                                  <option value="none">No agency / not credited (Set to null)</option>
                                  {allOrgsForReassign
                                    .filter((o) => o.id !== org.id)
                                    .map((o) => (
                                      <option key={o.id} value={o.id}>
                                        Reassign to: {o.name} ({o.type})
                                      </option>
                                    ))}
                                </select>
                              </div>
                            ) : (
                              <p style={{ fontSize: "0.8125rem", color: "var(--text-muted)", marginBottom: "0.75rem" }}>
                                This organization has 0 ads. Deleting is safe.
                              </p>
                            )}

                            <div style={{ display: "flex", gap: "0.5rem" }}>
                              <button type="submit" disabled={isSubmitting} className="btn btn-danger" style={{ fontSize: "0.8125rem", padding: "0.375rem 0.75rem" }}>
                                Confirm Deletion
                              </button>
                              <button type="button" className="btn btn-secondary" style={{ fontSize: "0.8125rem", padding: "0.375rem 0.75rem" }} onClick={() => setDeleteConfirmOrgId(null)}>
                                Cancel
                              </button>
                            </div>
                          </Form>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="pagination-wrap" style={{ marginTop: "1.5rem" }}>
          {currentPage > 1 && (
            <Link
              to={`?page=${currentPage - 1}${filters.q ? `&q=${filters.q}` : ""}${filters.type ? `&type=${filters.type}` : ""}`}
              className="pagination-btn"
            >
              ← Previous
            </Link>
          )}
          <span className="pagination-info">
            Page {currentPage} of {totalPages}
          </span>
          {currentPage < totalPages && (
            <Link
              to={`?page=${currentPage + 1}${filters.q ? `&q=${filters.q}` : ""}${filters.type ? `&type=${filters.type}` : ""}`}
              className="pagination-btn"
            >
              Next →
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

