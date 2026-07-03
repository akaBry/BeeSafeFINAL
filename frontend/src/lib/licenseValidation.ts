/**
 * Shared license validation helpers used across client and server code paths.
 */
export function isPlausibleLicenseId(id: string): boolean {
  const v = id.trim();
  return v.length >= 1 && v.length <= 64 && /^[A-Za-z0-9\-\/]+$/.test(v);
}

/**
 * Verify a facility license by calling the backend API.
 * The authoritative validation remains server-side.
 */
export async function verifyFacilityLicense(
  licenseId: string,
): Promise<boolean> {
  const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";

  if (!isPlausibleLicenseId(licenseId)) {
    return false;
  }

  try {
    const res = await fetch(`${apiBase}/api/auth/verify-license`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ licenseId: licenseId.trim() }),
    });

    return res.ok;
  } catch {
    return false;
  }
}

