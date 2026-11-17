import type { MetaFunction } from "@remix-run/node";

export const meta: MetaFunction = () => [
  { title: "Terms of Service — Brandit" },
  { name: "robots", content: "noindex,follow" },
];

export default function TermsRoute() {
  return (
    <div className="form-container">
      <div className="form-card">
        <div className="form-card-header">
          <h1>Terms of Service</h1>
          <p style={{ color: "var(--color-warning, #f59e0b)", fontWeight: 600 }}>
            ⚠ REVIEW BEFORE LAUNCH — placeholder content below
          </p>
        </div>

        <div style={{ lineHeight: 1.75, color: "var(--color-text-secondary, #94a3b8)" }}>
          <h2 style={{ marginTop: "1.5rem" }}>1. Acceptance of Terms</h2>
          <p>
            By accessing or using Brandit ("the Service"), you agree to be bound by these Terms of
            Service. If you do not agree, please do not use the Service.
          </p>

          <h2 style={{ marginTop: "1.5rem" }}>2. Description of Service</h2>
          <p>
            Brandit is a curated gallery of advertising campaigns. We do not host the underlying
            media — all content remains on its original platform (YouTube, Vimeo, etc.).
          </p>

          <h2 style={{ marginTop: "1.5rem" }}>3. User Submissions</h2>
          <p>
            By submitting content you represent that you have the right to do so and that the
            submission does not infringe any third-party intellectual property rights. Brandit
            reserves the right to remove any submission at its discretion.
          </p>

          <h2 style={{ marginTop: "1.5rem" }}>4. Intellectual Property</h2>
          <p>
            All trademarks, service marks, and trade names referenced in the Service are the
            property of their respective owners. Brandit does not claim ownership of third-party
            creative works.
          </p>

          <h2 style={{ marginTop: "1.5rem" }}>5. Limitation of Liability</h2>
          <p>
            To the fullest extent permitted by law, Brandit shall not be liable for any indirect,
            incidental, special, consequential, or punitive damages arising from your use of the
            Service.
          </p>

          <h2 style={{ marginTop: "1.5rem" }}>6. Changes to Terms</h2>
          <p>
            We may update these terms at any time. Continued use of the Service after changes
            constitutes acceptance of the new terms.
          </p>

          <h2 style={{ marginTop: "1.5rem" }}>7. Contact</h2>
          <p>
            For questions about these terms, please use the contact information found on our{" "}
            <a href="/about">About</a> page.
          </p>

          <p style={{ marginTop: "2rem", fontSize: "0.875rem" }}>Last updated: [DATE — REVIEW BEFORE LAUNCH]</p>
        </div>
      </div>
    </div>
  );
}
