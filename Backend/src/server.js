import "dotenv/config";
import cors from "cors";
import express from "express";
import { database } from "./db/database.js";
import { bookingsRouter } from "./routes/bookings.js";
import { paymentsRouter } from "./routes/payments.js";
import { authRouter } from "./routes/auth.js";

const app = express();
const port = Number(process.env.PORT ?? 4000);

app.disable("x-powered-by");
app.use(cors({ origin: process.env.FRONTEND_ORIGIN ?? "http://localhost:3000" }));
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => {
  const connected = database.prepare("SELECT 1 AS connected").get().connected === 1;
  res.json({ status: "ok", database: connected ? "connected" : "disconnected" });
});
app.use("/api/bookings", bookingsRouter);
app.use("/api/auth", authRouter);
app.use("/api/payments", paymentsRouter);

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: "The backend could not complete the request." });
});

const server = app.listen(port, () => {
  console.log(`TrinetraGo backend listening on http://localhost:${port}`);
});

function shutdown() {
  server.close(() => {
    database.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
