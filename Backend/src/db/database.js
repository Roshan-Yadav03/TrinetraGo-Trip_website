import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import initSqlJs from "sql.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const configuredPath = process.env.DATABASE_PATH ?? "./data/trinetra.sqlite";
const databasePath = path.isAbsolute(configuredPath)
  ? configuredPath
  : path.resolve(here, "../..", configuredPath);

fs.mkdirSync(path.dirname(databasePath), { recursive: true });

const SQL = await initSqlJs({ locateFile: (file) => path.join(path.dirname(require.resolve("sql.js")), file) });
const db = fs.existsSync(databasePath)
  ? new SQL.Database(fs.readFileSync(databasePath))
  : new SQL.Database();

db.run("PRAGMA foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS bookings (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    booking_type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    customer_email TEXT,
    customer_mobile TEXT,
    details_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS bookings_created_at_idx ON bookings(created_at DESC);

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    phone TEXT NOT NULL UNIQUE,
    password_salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions(user_id);

  CREATE TABLE IF NOT EXISTS payment_orders (
    order_id TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    currency TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'created',
    payment_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE
  );
`);

const bookingColumns = db.exec("PRAGMA table_info(bookings)")[0]?.values ?? [];
if (!bookingColumns.some((column) => column[1] === "user_id")) {
  db.run("ALTER TABLE bookings ADD COLUMN user_id TEXT");
}

function queryOne(sql, params) {
  const statement = db.prepare(sql);
  try {
    statement.bind(params);
    return statement.step() ? statement.getAsObject() : undefined;
  } finally {
    statement.free();
  }
}

function queryAll(sql, params) {
  const statement = db.prepare(sql);
  const rows = [];
  try {
    statement.bind(params);
    while (statement.step()) rows.push(statement.getAsObject());
  } finally {
    statement.free();
  }
  return rows;
}

function run(sql, params) {
  db.run(sql, params);
  const changes = queryOne("SELECT changes() AS changes", []).changes;
  fs.writeFileSync(databasePath, Buffer.from(db.export()));
  return { changes };
}

fs.writeFileSync(databasePath, Buffer.from(db.export()));

export const database = {
  exec: (sql) => db.exec(sql),
  prepare(sql) {
    return {
      get: (...params) => queryOne(sql, params),
      all: (...params) => queryAll(sql, params),
      run: (...params) => run(sql, params),
    };
  },
  close: () => {
    fs.writeFileSync(databasePath, Buffer.from(db.export()));
    db.close();
  },
};
