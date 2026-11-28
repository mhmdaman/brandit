import { createCookie } from "@remix-run/node";
import crypto from "node:crypto";

const SESSION_SECRET = process.env.SESSION_SECRET || "default-session-secret-change-me";

export const googleStateCookie = createCookie("__brandit_g_state", {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
  maxAge: 60 * 10, // 10 minutes
  secrets: [SESSION_SECRET],
});

export function generateOAuthState(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function getGoogleOAuthUrl(state: string, redirectUri: string): string {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    throw new Error(
      "GOOGLE_CLIENT_ID is not configured in .env. Please set GOOGLE_CLIENT_ID to use Google Sign-In."
    );
  }

  const rootUrl = "https://accounts.google.com/o/oauth2/v2/auth";
  const params = new URLSearchParams({
    redirect_uri: redirectUri,
    client_id: clientId,
    access_type: "online",
    response_type: "code",
    prompt: "select_account",
    scope: "openid email profile",
    state,
  });

  return `${rootUrl}?${params.toString()}`;
}

export interface GoogleUserProfile {
  id: string; // sub
  email: string;
  verified_email: boolean;
  name?: string;
  picture?: string;
}

export async function getGoogleUser(
  code: string,
  redirectUri: string
): Promise<GoogleUserProfile> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error(
      "Google OAuth credentials (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET) are missing from .env."
    );
  }

  const tokenUrl = "https://oauth2.googleapis.com/token";
  const tokenParams = new URLSearchParams({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });

  const res = await fetch(tokenUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: tokenParams.toString(),
  });

  if (!res.ok) {
    const errorText = await res.text();
    console.error("[Google OAuth] Token exchange error:", errorText);
    throw new Error("Failed to exchange authorization code with Google.");
  }

  const tokenData = await res.json();
  const accessToken = tokenData.access_token;

  const profileRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!profileRes.ok) {
    throw new Error("Failed to fetch user profile from Google.");
  }

  const profile = await profileRes.json();

  if (!profile.email) {
    throw new Error("No verified email returned from Google account.");
  }

  return {
    id: profile.sub,
    email: profile.email.toLowerCase().trim(),
    verified_email: Boolean(profile.email_verified),
    name: profile.name,
    picture: profile.picture,
  };
}
