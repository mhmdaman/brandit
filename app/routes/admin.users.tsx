import { useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json } from "@remix-run/node";
import { Form, Link, useActionData, useLoaderData, useNavigation } from "@remix-run/react";
import { UserRole } from "@prisma/client";
import { prisma } from "~/db.server";
import { requireAdmin } from "~/session.server";
import { AdminNav } from "~/components/AdminNav";
import { hashPassword } from "~/utils/password.server";
import { logAudit } from "~/utils/audit.server";

export const meta: MetaFunction = () => {
  return [
    { title: "Manage Users — Admin — Brandit" },
    { name: "description", content: "Manage Brandit user accounts, roles, and access." },
  ];
};

const PAGE_SIZE = 25;

export async function loader({ request }: LoaderFunctionArgs) {
  const user = await requireAdmin(request, { adminOnly: true });

  const url = new URL(request.url);
  const q = url.searchParams.get("q")?.trim() || "";
  const roleFilter = url.searchParams.get("role")?.trim() || "";
  const statusFilter = url.searchParams.get("status")?.trim() || "";
  const page = Math.max(1, parseInt(url.searchParams.get("page") || "1", 10) || 1);

  const whereConditions: any = {};

  if (q) {
    whereConditions.OR = [
      { email: { contains: q, mode: "insensitive" } },
      { org: { name: { contains: q, mode: "insensitive" } } },
    ];
  }

  if (roleFilter && Object.values(UserRole).includes(roleFilter as UserRole)) {
    whereConditions.role = roleFilter as UserRole;
  }

  if (statusFilter === "active") {
    whereConditions.suspendedAt = null;
  } else if (statusFilter === "suspended") {
    whereConditions.suspendedAt = { not: null };
  }

  const [users, totalCount] = await Promise.all([
    prisma.user.findMany({
      where: whereConditions,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        email: true,
        role: true,
        suspendedAt: true,
        mustChangePassword: true,
        createdAt: true,
        orgId: true,
        org: {
          select: {
            id: true,
            name: true,
            slug: true,
            type: true,
            _count: {
              select: {
                ads: {
                  where: { status: "PENDING" },
                },
              },
            },
          },
        },
      },
    }),
    prisma.user.count({ where: whereConditions }),
  ]);

  const totalPages = Math.ceil(totalCount / PAGE_SIZE) || 1;

  return json({
    currentUser: user,
    users,
    totalCount,
    totalPages,
    currentPage: page,
    filters: { q, role: roleFilter, status: statusFilter },
  });
}

