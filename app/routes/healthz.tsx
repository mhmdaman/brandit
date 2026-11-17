import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { prisma } from "~/db.server";

export async function loader({ request: _request }: LoaderFunctionArgs) {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return json({ ok: true }, { status: 200 });
  } catch (e) {
    console.error("[healthz] DB check failed:", e);
    return json({ ok: false, error: "DB unavailable" }, { status: 503 });
  }
}
