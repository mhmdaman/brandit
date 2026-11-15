import type { LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json } from "@remix-run/node";
import { Link, useLoaderData } from "@remix-run/react";
import { prisma } from "~/db.server";
import { requireAdmin } from "~/session.server";
import { AdminNav } from "~/components/AdminNav";

export const meta: MetaFunction = () => {
  return [
    { title: "Admin Overview — Brandit" },
    { name: "description", content: "Brandit Administration Overview." },
  ];
};

export async function loader({ request }: LoaderFunctionArgs) {
  const user = await requireAdmin(request, { adminOnly: false });

  const [
    pendingAdsCount,
    openReportsCount,
    approvedAdsCount,
    usersCount,
    orgsCount,
    brandsCount,
  ] = await Promise.all([
    prisma.ad.count({ where: { status: "PENDING" } }),
    prisma.report.count(),
    prisma.ad.count({ where: { status: "APPROVED" } }),
    prisma.user.count(),
    prisma.organization.count(),
    prisma.brand.count(),
  ]);

  return json({
    user,
    counts: {
      pendingAds: pendingAdsCount,
      openReports: openReportsCount,
      approvedAds: approvedAdsCount,
      users: usersCount,
      orgs: orgsCount,
      brands: brandsCount,
    },
  });
}

export default function AdminOverviewRoute() {
  const { user, counts } = useLoaderData<typeof loader>();
  const isAdmin = user.role === "ADMIN";

  return (
    <div className="admin-page-container">
      <AdminNav currentRole={user.role} />

      <div className="admin-overview-header" style={{ margin: "2rem 0 1.5rem" }}>
        <h1>Administration Overview</h1>
        <p style={{ color: "var(--text-muted)" }}>
          Signed in as <strong>{user.email}</strong> ({user.role})
        </p>
      </div>

      <div className="admin-stats-grid">
        <Link to="/admin/review" className="admin-stat-card">
          <div className="stat-label">Pending Review</div>
          <div className="stat-value" style={{ color: counts.pendingAds > 0 ? "var(--warning)" : "inherit" }}>
            {counts.pendingAds}
          </div>
          <div className="stat-hint">Submissions awaiting review →</div>
        </Link>

        <Link to="/admin/reports" className="admin-stat-card">
          <div className="stat-label">Open Reports</div>
          <div className="stat-value" style={{ color: counts.openReports > 0 ? "var(--error)" : "inherit" }}>
            {counts.openReports}
          </div>
          <div className="stat-hint">Takedown requests →</div>
        </Link>

        <Link to="/admin/ads" className="admin-stat-card">
          <div className="stat-label">Approved Campaigns</div>
          <div className="stat-value">{counts.approvedAds}</div>
          <div className="stat-hint">Live archive campaigns →</div>
        </Link>

        {isAdmin && (
          <Link to="/admin/users" className="admin-stat-card">
            <div className="stat-label">Registered Users</div>
            <div className="stat-value">{counts.users}</div>
            <div className="stat-hint">Manage accounts and roles →</div>
          </Link>
        )}

        {isAdmin && (
          <Link to="/admin/orgs" className="admin-stat-card">
            <div className="stat-label">Organizations</div>
            <div className="stat-value">{counts.orgs}</div>
            <div className="stat-hint">Agencies, brands & creators →</div>
          </Link>
        )}

        {isAdmin && (
          <Link to="/admin/brands" className="admin-stat-card">
            <div className="stat-label">Brands</div>
            <div className="stat-value">{counts.brands}</div>
            <div className="stat-hint">Brand catalogue & merge →</div>
          </Link>
        )}
      </div>

      <div style={{ marginTop: "2.5rem", padding: "1.5rem", background: "var(--bg-surface)", border: "1px solid var(--border-subtle)", borderRadius: "var(--radius-md)" }}>
        <h3 style={{ marginBottom: "1rem" }}>Quick Actions</h3>
        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
          <Link to="/admin/ads/new" className="btn btn-primary">
            + Add Campaign Directly
          </Link>
          <Link to="/admin/review" className="btn btn-secondary">
            Open Review Queue ({counts.pendingAds})
          </Link>
          {isAdmin && (
            <Link to="/admin/users" className="btn btn-secondary">
              Manage Users
            </Link>
          )}
          <Link to="/admin/audit" className="btn btn-secondary">
            View Audit Log
          </Link>
        </div>
      </div>
    </div>
  );
}

