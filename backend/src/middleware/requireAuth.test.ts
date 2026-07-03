import jwt from "jsonwebtoken";
import { requireAuth } from "./requireAuth";

jest.mock("jsonwebtoken", () => ({
  verify: jest.fn(),
}));

const mockedVerify = jwt.verify as jest.Mock;

function createRes() {
  return {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };
}

describe("requireAuth", () => {
  beforeEach(() => {
    process.env.JWT_ACCESS_SECRET = "test-secret";
    mockedVerify.mockReset();
  });

  test("returns 401 when token is missing", () => {
    const req: any = { cookies: {} };
    const res = createRes();
    const next = jest.fn();

    requireAuth(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "Unauthenticated" });
    expect(next).not.toHaveBeenCalled();
  });

  test("sets req.user and calls next when token is valid", () => {
    const req: any = { cookies: { access_token: "token-123" } };
    const res = createRes();
    const next = jest.fn();
    const decoded = { sub: "staff-1", role: "ADMIN" };
    mockedVerify.mockReturnValue(decoded);

    requireAuth(req, res, next);

    expect(mockedVerify).toHaveBeenCalledWith("token-123", "test-secret");
    expect(req.user).toEqual(decoded);
    expect(next).toHaveBeenCalled();
  });

  test("returns 401 when token is invalid", () => {
    const req: any = { cookies: { access_token: "bad-token" } };
    const res = createRes();
    const next = jest.fn();
    mockedVerify.mockImplementation(() => {
      throw new Error("invalid");
    });

    requireAuth(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "Invalid/expired token" });
    expect(next).not.toHaveBeenCalled();
  });
});

