import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { Form, Link, useActionData, useNavigation, useSearchParams } from "@remix-run/react";
import { prisma } from "~/db.server";
import { createUserSession, getUser, safeRedirect } from "~/session.server";
import { verifyPassword } from "~/utils/password.server";
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
  getClientIp,
  recordFailedLogin,
} from "~/utils/rateLimit.server";

export const meta: MetaFunction = () => {
  return [
    { title: "Sign In — Brandit" },
    { name: "description", content: "Sign in to manage and submit your campaigns on Brandit." },
  ];
};

export async function loader({ request }: LoaderFunctionArgs) {
  const user = await getUser(request);
  const url = new URL(request.url);
  const redirectTo = safeRedirect(url.searchParams.get("redirectTo"), "/");

  if (user) {
    return redirect(redirectTo);
  }

  return json({});
}

interface ActionData {
  fieldErrors?: {
    email?: string;
    password?: string;
  };
  formError?: string;
  fields?: {
    email?: string;
  };
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method.toUpperCase() !== "POST") {
    return json<ActionData>({ formError: "Method not allowed" }, { status: 405 });
  }

  const formData = await request.formData();
  const rawEmail = formData.get("email");
  const rawPassword = formData.get("password");
  const rawRedirectTo = formData.get("redirectTo");

  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
  const password = typeof rawPassword === "string" ? rawPassword : "";
  const redirectTo = safeRedirect(rawRedirectTo, "/");

  const fieldErrors: ActionData["fieldErrors"] = {};

  if (!email) {
    fieldErrors.email = "Email is required.";
  }
  if (!password) {
    fieldErrors.password = "Password is required.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return json<ActionData>({ fieldErrors, fields: { email } }, { status: 400 });
  }

  const clientIp = getClientIp(request);

  // Check rate limit for this IP + email
  if (await checkLoginRateLimit(clientIp, email)) {
    return json<ActionData>(
      {
        formError: "Too many failed login attempts. Please wait 15 minutes before trying again.",
        fields: { email },
      },
      { status: 429 }
    );
  }

  // Find user by normalized email with lean projection
  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      passwordHash: true,
      suspendedAt: true,
      mustChangePassword: true,
    },
  });

  // Verify password with timing safe check and generic error message
  if (user && !user.passwordHash) {
    return json<ActionData>(
      {
        formError: "This account was created using Google. Please click 'Continue with Google' to sign in.",
        fields: { email },
      },
      { status: 400 }
    );
  }

  const isValid = user && user.passwordHash ? await verifyPassword(password, user.passwordHash) : false;

  if (!user || !isValid) {
    await recordFailedLogin(clientIp, email);
    return json<ActionData>(
      {
        formError: "Invalid email or password.",
        fields: { email },
      },
      { status: 400 }
    );
  }

  // Suspended users cannot log in
  if (user.suspendedAt) {
    return json<ActionData>(
      {
        formError: "Account unavailable",
        fields: { email },
      },
      { status: 403 }
    );
  }

  // Clear failed attempt counter on successful login
  await clearLoginRateLimit(clientIp, email);

  const targetRedirect = user.mustChangePassword ? "/account/password" : redirectTo;
  return createUserSession(user.id, targetRedirect);
}

function GoogleIcon() {
  return (
    <svg className="btn-google-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.8-2.4 3.65v3h3.88c2.27-2.09 3.66-5.17 3.66-9.09z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.1C3.28 21.43 7.34 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.32c-.25-.72-.38-1.49-.38-2.32s.13-1.6.38-2.32V6.58H1.25C.45 8.17 0 9.99 0 12s.45 3.83 1.25 5.42l4.03-3.1z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.34 0 3.28 2.57 1.25 6.58l4.03 3.1c.95-2.83 3.6-4.93 6.72-4.93z"
      />
    </svg>
  );
}

function getOAuthErrorMessage(params: URLSearchParams): string | null {
  const error = params.get("error");
  if (!error) return null;
  switch (error) {
    case "google_config_missing":
      return "Google Sign-In is not configured on this server. Please contact an administrator.";
    case "account_suspended":
      return "Your account has been suspended. Please contact support.";
    case "google_cancelled":
      return "Google sign-in was cancelled.";
    case "state_mismatch":
    case "invalid_state":
      return "Security verification failed during Google sign-in. Please try again.";
    case "google_failed":
      return params.get("message") || "Failed to sign in with Google. Please try again.";
    default:
      return "An error occurred during authentication.";
  }
}

export default function LoginRoute() {
  const actionData = useActionData<typeof action>();
  const [searchParams] = useSearchParams();
  const redirectTo = searchParams.get("redirectTo") || "/";
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";
  const oauthError = getOAuthErrorMessage(searchParams);
  const errorMessage = actionData?.formError || oauthError;

  return (
    <div className="auth-container">
      <div className="auth-card">
        <div className="auth-header">
          <span className="brand-dot" style={{ margin: "0 auto 0.75rem" }} />
          <h1>Welcome back</h1>
          <p>Sign in to your Brandit account.</p>
        </div>

        {errorMessage && (
          <div className="alert-banner alert-error" role="alert" style={{ marginBottom: "1.25rem" }}>
            {errorMessage}
          </div>
        )}

        <a
          href={`/auth/google?redirectTo=${encodeURIComponent(redirectTo)}`}
          className="btn-google"
          aria-label="Continue with Google"
        >
          <GoogleIcon />
          <span>Continue with Google</span>
        </a>

        <div className="auth-divider">
          <span>or sign in with email</span>
        </div>

        <Form method="post" className="form-vertical" noValidate>
          <input type="hidden" name="redirectTo" value={redirectTo} />

          <div className="form-group">
            <label htmlFor="email">Email address</label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              defaultValue={actionData?.fields?.email || ""}
              className={actionData?.fieldErrors?.email ? "input-error" : ""}
            />
            {actionData?.fieldErrors?.email && (
              <span className="form-error-msg">{actionData.fieldErrors.email}</span>
            )}
          </div>

          <div className="form-group">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              className={actionData?.fieldErrors?.password ? "input-error" : ""}
            />
            {actionData?.fieldErrors?.password && (
              <span className="form-error-msg">{actionData.fieldErrors.password}</span>
            )}
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-block"
            disabled={isSubmitting}
          >
            {isSubmitting ? "Signing in..." : "Sign In"}
          </button>
        </Form>

        <div className="auth-footer">
          <p>
            Don&apos;t have an account? <Link to="/register">Create one</Link>
          </p>
        </div>
      </div>
    </div>
  );
}

