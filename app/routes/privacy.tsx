import type { MetaFunction } from "@remix-run/node";

export const meta: MetaFunction = () => [
  { title: "Privacy Policy — Brandit" },
  { name: "robots", content: "noindex,follow" },
];

export default function PrivacyRoute() {
  return (
    <div className="form-container">
      <div className="form-card">
        <div className="form-card-header">
          <h1>Privacy Policy</h1>
          <p style={{ color: "var(--color-warning, #f59e0b)", fontWeight: 600 }}>
            ⚠ REVIEW BEFORE LAUNCH — placeholder content below
          </p>
        </div>

        <div style={{ lineHeight: 1.75, color: "var(--color-text-secondary, #94a3b8)" }}>
          <h2 style={{ marginTop: "1.5rem" }}>1. Information We Collect</h2>
          <p>
            We collect information you provide directly (e.g. email address at registration),
            information generated through use of the Service (e.g. submitted campaigns), and
            standard server logs (IP address, browser type, referring URL).
          </p>

          <h2 style={{ marginTop: "1.5rem" }}>2. How We Use Information</h2>
          <p>
            We use collected information to operate and improve the Service, authenticate users,
            prevent abuse, and communicate with you about your account.
          </p>

          <h2 style={{ marginTop: "1.5rem" }}>3. Cookies</h2>
          <p>
            We use a session cookie solely for authentication. We do not use tracking or advertising
            cookies.
          </p>

          <h2 style={{ marginTop: "1.5rem" }}>4. Data Sharing</h2>
          <p>
            We do not sell, trade, or rent your personal information to third parties. We may share
            data with service providers strictly necessary to operate the Service (e.g. hosting).
          </p>

          <h2 style={{ marginTop: "1.5rem" }}>5. Data Retention</h2>
          <p>
            Account data is retained for as long as your account is active. You may request deletion
            by contacting us. Server logs are retained for [X] days. — REVIEW BEFORE LAUNCH
          </p>

          <h2 style={{ marginTop: "1.5rem" }}>6. Your Rights</h2>
          <p>
            Depending on your jurisdiction you may have rights to access, correct, or delete your
            personal data. Contact us to exercise these rights.
          </p>

          <h2 style={{ marginTop: "1.5rem" }}>7. Changes</h2>
          <p>
            We may update this policy. We will notify you of significant changes via email or a
            notice on the Service.
          </p>

          <p style={{ marginTop: "2rem", fontSize: "0.875rem" }}>Last updated: [DATE — REVIEW BEFORE LAUNCH]</p>
        </div>
      </div>
    </div>
  );
}
