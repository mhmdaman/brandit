import type { LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json } from "@remix-run/node";
import { Form, Link, useLoaderData, useSearchParams } from "@remix-run/react";
import { prisma } from "~/db.server";
import { requireAdmin } from "~/session.server";
import { AdminNav } from "~/components/AdminNav";

export const meta: MetaFunction = () => {
  return [
    { title: "Audit Log — Admin | Brandit" },
    { name: "description", content: "Review administrative actions and audit history." },
  ];
};

const PAGE_SIZE = 30;

export async function loader({ request }: LoaderFunctionArgs) {
  const user = await requireAdmin(request, { adminOnly: false });

  const url = new URL(request.url);
  const actionFilter = url.searchParams.get("action")?.trim() || "";
  const actorFilter = url.searchParams.get("actor")?.trim() || "";
  const pageParam = parseInt(url.searchParams.get("page") || "1", 10);
  const page = isNaN(pageParam) || pageParam < 1 ? 1 : pageParam;

  // Build Prisma where clause
  const where: any = {};
  if (actionFilter) {
    where.action = actionFilter;
  }
  if (actorFilter) {
    // If actorFilter is an email or ID, find matching user IDs
    const matchingUsers = await prisma.user.findMany({
      where: {
        OR: [
          { id: actorFilter },
          { email: { contains: actorFilter, mode: "insensitive" } },
        ],
      },
      select: { id: true },
    });
    const matchedIds = matchingUsers.map((u) => u.id);
    if (matchedIds.length > 0) {
      where.actorId = { in: matchedIds };
    } else {
      where.actorId = actorFilter;
    }
  }

  const [totalCount, logs, distinctActions] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.auditLog.findMany({
      select: { action: true },
      distinct: ["action"],
      orderBy: { action: "asc" },
    }),
  ]);

  // Lookup actor emails for displayed logs
  const actorIds = Array.from(new Set(logs.map((l) => l.actorId).filter((id): id is string => Boolean(id))));
  const actors = await prisma.user.findMany({
    where: { id: { in: actorIds } },
    select: { id: true, email: true, role: true },
  });
  const actorMap: Record<string, { email: string; role: string }> = {};
  for (const a of actors) {
    actorMap[a.id] = { email: a.email, role: a.role };
  }

  const totalPages = Math.ceil(totalCount / PAGE_SIZE) || 1;

  return json({
    user,
    logs,
    totalCount,
    page,
    totalPages,
    actionFilter,
    actorFilter,
    distinctActions: distinctActions.map((d) => d.action),
    actorMap,
  });
}

function getActionBadgeClass(action: string) {
  if (action.includes("APPROVE") || action.includes("VERIFY")) {
    return "badge-status-approved";
  }
  if (action.includes("REJECT") || action.includes("SUSPEND") || action.includes("DELETE") || action.includes("TAKEDOWN")) {
    return "badge-status-rejected";
  }
  if (action.includes("FEATURE")) {
    return "badge-featured";
  }
  return "badge-status-pending";
}

