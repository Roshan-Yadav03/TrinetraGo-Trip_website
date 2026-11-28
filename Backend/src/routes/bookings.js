import { Router } from "express";
import { randomUUID } from "node:crypto";
import { database as db } from "../db/database.js";
import { getSessionUser } from "./auth.js";

export const bookingsRouter = Router();

function serializeBooking(row) {
  return {
    id: row.id,
    type: row.booking_type,
    status: row.status,
    customerEmail: row.customer_email,
    customerMobile: row.customer_mobile,
    details: JSON.parse(row.details_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

bookingsRouter.get("/", (_req, res) => {
  const rows = db.prepare("SELECT * FROM bookings ORDER BY created_at DESC").all();
  res.json({
    bookings: rows.map((row) => {
      const { id, booking_type, status, created_at, updated_at } = row;
      const details = JSON.parse(row.details_json);
      return {
        id,
        type: booking_type,
        status,
        amount: details.fare?.totalPayable ?? details.totalPrice ?? null,
        createdAt: created_at,
        updatedAt: updated_at,
      };
    }),
  });
});

bookingsRouter.get("/mine", (req, res) => {
  const user = getSessionUser(req);
  if (!user) return res.status(401).json({ error: "Sign in to view your bookings." });
  const rows = db.prepare("SELECT * FROM bookings WHERE user_id = ? ORDER BY created_at DESC").all(user.id);
  return res.json({ bookings: rows.map(serializeBooking) });
});

bookingsRouter.get("/:id", (req, res) => {
  const row = db.prepare("SELECT * FROM bookings WHERE id = ?").get(req.params.id);
  if (!row) return res.status(404).json({ error: "Booking not found." });
  return res.json({ booking: serializeBooking(row) });
});

bookingsRouter.post("/", (req, res) => {
  const { id: requestedId, type, details, customerEmail = null, customerMobile = null } = req.body ?? {};
  if (typeof type !== "string" || !type.trim() || !details || typeof details !== "object" || Array.isArray(details)) {
    return res.status(400).json({ error: "Booking type and a details object are required." });
  }

  const id = typeof requestedId === "string" && requestedId.trim() ? requestedId.trim() : randomUUID();
  const existing = db.prepare("SELECT id, status, user_id FROM bookings WHERE id = ?").get(id);
  const user = getSessionUser(req);
  if (existing) {
    db.prepare(`UPDATE bookings SET booking_type = ?, customer_email = ?, customer_mobile = ?,
      details_json = ?, user_id = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(type.trim(), customerEmail, customerMobile, JSON.stringify(details), user?.id ?? existing.user_id ?? null, id);
  } else {
    db.prepare(`
      INSERT INTO bookings (id, user_id, booking_type, customer_email, customer_mobile, details_json)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, user?.id ?? null, type.trim(), customerEmail, customerMobile, JSON.stringify(details));
  }

  const row = db.prepare("SELECT * FROM bookings WHERE id = ?").get(id);
  return res.status(existing ? 200 : 201).json({ booking: serializeBooking(row) });
});

bookingsRouter.patch("/:id/status", (req, res) => {
  const { status } = req.body ?? {};
  if (typeof status !== "string" || !status.trim()) {
    return res.status(400).json({ error: "A booking status is required." });
  }

  const result = db.prepare("UPDATE bookings SET status = ?, updated_at = datetime('now') WHERE id = ?")
    .run(status.trim(), req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: "Booking not found." });
  const row = db.prepare("SELECT * FROM bookings WHERE id = ?").get(req.params.id);
  return res.json({ booking: serializeBooking(row) });
});
