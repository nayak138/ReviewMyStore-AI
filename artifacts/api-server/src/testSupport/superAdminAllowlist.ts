/**
 * Super Admin access is granted only by the SUPER_ADMIN_EMAILS allowlist.
 * A fixture that inserts a SUPER_ADMIN row without allowlisting its email is
 * demoted and suspended on its first authenticated request, so route tests
 * must allowlist their own disposable fixture emails. This changes only the
 * current test process's environment, never workspace secrets.
 */
export function allowlistSuperAdminEmailsForTest(...emails: string[]): () => void {
  const original = process.env.SUPER_ADMIN_EMAILS;
  const merged = new Set(
    (original ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
  for (const email of emails) merged.add(email.trim().toLowerCase());
  process.env.SUPER_ADMIN_EMAILS = [...merged].join(",");
  return () => {
    if (original === undefined) delete process.env.SUPER_ADMIN_EMAILS;
    else process.env.SUPER_ADMIN_EMAILS = original;
  };
}
