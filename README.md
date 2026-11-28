# Brandit

A curated advertising campaign gallery showcasing creative work across global brands and agencies.

---

## Features

- **Multi-Source Campaign Showcase**: Supports video and media campaigns from YouTube, Instagram, TikTok, Facebook, Vimeo, and custom web links.
- **Privacy-First Embeds**: Lightweight click-to-load facades prevent external third-party tracking scripts and iframes from loading until user interaction.
- **Brand & Agency Directory**: Browse and discover campaigns indexed by brand, creative agency, year, country, and medium.
- **Fast Typo-Tolerant Search**: High-performance PostgreSQL search powered by `pg_trgm` similarity matching and live suggestion autocomplete.
- **Submission & Moderation Workflow**: Submissions route through an editorial moderation queue with approve, reject, and feature controls.
- **User Collections**: Authenticated users can save campaigns to a personal library with optimistic bookmarking.
- **Admin Suite**: Role-based access control (`USER`, `EDITOR`, `ADMIN`), account suspension, temporary password issuance, brand merging, and atomic audit logging.

---

## Tech Stack

- **Framework**: [Remix](https://remix.run) (Vite)
- **Language**: TypeScript
- **Database & ORM**: PostgreSQL & [Prisma](https://www.prisma.io)
- **Styling**: Vanilla CSS with custom properties & responsive grid design
- **Security**: Native Node.js `crypto` (`scrypt`, `timingSafeEqual`), signed HTTP-only cookies, and Content Security Policy

---

## Getting Started

### Prerequisites

- Node.js >= 20.0.0
- npm
- PostgreSQL database instance (or Supabase)

### 1. Installation

```bash
git clone <repository-url>
cd brandit
npm install
```

### 2. Environment Configuration

Create a `.env` file in the project root:

```env
# PostgreSQL connection strings
DATABASE_URL="postgresql://postgres:[PASSWORD]@[HOST]:6543/postgres?pgbouncer=true"
DIRECT_URL="postgresql://postgres:[PASSWORD]@[HOST]:5432/postgres"

# Session Security (minimum 32 characters)
SESSION_SECRET="your-cryptographically-secure-random-secret"

# Site Configuration
SITE_URL="http://localhost:5173"
CONTACT_EMAIL="contact@yourdomain.com"

# Admin Provisioning (used by seed script)
ADMIN_EMAIL="admin@brandit.test"
ADMIN_PASSWORD="your-secure-admin-password"
```

### 3. Database Setup

```bash
# Apply schema and search indexes
npm run db:migrate

# Seed initial brands, organizations, and default admin
npm run db:seed
```

### 4. Run Development Server

```bash
npm run dev
```

Open **[http://localhost:5173](http://localhost:5173)** in your browser.

---

## Production Deployment

### Build and Start

```bash
# Build client and SSR bundles
npm run build

# Start production server
npm start
```

### Production Migrations

Apply pending database migrations safely without dropping schemas:

```bash
npx prisma migrate deploy
```

### Creating the First Administrator

Provision or promote an admin using the CLI utility:

```bash
npx tsx scripts/create-admin.ts admin@yourdomain.com "YourSecurePassword123!"
```

### Health Check

Verify application and database status:

```bash
curl -i https://yourdomain.com/healthz
# Returns 200 OK: {"ok": true}
```

---

## Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start local Vite development server |
| `npm run build` | Build client and server bundles for production |
| `npm start` | Run production server |
| `npm run typecheck` | Run TypeScript compiler check |
| `npm run db:migrate` | Apply Prisma schema migrations |
| `npm run db:seed` | Seed database with initial data and admin account |
