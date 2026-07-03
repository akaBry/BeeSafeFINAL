export type PasswordPolicyResult = {
  ok: boolean;
  reasons: string[];
};

export function validatePassword(password: unknown): PasswordPolicyResult {
  const reasons: string[] = [];

  if (typeof password !== "string") {
    return { ok: false, reasons: ["Password must be a string."] };
  }

  // Keep this aligned with frontend password hints so users get consistent guidance.
  if (password.length < 8) reasons.push("At least 8 characters");
  if (!/[A-Z]/.test(password)) reasons.push("1 uppercase letter");
  if (!/[a-z]/.test(password)) reasons.push("1 lowercase letter");
  if (!/\d/.test(password)) reasons.push("1 number");
  if (!/[^A-Za-z0-9]/.test(password)) reasons.push("1 special character");

  return { ok: reasons.length === 0, reasons };
}
