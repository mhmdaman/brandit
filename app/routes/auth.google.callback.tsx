import type { LoaderFunctionArgs } from "@remix-run/node";
import { redirect } from "@remix-run/node";
import { prisma } from "~/db.server";
import { createUserSession, safeRedirect } from "~/session.server";
import { getGoogleUser, googleStateCookie } from "~/utils/google.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const stateParam = url.searchParams.get("state");
  const errorParam = url.searchParams.get("error");

  // Clear the state cookie on any outcome
  const clearStateHeader = {
    "Set-Cookie": await googleStateCookie.serialize("", { maxAge: 0 }),
  };

  // User cancelled or Google reported an error
  if (errorParam || !code || !stateParam) {
    console.warn("[Google OAuth] Cancelled or missing code:", errorParam);
    return redirect("/login?error=google_cancelled", { headers: clearStateHeader });
  }

  // Parse state and verify CSRF token
  let parsedState: { state: string; redirectTo?: string };
  try {
    parsedState = JSON.parse(stateParam);
  } catch {
    return redirect("/login?error=invalid_state", { headers: clearStateHeader });
  }

  const cookieHeader = request.headers.get("Cookie");
  const savedState = await googleStateCookie.parse(cookieHeader);

  if (!savedState || savedState !== parsedState.state) {
    console.error("[Google OAuth] State CSRF mismatch:", { savedState, received: parsedState.state });
    return redirect("/login?error=state_mismatch", { headers: clearStateHeader });
  }

  const redirectUri = `${url.origin}/auth/google/callback`;

  try {
    const googleProfile = await getGoogleUser(code, redirectUri);
    const email = googleProfile.email.toLowerCase().trim();

    // 1. Look for existing user by googleId or email
    let user = await prisma.user.findFirst({
      where: {
        OR: [{ googleId: googleProfile.id }, { email }],
      },
      include: { org: true },
    });

    let isNewUser = false;

    if (!user) {
      // 2. Register new user automatically
      user = await prisma.user.create({
        data: {
          email,
          googleId: googleProfile.id,
          role: "USER",
        },
        include: { org: true },
      });
      isNewUser = true;
    } else if (!user.googleId) {
      // 3. Link Google ID if user previously registered with email/password
      user = await prisma.user.update({
        where: { id: user.id },
        data: { googleId: googleProfile.id },
        include: { org: true },
      });
    }

    // Suspended accounts cannot log in
    if (user.suspendedAt) {
      return redirect("/login?error=account_suspended", { headers: clearStateHeader });
    }

    // Determine target redirect destination
    let targetDestination: string;
    if (user.mustChangePassword) {
      targetDestination = "/account/password";
    } else if (isNewUser || !user.orgId) {
      // Send new users without an organization to onboarding
      targetDestination = "/onboarding";
    } else {
      targetDestination = safeRedirect(parsedState.redirectTo, "/");
    }

    return createUserSession(user.id, targetDestination);
  } catch (err: any) {
    console.error("[Google OAuth] Callback processing error:", err);
    return redirect(
      `/login?error=google_failed&message=${encodeURIComponent(err.message || "Failed to authenticate with Google.")}`,
      { headers: clearStateHeader }
    );
  }
}
