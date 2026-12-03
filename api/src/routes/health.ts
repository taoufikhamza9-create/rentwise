import { Router } from "express";
import { pool } from "../db";

export const healthRouter = Router();

// GET /health : prouve que l'API tourne ET qu'elle joint la base.
healthRouter.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", db: "ok" });
  } catch (err) {
    console.error("Health check: base injoignable", err);
    res.status(503).json({
      error: { code: "DB_UNAVAILABLE", message: "La base de données ne répond pas" },
    });
  }
});
