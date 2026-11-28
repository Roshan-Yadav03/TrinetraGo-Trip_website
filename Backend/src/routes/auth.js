import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { database as db } from "../db/database.js";

export const authRouter = Router();
const SESSION_DAYS = 30;
const COOKIE_NAME = "trinetra_session";

function hashToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

function setSessionCookie(res, token) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 24 * 60 * 60}${secure}`,
  );
}

export function getSessionUser(req) {
  const token = req.headers.cookie
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE_NAME}=`))
    ?.slice(COOKIE_NAME.length + 1);
  if (!token) return null;

  const session = db.prepare(`
    SELECT users.id, users.name, users.email, users.phone
    FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND julianday(sessions.expires_at) > julianday('now')
  `).get(hashToken(decodeURIComponent(token)));
  return session ?? null;
}

function startSession(userId, res) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
    .run(hashToken(token), userId, expiresAt);
  setSessionCookie(res, token);
}

function safeUser(row) {
  return { id: row.id, name: row.name, email: row.email, phone: row.phone };
}

authRouter.post("/signup", (req, res) => {
  const { name, email, phone, password } = req.body ?? {};
  const normalizedName = typeof name === "string" ? name.trim() : "";
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  const normalizedPhone = typeof phone === "string" ? phone.replace(/\D/g, "") : "";

  if (normalizedName.length < 2) return res.status(400).json({ error: "Enter your name." });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return res.status(400).json({ error: "Enter a valid email address." });
  }
  if (!/^\d{10}$/.test(normalizedPhone)) return res.status(400).json({ error: "Enter a valid 10-digit phone number." });
  if (typeof password !== "string" || password.length < 8) {
    return res.status(400).json({ error: "Password must contain at least 8 characters." });
  }
  if (db.prepare("SELECT id FROM users WHERE email = ? OR phone = ?").get(normalizedEmail, normalizedPhone)) {
    return res.status(409).json({ error: "An account already exists with that email or phone number." });
  }

  const id = randomUUID();
  const salt = randomBytes(16).toString("hex");
  const passwordHash = scryptSync(password, salt, 64).toString("hex");
  db.prepare(`INSERT INTO users (id, name, email, phone, password_salt, password_hash)
    VALUES (?, ?, ?, ?, ?, ?)`)
    .run(id, normalizedName, normalizedEmail, normalizedPhone, salt, passwordHash);

  const user = { id, name: normalizedName, email: normalizedEmail, phone: normalizedPhone };
  startSession(id, res);
  return res.status(201).json({ user });
});

authRouter.post("/login", (req, res) => {
  const { identifier, password } = req.body ?? {};
  if (typeof identifier !== "string" || typeof password !== "string") {
    return res.status(400).json({ error: "Enter your email or phone number and password." });
  }

  const normalizedIdentifier = identifier.trim().toLowerCase();
  const normalizedPhone = normalizedIdentifier.replace(/\D/g, "");
  const user = db.prepare("SELECT * FROM users WHERE email = ? OR phone = ?")
    .get(normalizedIdentifier, normalizedPhone);
  if (!user) return res.status(401).json({ error: "Email/phone or password is incorrect." });

  const suppliedHash = scryptSync(password, user.password_salt, 64);
  const storedHash = Buffer.from(user.password_hash, "hex");
  if (suppliedHash.length !== storedHash.length || !timingSafeEqual(suppliedHash, storedHash)) {
    return res.status(401).json({ error: "Email/phone or password is incorrect." });
  }

  startSession(user.id, res);
  return res.json({ user: safeUser(user) });
});

authRouter.get("/me", (req, res) => {
  const user = getSessionUser(req);
  if (!user) return res.status(401).json({ error: "You are not signed in." });
  return res.json({ user: safeUser(user) });
});

authRouter.post("/logout", (req, res) => {
  const token = req.headers.cookie
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE_NAME}=`))
    ?.slice(COOKIE_NAME.length + 1);
  if (token) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(decodeURIComponent(token)));
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`);
  return res.json({ success: true });
});
