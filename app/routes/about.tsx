import type { MetaFunction } from "@remix-run/node";

export const meta: MetaFunction = () => [
  { title: "About — Brandit" },
  { name: "description", content: "Learn about Brandit, a curated gallery of advertising campaigns." },
];

export default function AboutRoute() {
  return (
    <div className="form-container">
      <div className="form-card">
        <div className="form-card-header">
          <h1>About Brandit</h1>
          <p style={{ color: "var(--color-warning, #f59e0b)", fontWeight: 600 }}>
            ⚠ REVIEW BEFORE LAUNCH — placeholder content below
          </p>
        </div>

        <div style={{ lineHeight: 1.75, color: "var(--color-text-secondary, #94a3b8)" }}>
          <h2 style={{ marginTop: "1.5rem" }}>What is Brandit?</h2>
          <p>
            Brandit is a curated gallery celebrating the art of advertising. We archive award-winning
            campaigns, iconic brand moments, and outstanding student work — all in one place.
          </p>

          <h2 style={{ marginTop: "1.5rem" }}>Our Mission</h2>
          <p>
            [REVIEW BEFORE LAUNCH — add your mission statement here]
          </p>

          <h2 style={{ marginTop: "1.5rem" }}>How It Works</h2>
          <p>
            Registered agencies and advertising professionals can submit campaigns for review.
            Our editorial team curates submissions to maintain quality and authenticity. All media
            remains hosted on its original platform; Brandit never re-hosts third-party content.
          </p>

          <h2 style={{ marginTop: "1.5rem" }}>Contact</h2>
          <p>
            For general enquiries, copyright concerns, or takedown requests, please email us at{" "}
            <a href="mailto:legal@example.com">legal@example.com</a>. [REVIEW BEFORE LAUNCH]
          </p>

          <h2 style={{ marginTop: "1.5rem" }}>Legal</h2>
          <ul style={{ paddingLeft: "1.5rem" }}>
            <li><a href="/terms">Terms of Service</a></li>
            <li><a href="/privacy">Privacy Policy</a></li>
            <li><a href="/takedown">Takedown / DMCA</a></li>
          </ul>
        </div>
      </div>
    </div>
  );
}
