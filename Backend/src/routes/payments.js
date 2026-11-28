import { Router } from "express";
import { createHmac, timingSafeEqual } from "node:crypto";
import Razorpay from "razorpay";
import { database as db } from "../db/database.js";

export const paymentsRouter = Router();

paymentsRouter.post("/razorpay/orders", async (req, res, next) => {
  try {
    const { amount, currency = "INR", bookingId } = req.body ?? {};
    if (!Number.isSafeInteger(amount) || amount < 100 || typeof bookingId !== "string" || !bookingId.trim()) {
      return res.status(400).json({ error: "A valid amount in paise and booking ID are required." });
    }
    if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
      return res.status(503).json({ error: "Razorpay is not configured. Add the keys to Backend/.env." });
    }

    const existingBooking = db.prepare("SELECT id FROM bookings WHERE id = ?").get(bookingId);
    if (!existingBooking) {
      db.prepare(`INSERT INTO bookings (id, booking_type, details_json) VALUES (?, 'cab', '{}')`).run(bookingId);
    }

    const razorpay = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET,
    });
    const order = await razorpay.orders.create({
      amount,
      currency,
      receipt: bookingId.slice(0, 40),
    });

    db.prepare(`INSERT INTO payment_orders (order_id, booking_id, amount, currency)
      VALUES (?, ?, ?, ?)`)
      .run(order.id, bookingId, amount, currency);

    return res.status(201).json({ orderId: order.id, amount: order.amount, currency: order.currency, keyId: process.env.RAZORPAY_KEY_ID });
  } catch (error) {
    return next(error);
  }
});

paymentsRouter.post("/razorpay/verify", (req, res) => {
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body ?? {};
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret) return res.status(503).json({ error: "Razorpay is not configured." });
  if (typeof orderId !== "string" || typeof paymentId !== "string" || typeof signature !== "string") {
    return res.status(400).json({ error: "Payment verification details are incomplete." });
  }

  const order = db.prepare("SELECT order_id FROM payment_orders WHERE order_id = ?").get(orderId);
  if (!order) return res.status(404).json({ error: "Payment order not found." });

  const expected = createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest();
  let supplied;
  try {
    supplied = Buffer.from(signature, "hex");
  } catch {
    return res.status(400).json({ error: "Invalid payment signature." });
  }
  if (supplied.length !== expected.length || !timingSafeEqual(expected, supplied)) {
    return res.status(400).json({ error: "Payment signature is invalid." });
  }

  db.prepare("UPDATE payment_orders SET status = 'paid', payment_id = ? WHERE order_id = ?").run(paymentId, orderId);
  db.prepare(`UPDATE bookings SET status = 'confirmed', updated_at = datetime('now')
    WHERE id = (SELECT booking_id FROM payment_orders WHERE order_id = ?)`)
    .run(orderId);
  res.json({ verified: true, orderId, paymentId });
});