interface ActionData {
  successMessage?: string;
  formError?: string;
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method.toUpperCase() !== "POST") {
    return json<ActionData>({ formError: "Method not allowed" }, { status: 405 });
  }

  const currentUser = await requireAdmin(request, { adminOnly: true });
  const formData = await request.formData();

  const intent = formData.get("intent") as string;
  const targetUserId = (formData.get("userId") as string)?.trim();

  if (!targetUserId) {
    return json<ActionData>({ formError: "User ID is required." }, { status: 400 });
  }

  const targetUser = await prisma.user.findUnique({
    where: { id: targetUserId },
    include: { org: true },
  });

  if (!targetUser) {
    return json<ActionData>({ formError: "Target user not found." }, { status: 404 });
  }

  try {
    if (intent === "change_role") {
      const newRole = (formData.get("newRole") as string)?.trim() as UserRole;
      if (!Object.values(UserRole).includes(newRole)) {
        return json<ActionData>({ formError: "Invalid role specified." }, { status: 400 });
      }

      // Self-guard
      if (targetUser.id === currentUser.id) {
        return json<ActionData>(
          { formError: "Security guard: You cannot modify your own role." },
          { status: 400 }
        );
      }

      // Last-admin guard
      if (targetUser.role === "ADMIN" && newRole !== "ADMIN") {
        const activeAdminCount = await prisma.user.count({
          where: { role: "ADMIN", suspendedAt: null },
        });
        if (activeAdminCount <= 1) {
          return json<ActionData>(
            { formError: "Action blocked: Cannot demote the last active administrator." },
            { status: 400 }
          );
        }
      }

      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: targetUser.id },
          data: { role: newRole },
        });

        await logAudit(tx, currentUser.id, "USER_ROLE_CHANGE", "User", targetUser.id, {
          targetEmail: targetUser.email,
          previousRole: targetUser.role,
          newRole,
        });
      });

      return json<ActionData>({
        successMessage: `✓ Updated role for ${targetUser.email} to ${newRole}.`,
      });
    }

    if (intent === "toggle_suspend") {
      const shouldSuspend = formData.get("suspend") === "true";

      // Self-guard
      if (targetUser.id === currentUser.id) {
        return json<ActionData>(
          { formError: "Security guard: You cannot suspend your own administrator account." },
          { status: 400 }
        );
      }

      // Last-admin guard
      if (shouldSuspend && targetUser.role === "ADMIN") {
        const activeAdminCount = await prisma.user.count({
          where: { role: "ADMIN", suspendedAt: null },
        });
        if (activeAdminCount <= 1) {
          return json<ActionData>(
            { formError: "Action blocked: Cannot suspend the last active administrator." },
            { status: 400 }
          );
        }
      }

      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: targetUser.id },
          data: { suspendedAt: shouldSuspend ? new Date() : null },
        });

        await logAudit(
          tx,
          currentUser.id,
          shouldSuspend ? "USER_SUSPEND" : "USER_UNSUSPEND",
          "User",
          targetUser.id,
          { targetEmail: targetUser.email }
        );
      });

      return json<ActionData>({
        successMessage: shouldSuspend
          ? `✓ Account for ${targetUser.email} has been suspended.`
          : `✓ Account for ${targetUser.email} has been unsuspended.`,
      });
    }

    if (intent === "set_temp_password") {
      const tempPassword = (formData.get("tempPassword") as string) || "";

      if (!tempPassword || tempPassword.length < 8) {
        return json<ActionData>(
          { formError: "Temporary password must be at least 8 characters." },
          { status: 400 }
        );
      }

      const newHash = await hashPassword(tempPassword);

      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: targetUser.id },
          data: {
            passwordHash: newHash,
            mustChangePassword: true,
          },
        });

        await logAudit(tx, currentUser.id, "USER_SET_TEMP_PASSWORD", "User", targetUser.id, {
          targetEmail: targetUser.email,
          forcedChange: true,
        });
      });

      return json<ActionData>({
        successMessage: `✓ Temporary password assigned to ${targetUser.email}. They will be required to change it upon login.`,
      });
    }

    if (intent === "reject_org_pending_ads") {
      if (!targetUser.orgId) {
        return json<ActionData>(
          { formError: "Target user is not associated with an organization." },
          { status: 400 }
        );
      }

      const result = await prisma.$transaction(async (tx) => {
        const updateRes = await tx.ad.updateMany({
          where: {
            orgId: targetUser.orgId!,
            status: "PENDING",
          },
          data: {
            status: "REJECTED",
            rejectionReason: "Rejected by administrator during account moderation.",
          },
        });

        await logAudit(tx, currentUser.id, "ORG_REJECT_ALL_PENDING_ADS", "Organization", targetUser.orgId, {
          userEmail: targetUser.email,
          rejectedCount: updateRes.count,
        });

        return updateRes.count;
      });

      return json<ActionData>({
        successMessage: `✓ Rejected ${result} pending campaign(s) from ${targetUser.org?.name || "user organization"}.`,
      });
    }

    return json<ActionData>({ formError: "Unknown action intent." }, { status: 400 });
  } catch (error) {
    console.error("User management error:", error);
    return json<ActionData>({ formError: "Action failed. Please try again." }, { status: 500 });
  }
}

