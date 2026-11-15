import { NavLink } from "@remix-run/react";
import type { UserRole } from "@prisma/client";

export function AdminNav({ currentRole }: { currentRole?: UserRole }) {
  const isAdmin = currentRole === "ADMIN";

  return (
    <nav className="admin-nav-bar" aria-label="Admin Navigation">
      <div className="admin-nav-inner">
        <NavLink
          to="/admin"
          end
          className={({ isActive }) => `admin-nav-item ${isActive ? "active" : ""}`}
        >
          Overview
        </NavLink>

        <NavLink
          to="/admin/review"
          className={({ isActive }) => `admin-nav-item ${isActive ? "active" : ""}`}
        >
          Review Queue
        </NavLink>

        <NavLink
          to="/admin/ads"
          end
          className={({ isActive }) => `admin-nav-item ${isActive ? "active" : ""}`}
        >
          All Campaigns
        </NavLink>

        <NavLink
          to="/admin/ads/new"
          className={({ isActive }) => `admin-nav-item ${isActive ? "active" : ""}`}
        >
          + Add Campaign
        </NavLink>

        {isAdmin && (
          <NavLink
            to="/admin/users"
            className={({ isActive }) => `admin-nav-item ${isActive ? "active" : ""}`}
          >
            Users
          </NavLink>
        )}

        {isAdmin && (
          <NavLink
            to="/admin/orgs"
            className={({ isActive }) => `admin-nav-item ${isActive ? "active" : ""}`}
          >
            Organizations
          </NavLink>
        )}

        {isAdmin && (
          <NavLink
            to="/admin/brands"
            className={({ isActive }) => `admin-nav-item ${isActive ? "active" : ""}`}
          >
            Brands
          </NavLink>
        )}

        <NavLink
          to="/admin/reports"
          className={({ isActive }) => `admin-nav-item ${isActive ? "active" : ""}`}
        >
          Reports
        </NavLink>

        <NavLink
          to="/admin/audit"
          className={({ isActive }) => `admin-nav-item ${isActive ? "active" : ""}`}
        >
          Audit Log
        </NavLink>
      </div>
    </nav>
  );
}

