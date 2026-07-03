import jwt from "jsonwebtoken";

export function requireAuth(req: any, res: any, next: any) {
  const token = req.cookies?.access_token;
  if (!token) return res.status(401).json({ error: "Unauthenticated" });

  try {
    req.user = jwt.verify(token, process.env.JWT_ACCESS_SECRET!);
    next();
  } catch {
    return res.status(401).json({ error: "Invalid/expired token" });
  }
}
