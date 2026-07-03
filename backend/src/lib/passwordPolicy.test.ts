import { validatePassword } from "./passwordPolicy";

describe("validatePassword", () => {
  test("accepts a strong password", () => {
    const result = validatePassword("Test123*");
    expect(result.ok).toBe(true);
    expect(result.reasons).toEqual([]);
  });

  test("rejects non-string values", () => {
    const result = validatePassword(42);
    expect(result.ok).toBe(false);
    expect(result.reasons).toEqual(["Password must be a string."]);
  });

  test("returns all missing policy reasons for weak passwords", () => {
    const result = validatePassword("abc");
    expect(result.ok).toBe(false);
    expect(result.reasons).toEqual(
      expect.arrayContaining([
        "At least 8 characters",
        "1 uppercase letter",
        "1 number",
        "1 special character",
      ]),
    );
  });
});

