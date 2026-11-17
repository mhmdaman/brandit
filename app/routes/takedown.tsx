import type { LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";

export const meta: MetaFunction = () => [
  { title: "Takedown / DMCA Request — Brandit" },
  { name: "robots", content: "noindex,follow" },
];

export async function loader({ request: _request }: LoaderFunctionArgs) {
  const contactEmail =
    process.env.CONTACT_EMAIL || "legal@example.com";
  return json({ contactEmail });
}

export default function TakedownRoute() {
  const { contactEmail } = useLoaderData<typeof loader>();

  return (
    <div className="form-container">
      <div className="form-card">
        <div className="form-card-header">
          <h1>Takedown / DMCA Request</h1>
          <p style={{ color: "var(--color-warning, #f59e0b)", fontWeight: 600 }}>
            ⚠ REVIEW BEFORE LAUNCH — placeholder content below
          </p>
        </div>

        <div style={{ lineHeight: 1.75, color: "var(--color-text-secondary, #94a3b8)" }}>
          <h2 style={{ marginTop: "1.5rem" }}>How to Request Removal</h2>
          <p>
            Brandit respects intellectual property rights. We do not host media files directly —
            all campaign content remains on its original platform (YouTube, Vimeo, etc.). However,
            we will remove a listing from our gallery promptly upon a valid request.
          </p>

          <h2 style={{ marginTop: "1.5rem" }}>To Request Removal</h2>
          <p>
            Send an email to{" "}
            <a href={`mailto:${contactEmail}`}>{contactEmail}</a> with the subject line{" "}
            <strong>Takedown Request</strong> and include:
          </p>
          <ol style={{ paddingLeft: "1.5rem", marginTop: "0.5rem" }}>
            <li>Your name and contact information.</li>
            <li>
              The URL of the Brandit listing you wish to have removed (e.g.{" "}
              <code>https://brandit.example.com/ads/[id]</code>).
            </li>
            <li>
              A description of the copyrighted work or other intellectual property you believe has
              been infringed, or a statement explaining why the listing should be removed.
            </li>
            <li>
              A statement that you have a good-faith belief that the use of the material is not
              authorised by the copyright owner, its agent, or applicable law.
            </li>
            <li>
              A statement that the information in your notice is accurate and, under penalty of
              perjury, that you are the copyright owner or authorised to act on their behalf.
            </li>
            <li>Your electronic or physical signature.</li>
          </ol>

          <h2 style={{ marginTop: "1.5rem" }}>Response Time</h2>
          <p>
            We aim to acknowledge takedown requests within 2 business days and to process valid
            requests within 5 business days. [REVIEW BEFORE LAUNCH]
          </p>

          <h2 style={{ marginTop: "1.5rem" }}>Counter-Notice</h2>
          <p>
            If you believe content was removed in error, you may submit a counter-notice to the
            same email address. [REVIEW BEFORE LAUNCH — add full counter-notice process]
          </p>

          <p style={{ marginTop: "2rem", fontSize: "0.875rem" }}>Last updated: [DATE — REVIEW BEFORE LAUNCH]</p>
        </div>
      </div>
    </div>
  );
}
