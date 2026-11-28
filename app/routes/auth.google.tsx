import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { redirect } from "@remix-run/node";
import {
  generateOAuthState,
  getGoogleOAuthUrl,
  googleStateCookie,
} from "~/utils/google.server";

function getCallbackUri(request: Request): string {
  const url = new URL(request.url);
  return `${url.origin}/auth/google/callback`;
}

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const redirectTo = url.searchParams.get("redirectTo") || "/";

  const rawState = generateOAuthState();
  const statePayload = JSON.stringify({ state: rawState, redirectTo });
  const callbackUri = getCallbackUri(request);

  try {
    const googleUrl = getGoogleOAuthUrl(statePayload, callbackUri);

    return redirect(googleUrl, {
      headers: {
        "Set-Cookie": await googleStateCookie.serialize(rawState),
      },
    });
  } catch (err: any) {
    console.error("[Google OAuth] Init error:", err.message);
    const params = new URLSearchParams({
      error: "google_config_missing",
      message: err.message || "Google OAuth is not configured on this server.",
    });
    return redirect(`/login?${params.toString()}`);
  }
}

export async function action({ request }: ActionFunctionArgs) {
  return loader({ request, params: {}, context: {} as any });
}
