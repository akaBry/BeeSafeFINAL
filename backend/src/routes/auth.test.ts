jest.mock("../db", () => ({
  pool: {
    query: jest.fn(),
  },
}));

jest.mock("bcrypt", () => ({
  genSalt: jest.fn(),
  hash: jest.fn(),
  compare: jest.fn(),
}));

jest.mock("jsonwebtoken", () => ({
  sign: jest.fn(),
  verify: jest.fn(),
}));

jest.mock("../utils/adminVerificationEmail", () => ({
  sendAdminVerificationEmail: jest.fn(),
}));

jest.mock("../utils/passwordResetEmail", () => ({
  sendPasswordResetEmail: jest.fn(),
}));

jest.mock("../utils/sms", () => ({
  normalizePhoneForSms: jest.fn(),
  sendSms: jest.fn(),
}));

import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { pool } from "../db";
import { sendAdminVerificationEmail } from "../utils/adminVerificationEmail";
import authRouter from "./auth";

const mockedPoolQuery = pool.query as jest.Mock;
const mockedBcryptCompare = bcrypt.compare as jest.Mock;
const mockedBcryptGenSalt = bcrypt.genSalt as jest.Mock;
const mockedBcryptHash = bcrypt.hash as jest.Mock;
const mockedJwtSign = jwt.sign as jest.Mock;
const mockedSendAdminVerificationEmail = sendAdminVerificationEmail as jest.Mock;

// shared response mock for route handler tests
function createRes() {
  return {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
    cookie: jest.fn().mockReturnThis(),
  };
}

// pick one handler from auth router by path and method
function getRouteHandler(path: string, method: "post" | "get" | "patch") {
  const routeLayer = (authRouter as any).stack.find(
    (layer: any) =>
      layer.route?.path === path && layer.route?.methods?.[method] === true,
  );
  if (!routeLayer) throw new Error(`Route ${method.toUpperCase()} ${path} not found`);
  return routeLayer.route.stack[0].handle;
}

describe("auth routes", () => {
  beforeEach(() => {
    // reset env and mocks so each test is clean
    jest.resetAllMocks();
    process.env.JWT_ACCESS_SECRET = "test-secret";
    process.env.APP_BASE_URL = "http://localhost:3000";
  });

  test("POST /register returns 400 when required fields are missing", async () => {
    const handler = getRouteHandler("/register", "post");
    const req: any = { body: {} };
    const res = createRes();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: "All fields are required" });
    expect(mockedPoolQuery).not.toHaveBeenCalled();
  });

  test("POST /register returns 400 when password policy fails", async () => {
    const handler = getRouteHandler("/register", "post");
    const req: any = {
      body: {
        facilityName: "Bee Rehab",
        licenseId: "LIC-123",
        firstName: "Mary",
        lastName: "Jabro",
        email: "mary@example.com",
        password: "weak",
      },
    };
    const res = createRes();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: "Password does not meet requirements.",
      }),
    );
    expect(mockedPoolQuery).not.toHaveBeenCalled();
  });

  test("POST /login returns 401 when user is not found", async () => {
    const handler = getRouteHandler("/login", "post");
    mockedPoolQuery.mockResolvedValueOnce({ rows: [] });
    const req: any = { body: { email: "none@example.com", password: "Test123*" } };
    const res = createRes();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "Invalid credentials" });
  });

  test("POST /login returns 403 when email is unverified", async () => {
    const handler = getRouteHandler("/login", "post");
    mockedPoolQuery.mockResolvedValueOnce({
      rows: [
        {
          id: "staff-1",
          facility_id: "facility-1",
          email: "admin@beerehab.com",
          role: "ADMIN",
          password_hash: "hash",
          email_verified_at: null,
          must_change_password: false,
        },
      ],
    });
    const req: any = { body: { email: "admin@beerehab.com", password: "Test123*" } };
    const res = createRes();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      error: "Please verify your email before signing in",
    });
  });

  test("POST /login sets cookie and returns ok for valid credentials", async () => {
    const handler = getRouteHandler("/login", "post");
    mockedPoolQuery.mockResolvedValueOnce({
      rows: [
        {
          id: "staff-1",
          facility_id: "facility-1",
          email: "admin@beerehab.com",
          role: "ADMIN",
          password_hash: "hash",
          email_verified_at: "2026-01-01T00:00:00.000Z",
          must_change_password: true,
        },
      ],
    });
    mockedBcryptCompare.mockResolvedValueOnce(true);
    mockedJwtSign.mockReturnValueOnce("signed-token");
    const req: any = { body: { email: "admin@beerehab.com", password: "Test123*" } };
    const res = createRes();

    await handler(req, res);

    expect(res.cookie).toHaveBeenCalledWith(
      "access_token",
      "signed-token",
      expect.objectContaining({ httpOnly: true }),
    );
    expect(res.json).toHaveBeenCalledWith({
      ok: true,
      requires_password_change: true,
    });
  });

  test("POST /register returns 201 for valid payload", async () => {
    const handler = getRouteHandler("/register", "post");
    mockedPoolQuery
      .mockResolvedValueOnce({ rows: [] }) // existing email check
      .mockResolvedValueOnce({ rows: [{ id: "facility-1" }] }) // facility insert
      .mockResolvedValueOnce({
        rows: [
          {
            id: "staff-1",
            role: "ADMIN",
            facility_id: "facility-1",
            email: "admin@beerehab.com",
            first_name: "Admin",
            last_name: "User",
          },
        ],
      });
    mockedBcryptGenSalt.mockResolvedValueOnce("salt");
    mockedBcryptHash.mockResolvedValueOnce("hash");
    mockedJwtSign.mockReturnValueOnce("verification-token");
    mockedSendAdminVerificationEmail.mockResolvedValueOnce({ sent: true });

    const req: any = {
      body: {
        facilityName: "Bee Rehab",
        licenseId: "LIC-123",
        firstName: "Admin",
        lastName: "User",
        email: "admin@beerehab.com",
        password: "Test123*",
      },
    };
    const res = createRes();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        ok: true,
        verification_email_sent: true,
      }),
    );
  });
});