export default function AdminUsersRoute() {
  const { currentUser, users, totalCount, totalPages, currentPage, filters } =
    useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  const [activePasswordUserId, setActivePasswordUserId] = useState<string | null>(null);

  return (
    <div className="admin-page-container">
      <AdminNav currentRole={currentUser.role} />

      <div className="admin-overview-header" style={{ margin: "2rem 0 1rem" }}>
        <h1>User Accounts ({totalCount})</h1>
        <p style={{ color: "var(--text-muted)" }}>
          Manage user permissions, account suspension, and credentials.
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
            placeholder="Search by email or organization..."
            className="filter-search-input"
          />
        </div>

        <div className="filter-select-group" style={{ flex: 1 }}>
          <select name="role" defaultValue={filters.role} className="filter-select">
            <option value="">All Roles</option>
            <option value="USER">USER</option>
            <option value="EDITOR">EDITOR</option>
            <option value="ADMIN">ADMIN</option>
          </select>
        </div>

        <div className="filter-select-group" style={{ flex: 1 }}>
          <select name="status" defaultValue={filters.status} className="filter-select">
            <option value="">All Statuses</option>
            <option value="active">Active Only</option>
            <option value="suspended">Suspended Only</option>
          </select>
        </div>

        <button type="submit" className="btn btn-primary">
          Filter
        </button>
      </Form>

      {/* Users Table */}
      <div style={{ background: "var(--bg-surface)", border: "1px solid var(--border-subtle)", borderRadius: "var(--radius-md)", overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
          <thead>
            <tr style={{ borderBottom: "1px solid var(--border-subtle)", textAlign: "left", background: "rgba(255,255,255,0.02)" }}>
              <th style={{ padding: "0.875rem 1rem" }}>User / Email</th>
              <th style={{ padding: "0.875rem 1rem" }}>Organization</th>
              <th style={{ padding: "0.875rem 1rem" }}>Role</th>
              <th style={{ padding: "0.875rem 1rem" }}>Status</th>
              <th style={{ padding: "0.875rem 1rem" }}>Created</th>
              <th style={{ padding: "0.875rem 1rem", textAlign: "right" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ padding: "2rem", textAlign: "center", color: "var(--text-muted)" }}>
                  No users found matching current filters.
                </td>
              </tr>
            ) : (
              users.map((u) => {
                const isSelf = u.id === currentUser.id;
                const isSuspended = Boolean(u.suspendedAt);
                const pendingAdsCount = u.org?._count.ads ?? 0;

                return (
                  <tr key={u.id} style={{ borderBottom: "1px solid var(--border-subtle)" }}>
                    <td style={{ padding: "0.875rem 1rem" }}>
                      <div style={{ fontWeight: 600 }}>{u.email}</div>
                      {isSelf && (
                        <span style={{ fontSize: "0.6875rem", background: "var(--border-subtle)", padding: "0.125rem 0.375rem", borderRadius: "var(--radius-xs)" }}>
                          You
                        </span>
                      )}
                      {u.mustChangePassword && (
                        <span style={{ marginLeft: "0.5rem", fontSize: "0.6875rem", color: "var(--warning)" }}>
                          (Password reset pending)
                        </span>
                      )}
                    </td>

                    <td style={{ padding: "0.875rem 1rem" }}>
                      {u.org ? (
                        <div>
                          <Link to={`/agencies/${u.org.slug}`} style={{ fontWeight: 500, color: "var(--text-primary)" }}>
                            {u.org.name}
                          </Link>
                          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                            {u.org.type} {pendingAdsCount > 0 && `• ${pendingAdsCount} pending ad(s)`}
                          </div>
                        </div>
                      ) : (
                        <span style={{ color: "var(--text-muted)" }}>None (Individual)</span>
                      )}
                    </td>

                    <td style={{ padding: "0.875rem 1rem" }}>
                      {isSelf ? (
                        <span style={{ fontWeight: 700 }}>{u.role}</span>
                      ) : (
                        <Form method="post" style={{ display: "inline" }}>
                          <input type="hidden" name="userId" value={u.id} />
                          <input type="hidden" name="intent" value="change_role" />
                          <select
                            name="newRole"
                            defaultValue={u.role}
                            onChange={(e) => e.target.form?.requestSubmit()}
                            disabled={isSubmitting}
                            style={{ padding: "0.25rem 0.5rem", borderRadius: "var(--radius-xs)", fontSize: "0.75rem", background: "var(--bg-main)", color: "var(--text-primary)", border: "1px solid var(--border-subtle)" }}
                          >
                            <option value="USER">USER</option>
                            <option value="EDITOR">EDITOR</option>
                            <option value="ADMIN">ADMIN</option>
                          </select>
                        </Form>
                      )}
                    </td>

                    <td style={{ padding: "0.875rem 1rem" }}>
                      {isSuspended ? (
                        <span style={{ color: "var(--error)", fontWeight: 600 }}>● Suspended</span>
                      ) : (
                        <span style={{ color: "var(--success)", fontWeight: 600 }}>● Active</span>
                      )}
                    </td>

                    <td style={{ padding: "0.875rem 1rem", color: "var(--text-muted)", fontSize: "0.75rem" }}>
                      {new Date(u.createdAt).toLocaleDateString()}
                    </td>

                    <td style={{ padding: "0.875rem 1rem", textAlign: "right" }}>
                      <div style={{ display: "inline-flex", gap: "0.5rem", alignItems: "center", justifyContent: "flex-end" }}>
                        {/* Suspend / Unsuspend */}
                        {!isSelf && (
                          <Form method="post" style={{ display: "inline" }}>
                            <input type="hidden" name="userId" value={u.id} />
                            <input type="hidden" name="intent" value="toggle_suspend" />
                            <input type="hidden" name="suspend" value={isSuspended ? "false" : "true"} />
                            <button
                              type="submit"
                              disabled={isSubmitting}
                              className={`btn ${isSuspended ? "btn-secondary" : "btn-danger"}`}
                              style={{ padding: "0.25rem 0.625rem", fontSize: "0.75rem" }}
                            >
                              {isSuspended ? "Unsuspend" : "Suspend"}
                            </button>
                          </Form>
                        )}

                        {/* Set Temp Password Toggle */}
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: "0.25rem 0.625rem", fontSize: "0.75rem" }}
                          onClick={() =>
                            setActivePasswordUserId(activePasswordUserId === u.id ? null : u.id)
                          }
                        >
                          Temp Password
                        </button>

                        {/* Reject org pending ads */}
                        {u.orgId && pendingAdsCount > 0 && (
                          <Form method="post" style={{ display: "inline" }}>
                            <input type="hidden" name="userId" value={u.id} />
                            <input type="hidden" name="intent" value="reject_org_pending_ads" />
                            <button
                              type="submit"
                              disabled={isSubmitting}
                              className="btn btn-secondary"
                              style={{ padding: "0.25rem 0.625rem", fontSize: "0.75rem", color: "var(--warning)" }}
                              title="Reject all pending campaigns from this user's organization"
                            >
                              Reject {pendingAdsCount} Pending
                            </button>
                          </Form>
                        )}
                      </div>

                      {/* Temp Password Form Modal/Row */}
                      {activePasswordUserId === u.id && (
                        <div style={{ marginTop: "0.75rem", padding: "0.75rem", background: "var(--bg-main)", border: "1px solid var(--border-subtle)", borderRadius: "var(--radius-sm)", textAlign: "left" }}>
                          <Form method="post" style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                            <input type="hidden" name="userId" value={u.id} />
                            <input type="hidden" name="intent" value="set_temp_password" />
                            <input
                              type="text"
                              name="tempPassword"
                              required
                              minLength={8}
                              placeholder="New temp password (min 8 chars)"
                              style={{ flex: 1, padding: "0.375rem 0.625rem", fontSize: "0.8125rem" }}
                            />
                            <button
                              type="submit"
                              disabled={isSubmitting}
                              className="btn btn-primary"
                              style={{ padding: "0.375rem 0.75rem", fontSize: "0.8125rem" }}
                            >
                              Set & Require Change
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ padding: "0.375rem 0.75rem", fontSize: "0.8125rem" }}
                              onClick={() => setActivePasswordUserId(null)}
                            >
                              Cancel
                            </button>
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
              to={`?page=${currentPage - 1}${filters.q ? `&q=${filters.q}` : ""}${filters.role ? `&role=${filters.role}` : ""}${filters.status ? `&status=${filters.status}` : ""}`}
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
              to={`?page=${currentPage + 1}${filters.q ? `&q=${filters.q}` : ""}${filters.role ? `&role=${filters.role}` : ""}${filters.status ? `&status=${filters.status}` : ""}`}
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

