import appointmentsRoutes from "./routes/appointments";
import dotenv from "dotenv";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { pool } from "./db";
import authRoutes from "./routes/auth";
import { requireAuth } from "./middleware/requireAuth";
import caregiverRoutes from "./routes/caregivers";
import patientRoutes from "./routes/patients";
import appointmentRoutes from "./routes/appointments";
import notificationRoutes from "./routes/notifications";
import reportsRoutes from "./routes/reports";


const app = express();
const PORT = process.env.PORT || 4000;

dotenv.config();


app.use(express.json());
app.use(cookieParser());

app.use(cors({
  origin: "http://localhost:3000",
  credentials: true,
}));
app.use("/api/reports", reportsRoutes);

// DB health check
(async () => {
  try {
    const res = await pool.query("SELECT 1");
    console.log("Connected to PostgreSQL:", res.rows[0]);
  } catch (err) {
    console.error("PostgreSQL connection failed", err);
    process.exit(1);
  }
})();

// routes
app.use("/api/auth", authRoutes);
app.use("/api/caregivers", caregiverRoutes);
app.use("/api/patients", patientRoutes);
app.use("/api", appointmentsRoutes);
app.use("/api", notificationRoutes);

app.get("/api/me", requireAuth, async (req: any, res) => {
  try {
    const authUser = req.user as { sub?: string; facility_id?: string };
    if (!authUser?.sub) {
      return res.status(401).json({ error: "Unauthenticated" });
    }

    const userResult = await pool.query(
      `
      SELECT
        id,
        role,
        facility_id,
        email,
        first_name,
        last_name,
        phone_e164,
        sms_opt_in
      FROM staff_accounts
      WHERE id = $1
      LIMIT 1
      `,
      [authUser.sub],
    );

    const user = userResult.rows[0] as
      | {
          id: string;
          role: "ADMIN" | "NURSE" | "CAREGIVER";
          facility_id: string;
          email: string;
          first_name: string | null;
          last_name: string | null;
          phone_e164: string | null;
          sms_opt_in: boolean;
        }
      | undefined;

    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    let facilityName: string | null = null;

    if (user.facility_id ?? authUser.facility_id) {
      const r = await pool.query(
        "SELECT facility_name FROM facilities WHERE id = $1 LIMIT 1",
        [user.facility_id ?? authUser.facility_id]
      );
      facilityName = r.rows[0]?.facility_name ?? null;
    }

    res.json({
      ok: true,
      user: {
        sub: user.id,
        role: user.role,
        facility_id: user.facility_id,
        email: user.email,
        first_name: user.first_name,
        last_name: user.last_name,
        phone_e164: user.phone_e164,
        sms_opt_in: user.sms_opt_in,
      },
      facility_name: facilityName,
    });
  } catch (err) {
    res.status(500).json({ error: "Failed to load current user" });
  }
});
app.get("/api/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true, db: "connected" });
  } catch (err) {
    res.status(500).json({ ok: false, db: "failed" });
  }
});


app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
