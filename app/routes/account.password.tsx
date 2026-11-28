import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { Form, Link, useActionData, useLoaderData, useNavigation } from "@remix-run/react";
import { prisma } from "~/db.server";
import { requireUser } from "~/session.server";
import { hashPassword, verifyPassword } from "~/utils/password.server";

export const meta: MetaFunction = () => {
  return [
    { title: "Change Password — Brandit" },
    { name: "description", content: "Update your Brandit account password." },
  ];
};

export async function loader({ request }: LoaderFunctionArgs) {
  const user = await requireUser(request);
  const dbUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: { passwordHash: true },
  });

  return json({
    mustChangePassword: user.mustChangePassword,
    hasPassword: Boolean(dbUser?.passwordHash),
    email: user.email,
  });
}

interface ActionData {
  fieldErrors?: {
    currentPassword?: string;
    newPassword?: string;
    confirmPassword?: string;
  };
  formError?: string;
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method.toUpperCase() !== "POST") {
    return json<ActionData>({ formError: "Method not allowed" }, { status: 405 });
  }

  const user = await requireUser(request);
  const formData = await request.formData();

  const currentPassword = (formData.get("currentPassword") as string) || "";
  const newPassword = (formData.get("newPassword") as string) || "";
  const confirmPassword = (formData.get("confirmPassword") as string) || "";

  const fieldErrors: ActionData["fieldErrors"] = {};

  const dbUser = await prisma.user.findUnique({ where: { id: user.id }, select: { passwordHash: true } });

  // If user has a password set and was not forced to change password, current password is required
  if (!user.mustChangePassword && dbUser?.passwordHash) {
    if (!currentPassword) {
      fieldErrors.currentPassword = "Current password is required.";
    } else {
      const isValid = await verifyPassword(currentPassword, dbUser.passwordHash);
      if (!isValid) {
        fieldErrors.currentPassword = "Incorrect current password.";
      }
    }
  }

  // Validate new password
  if (!newPassword || newPassword.length < 8) {
    fieldErrors.newPassword = "New password must be at least 8 characters.";
  } else if (newPassword.length > 100) {
    fieldErrors.newPassword = "New password cannot exceed 100 characters.";
  }

  if (newPassword !== confirmPassword) {
    fieldErrors.confirmPassword = "Passwords do not match.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return json<ActionData>({ fieldErrors }, { status: 400 });
  }

  const newHash = await hashPassword(newPassword);

  await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash: newHash,
      mustChangePassword: false,
    },
  });

  // Redirect to appropriate landing
  if (user.role === "ADMIN" || user.role === "EDITOR") {
    return redirect("/admin");
  }
  return redirect("/dashboard");
}

export default function AccountPasswordRoute() {
  const { mustChangePassword, hasPassword, email } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  const title = mustChangePassword
    ? "Set New Password"
    : hasPassword
    ? "Change Password"
    : "Set Password";

  return (
    <div className="auth-container">
      <div className="auth-card">
        <div className="auth-header">
          <span className="brand-dot" style={{ margin: "0 auto 0.75rem" }} />
          <h1>{title}</h1>
          <p>
            {mustChangePassword
              ? "Your administrator has assigned a temporary password. Please set a new password to continue."
              : hasPassword
              ? `Update your password for ${email}.`
              : `Create a password for ${email} to allow signing in with both Google and email.`}
          </p>
        </div>

        {mustChangePassword && (
          <div className="alert-banner alert-warning" role="alert" style={{ marginBottom: "1.25rem" }}>
            🔒 Password change required before accessing other pages.
          </div>
        )}

        {actionData?.formError && (
          <div className="alert-banner alert-error" role="alert" style={{ marginBottom: "1.25rem" }}>
            {actionData.formError}
          </div>
        )}

        <Form method="post" noValidate>
          {!mustChangePassword && hasPassword && (
            <div className="form-group">
              <label htmlFor="currentPassword">
                Current Password <span className="req-star">*</span>
              </label>
              <input
                id="currentPassword"
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                required
                className={actionData?.fieldErrors?.currentPassword ? "input-error" : ""}
              />
              {actionData?.fieldErrors?.currentPassword && (
                <span className="form-error-msg">{actionData.fieldErrors.currentPassword}</span>
              )}
            </div>
          )}

          <div className="form-group">
            <label htmlFor="newPassword">
              New Password <span className="req-star">*</span>
            </label>
            <input
              id="newPassword"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              placeholder="At least 8 characters"
              className={actionData?.fieldErrors?.newPassword ? "input-error" : ""}
            />
            {actionData?.fieldErrors?.newPassword && (
              <span className="form-error-msg">{actionData.fieldErrors.newPassword}</span>
            )}
          </div>

          <div className="form-group">
            <label htmlFor="confirmPassword">
              Confirm New Password <span className="req-star">*</span>
            </label>
            <input
              id="confirmPassword"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              placeholder="Re-enter your new password"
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
            style={{ marginTop: "1rem" }}
          >
            {isSubmitting ? "Updating Password..." : "Update Password"}
          </button>

          {!mustChangePassword && (
            <div style={{ textAlign: "center", marginTop: "1rem" }}>
              <Link to="/dashboard" className="form-link" style={{ fontSize: "0.875rem" }}>
                Cancel and return
              </Link>
            </div>
          )}
        </Form>
      </div>
    </div>
  );
}

