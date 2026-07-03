import { isPlausibleLicenseId, verifyFacilityLicense } from "./licenseValidation";

describe("isPlausibleLicenseId", () => {
  test("accepts valid license ids", () => {
    expect(isPlausibleLicenseId("ABC-123")).toBe(true);
    expect(isPlausibleLicenseId("MI/2026-0001")).toBe(true);
  });

  test("rejects invalid license ids", () => {
    expect(isPlausibleLicenseId("")).toBe(false);
    expect(isPlausibleLicenseId("   ")).toBe(false);
    expect(isPlausibleLicenseId("license id with spaces")).toBe(false);
    expect(isPlausibleLicenseId("DROP TABLE;")).toBe(false);
  });
});

describe("verifyFacilityLicense", () => {
  const originalFetch = global.fetch;
  const originalApiBase = process.env.NEXT_PUBLIC_API_BASE_URL;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_API_BASE_URL = "http://test-api:4000";
  });

  afterEach(() => {
    jest.restoreAllMocks();
    global.fetch = originalFetch;
    process.env.NEXT_PUBLIC_API_BASE_URL = originalApiBase;
  });

  test("returns false without calling fetch for implausible ids", async () => {
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy as unknown as typeof fetch;

    const result = await verifyFacilityLicense("bad id");

    expect(result).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test("returns true when backend responds with ok", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
    }) as unknown as typeof fetch;

    const result = await verifyFacilityLicense("ABC-123");

    expect(result).toBe(true);
    expect(global.fetch).toHaveBeenCalledWith(
      "http://test-api:4000/api/auth/verify-license",
      expect.objectContaining({
        method: "POST",
      }),
    );
  });

  test("returns false when backend responds with non-ok status", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
    }) as unknown as typeof fetch;

    const result = await verifyFacilityLicense("ABC-123");

    expect(result).toBe(false);
  });

  test("returns false when fetch throws", async () => {
    global.fetch = jest
      .fn()
      .mockRejectedValue(new Error("network down")) as unknown as typeof fetch;

    const result = await verifyFacilityLicense("ABC-123");

    expect(result).toBe(false);
  });
});
