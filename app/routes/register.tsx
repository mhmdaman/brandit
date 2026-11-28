import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { Form, Link, useActionData, useNavigation } from "@remix-run/react";
import { prisma } from "~/db.server";
import { createUserSession, getUser } from "~/session.server";
import { hashPassword } from "~/utils/password.server";
import { checkRegisterRateLimit, getClientIp } from "~/utils/rateLimit.server";

export const meta: MetaFunction = () => {
  return [
    { title: "Register — Brandit" },
    { name: "description", content: "Create an account on Brandit to submit and showcase ad campaigns." },
  ];
};

export async function loader({ request }: LoaderFunctionArgs) {
  const user = await getUser(request);
  if (user) {
    if (user.orgId) {
      return redirect("/dashboard");
    }
    return redirect("/onboarding");
  }
  return json({});
}

interface ActionData {
  fieldErrors?: {
    email?: string;
    password?: string;
    confirmPassword?: string;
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

  const clientIp = getClientIp(request);
  if (await checkRegisterRateLimit(clientIp)) {
    return json<ActionData>(
      {
        formError: "Too many registration attempts from this network. Please try again in an hour.",
      },
      { status: 429 }
    );
  }

  const formData = await request.formData();
  const rawEmail = formData.get("email");
  const rawPassword = formData.get("password");
  const rawConfirmPassword = formData.get("confirmPassword");

  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
  const password = typeof rawPassword === "string" ? rawPassword : "";
  const confirmPassword = typeof rawConfirmPassword === "string" ? rawConfirmPassword : "";

  const fieldErrors: ActionData["fieldErrors"] = {};

  // Email validation
  if (!email) {
    fieldErrors.email = "Email is required.";
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fieldErrors.email = "Please enter a valid email address.";
  }

  // Password validation
  if (!password) {
    fieldErrors.password = "Password is required.";
  } else if (password.length < 8) {
    fieldErrors.password = "Password must be at least 8 characters long.";
  }

  // Confirm password validation
  if (password !== confirmPassword) {
    fieldErrors.confirmPassword = "Passwords do not match.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return json<ActionData>({ fieldErrors, fields: { email } }, { status: 400 });
  }

  // Check for duplicate email
  const existingUser = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });

  if (existingUser) {
    return json<ActionData>(
      {
        fieldErrors: { email: "An account with this email address already exists." },
        fields: { email },
      },
      { status: 400 }
    );
  }

  // Create user with hashed password
  const passwordHash = await hashPassword(password);
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash,
      role: "USER",
    },
  });

  // Create session and send to onboarding
  return createUserSession(user.id, "/onboarding");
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

export default function RegisterRoute() {
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  return (
    <div className="auth-container">
      <div className="auth-card">
        <div className="auth-header">
          <span className="brand-dot" style={{ margin: "0 auto 0.75rem" }} />
          <h1>Create an account</h1>
          <p>Join Brandit to showcase your campaigns and creative work.</p>
        </div>

        {actionData?.formError && (
          <div className="alert-banner alert-error" role="alert" style={{ marginBottom: "1.25rem" }}>
            {actionData.formError}
          </div>
        )}

        <a href="/auth/google" className="btn-google" aria-label="Continue with Google">
          <GoogleIcon />
          <span>Continue with Google</span>
        </a>

        <div className="auth-divider">
          <span>or register with email</span>
        </div>

        <Form method="post" className="form-vertical" noValidate>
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
              autoComplete="new-password"
              required
              className={actionData?.fieldErrors?.password ? "input-error" : ""}
            />
            <span className="form-hint">At least 8 characters.</span>
            {actionData?.fieldErrors?.password && (
              <span className="form-error-msg">{actionData.fieldErrors.password}</span>
            )}
          </div>

          <div className="form-group">
            <label htmlFor="confirmPassword">Confirm password</label>
            <input
              id="confirmPassword"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              required
              className={actionData?.fieldErrors?.confirmPassword ? "input-error" : ""}
            />
            {actionData?.fieldErrors?.confirmPassword && (
              <span className="form-error-msg">{actionData.fieldErrors.confirmPassword}</span>
            )}
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-block"
            disabled={isSubmitting}
          >
            {isSubmitting ? "Creating account..." : "Create Account"}
          </button>
        </Form>

        <div className="auth-footer">
          <p>
            Already have an account? <Link to="/login">Sign in</Link>
          </p>
        </div>
      </div>
    </div>
  );
}

