import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useRouteError,
} from "@remix-run/react";
import type { LinksFunction, LoaderFunctionArgs } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import stylesHref from "./styles.css?url";
import { Layout } from "./components/Layout";
import { getUser } from "./session.server";

export const links: LinksFunction = () => [
  { rel: "stylesheet", href: stylesHref },
  { rel: "preconnect", href: "https://fonts.googleapis.com" },
  {
    rel: "preconnect",
    href: "https://fonts.gstatic.com",
    crossOrigin: "anonymous",
  },
  {
    rel: "stylesheet",
    href: "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:ital,wght@0,400;0,500;0,600;0,700;0,800;1,400&family=Inter:wght@400;500;600&display=swap",
  },
];

export async function loader({ request }: LoaderFunctionArgs) {
  const user = await getUser(request);

  if (user?.mustChangePassword) {
    const url = new URL(request.url);
    if (url.pathname !== "/account/password" && url.pathname !== "/logout") {
      throw redirect("/account/password");
    }
  }

  return json({
    user: user
      ? {
          id: user.id,
          email: user.email,
          role: user.role,
          orgId: user.orgId,
          org: user.org
            ? {
                id: user.org.id,
                name: user.org.name,
                slug: user.org.slug,
                verified: user.org.verified,
              }
            : null,
        }
      : null,
  });
}

export function DocumentLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body>
        <Layout>{children}</Layout>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return (
    <DocumentLayout>
      <Outlet />
    </DocumentLayout>
  );
}

/** Generate a short request-scoped ID for server-side error logging. */
function generateRequestId() {
  return Math.random().toString(36).slice(2, 10).toUpperCase();
}

export function ErrorBoundary() {
  const error = useRouteError();
  const isProduction = typeof process !== "undefined" && process.env.NODE_ENV === "production";

  let status = 500;

  if (isRouteErrorResponse(error)) {
    status = error.status;

    // Log server errors (5xx) to stdout with a request ID
    if (status >= 500) {
      const requestId = generateRequestId();
      console.error(
        `[error] reqId=${requestId} status=${status} statusText=${error.statusText}`,
        isProduction ? "" : error.data
      );
    }

    if (status === 404) {
      return (
        <DocumentLayout>
          <div className="empty-state" style={{ maxWidth: "600px", margin: "4rem auto" }}>
            <h1 style={{ fontSize: "2.5rem", marginBottom: "1rem" }}>404</h1>
            <h2>Page Not Found</h2>
            <p style={{ marginTop: "0.75rem", marginBottom: "1.5rem" }}>
              The campaign, brand, or agency page you were looking for could not be found.
            </p>
            <form action="/search" method="get" style={{ marginBottom: "1.25rem", display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <input
                type="search"
                name="q"
                placeholder="Search campaigns, brands..."
                style={{ flex: "1 1 200px", padding: "0.5rem 0.75rem", borderRadius: "6px", border: "1px solid #334155", background: "#1e293b", color: "inherit" }}
                aria-label="Search Brandit"
              />
              <button type="submit" className="btn btn-primary">Search</button>
            </form>
            <a href="/" className="btn-external-link" style={{ textDecoration: "none" }}>
              ← Return Home
            </a>
          </div>
        </DocumentLayout>
      );
    }

    if (status === 403) {
      return (
        <DocumentLayout>
          <div className="empty-state" style={{ maxWidth: "600px", margin: "4rem auto" }}>
            <h1 style={{ fontSize: "2.5rem", marginBottom: "1rem" }}>403</h1>
            <h2>Access Denied</h2>
            <p style={{ marginTop: "0.75rem", marginBottom: "1.5rem" }}>
              You don&apos;t have permission to view this page.
            </p>
            <a href="/" className="btn-external-link" style={{ textDecoration: "none" }}>
              ← Return Home
            </a>
          </div>
        </DocumentLayout>
      );
    }

    // Other 4xx / 5xx route errors
    return (
      <DocumentLayout>
        <div className="empty-state" style={{ maxWidth: "600px", margin: "4rem auto" }}>
          <h1 style={{ fontSize: "2.5rem", marginBottom: "1rem" }}>{status}</h1>
          <h2>{error.statusText || "Something went wrong"}</h2>
          <p style={{ marginTop: "0.75rem", marginBottom: "1.5rem" }}>
            There was a problem loading this page. Please try again later.
          </p>
          <a href="/" className="btn-external-link" style={{ textDecoration: "none" }}>
            ← Return Home
          </a>
        </div>
      </DocumentLayout>
    );
  }

  // Unexpected (non-route) errors — 500
  const requestId = generateRequestId();
  if (error instanceof Error) {
    console.error(`[error] reqId=${requestId} uncaught:`, isProduction ? error.message : error);
  } else {
    console.error(`[error] reqId=${requestId} unknown error`);
  }

  return (
    <DocumentLayout>
      <div className="empty-state" style={{ maxWidth: "600px", margin: "4rem auto" }}>
        <h1 style={{ fontSize: "2.5rem", marginBottom: "1rem" }}>500</h1>
        <h2>Internal Server Error</h2>
        <p style={{ marginTop: "0.75rem", marginBottom: "1.5rem" }}>
          Something went wrong on our end. Please try again later.
          {!isProduction && error instanceof Error && (
            <><br /><code style={{ fontSize: "0.8rem", opacity: 0.7 }}>{error.message}</code></>
          )}
        </p>
        <a href="/" className="btn-external-link" style={{ textDecoration: "none" }}>
          ← Return Home
        </a>
      </div>
    </DocumentLayout>
  );
}