export default function AdminAuditRoute() {
  const {
    user,
    logs,
    totalCount,
    page,
    totalPages,
    actionFilter,
    actorFilter,
    distinctActions,
    actorMap,
  } = useLoaderData<typeof loader>();
  const [searchParams] = useSearchParams();

  function buildPaginationUrl(targetPage: number) {
    const params = new URLSearchParams(searchParams);
    params.set("page", targetPage.toString());
    return `?${params.toString()}`;
  }

  return (
    <div className="admin-container">
      <AdminNav currentRole={user.role} />

      <section className="admin-queue-section">
        <div className="section-header-row">
          <div>
            <h2>Audit Log</h2>
            <p className="text-muted">
              Complete chronological audit trail of all moderation, moderation tools, and management actions.
            </p>
          </div>
          <span className="submissions-count-badge">
            {totalCount} {totalCount === 1 ? "entry" : "entries"}
          </span>
        </div>

        {/* Filters Form */}
        <div className="admin-filters-bar" style={{ marginBottom: "1.5rem" }}>
          <Form method="get" className="admin-filter-form" style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "center" }}>
            <div className="form-group" style={{ margin: 0 }}>
              <label htmlFor="action" className="sr-only">Action</label>
              <select
                id="action"
                name="action"
                defaultValue={actionFilter}
                className="input-select"
                style={{ padding: "0.5rem 1rem", fontSize: "0.9rem" }}
              >
                <option value="">All Actions</option>
                {distinctActions.map((act) => (
                  <option key={act} value={act}>
                    {act}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group" style={{ margin: 0 }}>
              <label htmlFor="actor" className="sr-only">Actor</label>
              <input
                type="text"
                id="actor"
                name="actor"
                placeholder="Filter by actor email or ID..."
                defaultValue={actorFilter}
                className="input-text"
                style={{ padding: "0.5rem 1rem", fontSize: "0.9rem", minWidth: "240px" }}
              />
            </div>

            <button type="submit" className="btn btn-primary btn-sm">
              Filter
            </button>

            {(actionFilter || actorFilter) && (
              <Link to="/admin/audit" className="btn btn-secondary btn-sm">
                Clear Filters
              </Link>
            )}
          </Form>
        </div>

        {logs.length === 0 ? (
          <div className="empty-state">
            <h3>No audit records found</h3>
            <p>
              {actionFilter || actorFilter
                ? "No audit records match the current filter criteria."
                : "No administrative actions have been logged yet."}
            </p>
          </div>
        ) : (
          <div className="admin-table-wrapper">
            <table className="admin-table">
              <thead>
                <tr>
                  <th style={{ width: "170px" }}>Timestamp</th>
                  <th style={{ width: "220px" }}>Actor</th>
                  <th style={{ width: "160px" }}>Action</th>
                  <th style={{ width: "180px" }}>Target</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => {
                  const actorInfo = log.actorId ? actorMap[log.actorId] : null;
                  return (
                    <tr key={log.id}>
                      <td style={{ whiteSpace: "nowrap", fontSize: "0.85rem", color: "var(--text-muted)" }}>
                        {new Date(log.createdAt).toLocaleString()}
                      </td>
                      <td>
                        {actorInfo ? (
                          <div>
                            <span style={{ fontWeight: 500, color: "var(--text-primary)" }}>
                              {actorInfo.email}
                            </span>
                            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                              Role: {actorInfo.role}
                            </div>
                          </div>
                        ) : (
                          <span style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
                            ID: {log.actorId}
                          </span>
                        )}
                      </td>
                      <td>
                        <span className={`badge ${getActionBadgeClass(log.action)}`}>
                          {log.action}
                        </span>
                      </td>
                      <td>
                        <div style={{ fontSize: "0.85rem" }}>
                          <span style={{ color: "var(--text-muted)" }}>{log.targetType}: </span>
                          <code style={{ fontSize: "0.8rem" }}>{log.targetId}</code>
                        </div>
                      </td>
                      <td>
                        {log.detail ? (
                          <details style={{ fontSize: "0.85rem", cursor: "pointer" }}>
                            <summary style={{ color: "var(--color-primary, #60a5fa)" }}>
                              View details
                            </summary>
                            <pre
                              style={{
                                marginTop: "0.5rem",
                                padding: "0.75rem",
                                background: "rgba(0, 0, 0, 0.4)",
                                borderRadius: "6px",
                                overflowX: "auto",
                                fontSize: "0.8rem",
                                color: "#e2e8f0",
                              }}
                            >
                              {JSON.stringify(log.detail, null, 2)}
                            </pre>
                          </details>
                        ) : (
                          <span style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <nav className="pagination" aria-label="Audit log pagination" style={{ marginTop: "2rem" }}>
            {page > 1 ? (
              <Link to={buildPaginationUrl(page - 1)} className="btn btn-secondary btn-sm">
                ← Previous
              </Link>
            ) : (
              <span className="btn btn-secondary btn-sm disabled" aria-disabled="true">
                ← Previous
              </span>
            )}

            <span className="pagination-info">
              Page {page} of {totalPages}
            </span>

            {page < totalPages ? (
              <Link to={buildPaginationUrl(page + 1)} className="btn btn-secondary btn-sm">
                Next →
              </Link>
            ) : (
              <span className="btn btn-secondary btn-sm disabled" aria-disabled="true">
                Next →
              </span>
            )}
          </nav>
        )}
      </section>
    </div>
  );
}

