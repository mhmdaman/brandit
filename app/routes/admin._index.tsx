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
    <div className="admin-container">
      <AdminNav currentRole={user.role} />

      <div className="admin-overview-header">
        <h1>Administration Overview</h1>
        <p>
          Signed in as <strong>{user.email}</strong> ({user.role})
        </p>
      </div>

      <div className="admin-stats-grid">
        <Link to="/admin/review" className="admin-stat-card">
          <div className="admin-stat-label">Pending Review</div>
          <div
            className="admin-stat-value"
            style={{ color: counts.pendingAds > 0 ? "#f59e0b" : "inherit" }}
          >
            {counts.pendingAds}
          </div>
          <div className="admin-stat-hint">Submissions awaiting review →</div>
        </Link>

        <Link to="/admin/reports" className="admin-stat-card">
          <div className="admin-stat-label">Open Reports</div>
          <div
            className="admin-stat-value"
            style={{ color: counts.openReports > 0 ? "#ef4444" : "inherit" }}
          >
            {counts.openReports}
          </div>
          <div className="admin-stat-hint">Takedown requests →</div>
        </Link>

        <Link to="/admin/ads" className="admin-stat-card">
          <div className="admin-stat-label">Approved Campaigns</div>
          <div className="admin-stat-value">{counts.approvedAds}</div>
          <div className="admin-stat-hint">Live archive campaigns →</div>
        </Link>

        {isAdmin && (
          <Link to="/admin/users" className="admin-stat-card">
            <div className="admin-stat-label">Registered Users</div>
            <div className="admin-stat-value">{counts.users}</div>
            <div className="admin-stat-hint">Manage accounts and roles →</div>
          </Link>
        )}

        {isAdmin && (
          <Link to="/admin/orgs" className="admin-stat-card">
            <div className="admin-stat-label">Organizations</div>
            <div className="admin-stat-value">{counts.orgs}</div>
            <div className="admin-stat-hint">Agencies, brands & creators →</div>
          </Link>
        )}

        {isAdmin && (
          <Link to="/admin/brands" className="admin-stat-card">
            <div className="admin-stat-label">Brands</div>
            <div className="admin-stat-value">{counts.brands}</div>
            <div className="admin-stat-hint">Brand catalogue & merge →</div>
          </Link>
        )}
      </div>

      <div className="admin-quick-actions-card">
        <h3 className="quick-actions-title">Quick Actions</h3>
        <div className="quick-actions-row">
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

