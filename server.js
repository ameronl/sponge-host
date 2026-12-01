require("dotenv").config();
const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const Database = require("better-sqlite3");

const app = express();
const db = new Database("sponge-host.db");
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET || JWT_SECRET.length < 32) {
  console.error("Set JWT_SECRET to a random value of at least 32 characters.");
  process.exit(1);
}

db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS servers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  panel_server_id INTEGER,
  identifier TEXT,
  name TEXT NOT NULL,
  software TEXT NOT NULL,
  version TEXT NOT NULL,
  memory_mb INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'provisioning',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id)
);
`);

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: process.env.ALLOWED_ORIGIN || true }));
app.use(express.json({ limit: "30kb" }));
app.use(express.static("public"));
app.use("/api", rateLimit({ windowMs: 60_000, limit: 90 }));

function auth(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  try {
    if (!token) throw new Error("missing");
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: "سجّل الدخول أولاً" });
  }
}

function panelConfigured() {
  return process.env.PANEL_URL && process.env.PANEL_APPLICATION_KEY &&
    process.env.PANEL_EGG_ID && process.env.PANEL_LOCATION_ID &&
    process.env.PANEL_NODE_ID;
}
async function panelRequest(path, method = "GET", body) {
  const response = await fetch(`${process.env.PANEL_URL.replace(/\/$/, "")}/api/application${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.PANEL_APPLICATION_KEY}`,
      "Content-Type": "application/json",
      Accept: "Application/vnd.pterodactyl.v1+json"
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.errors?.[0]?.detail || `Panel error ${response.status}`);
  return data;
}

app.post("/api/register", async (req, res) => {
  const { username, email, password } = req.body || {};
  if (!username || username.length < 3 || username.length > 24 ||
      !/^[a-zA-Z0-9_]+$/.test(username)) {
    return res.status(400).json({ error: "اسم المستخدم يجب أن يكون 3-24 حرفاً أو رقماً أو _" });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || "")) {
    return res.status(400).json({ error: "البريد الإلكتروني غير صحيح" });
  }
  if (typeof password !== "string" || password.length < 10) {
    return res.status(400).json({ error: "كلمة المرور يجب أن تكون 10 أحرف على الأقل" });
  }
  try {
    const hash = await bcrypt.hash(password, 12);
    const result = db.prepare("INSERT INTO users(username,email,password_hash) VALUES(?,?,?)")
      .run(username, email.toLowerCase(), hash);
    const user = { id: Number(result.lastInsertRowid), username, email: email.toLowerCase(), role: "user" };
    const token = jwt.sign(user, JWT_SECRET, { expiresIn: "7d" });
    res.json({ token, user });
  } catch {
    res.status(409).json({ error: "هذا البريد مسجل مسبقاً" });
  }
});

app.post("/api/login", async (req, res) => {
  const { email, password } = req.body || {};
  const userRow = db.prepare("SELECT * FROM users WHERE email = ?").get((email || "").toLowerCase());
  if (!userRow || !(await bcrypt.compare(password || "", userRow.password_hash))) {
    return res.status(401).json({ error: "البريد أو كلمة المرور غير صحيحة" });
  }
  const user = { id: userRow.id, username: userRow.username, email: userRow.email, role: userRow.role };
  res.json({ token: jwt.sign(user, JWT_SECRET, { expiresIn: "7d" }), user });
});

app.get("/api/me", auth, (req, res) => {
  const user = db.prepare("SELECT id,username,email,role,created_at FROM users WHERE id=?").get(req.user.id);
  res.json({ user, servers: db.prepare("SELECT * FROM servers WHERE user_id=? ORDER BY id DESC").all(req.user.id) });
});

app.get("/api/plans", (_req, res) => res.json([
  { id: "free", name: "FREE", memory: 2048, storage: 10, price: 0, description: "للتجربة والتعلّم" },
  { id: "starter", name: "STARTER", memory: 4096, storage: 25, price: 5, description: "لعالم صغير مع الأصدقاء" },
  { id: "pro", name: "PRO", memory: 8192, storage: 50, price: 10, description: "أداء أعلى ومجتمع أكبر" }
]));

app.post("/api/servers", auth, async (req, res) => {
  const { name, software, version, plan } = req.body || {};
  const plans = { free: 2048, starter: 4096, pro: 8192 };
  if (!name || name.length > 30 || !/^[a-zA-Z0-9 _-]+$/.test(name)) {
    return res.status(400).json({ error: "اسم السيرفر غير صالح" });
  }
  if (!["Paper", "Purpur", "Vanilla", "Fabric"].includes(software)) {
    return res.status(400).json({ error: "نوع السيرفر غير مدعوم" });
  }
  if (!/^(1\.\d{1,2}(\.\d{1,2})?|latest)$/.test(version || "")) {
    return res.status(400).json({ error: "صيغة الإصدار غير صحيحة" });
  }
  if (!plans[plan]) return res.status(400).json({ error: "الخطة غير صحيحة" });
  if (!panelConfigured()) {
    return res.status(503).json({ error: "نظام تشغيل السيرفرات غير مربوط بعد. يلزم إعداد Pterodactyl في ملف البيئة." });
  }

  try {
    const user = db.prepare("SELECT email,username FROM users WHERE id=?").get(req.user.id);
    const eggId = Number(process.env.PANEL_EGG_ID);
    const allocs = await panelRequest(`/nodes/${process.env.PANEL_NODE_ID}/allocations`);
    const allocation = allocs.data?.find(x => !x.attributes.assigned);
    if (!allocation) return res.status(503).json({ error: "لا توجد منافذ متاحة حالياً" });

    const created = await panelRequest("/servers", "POST", {
      name,
      user: Number(process.env.PANEL_OWNER_USER_ID || 1),
      egg: eggId,
      docker_image: process.env.PANEL_DOCKER_IMAGE || "ghcr.io/pterodactyl/yolks:java_21",
      startup: process.env.PANEL_STARTUP || "java -jar server.jar",
      environment: {
        SERVER_JARFILE: "server.jar",
        MINECRAFT_VERSION: version,
        BUILD_NUMBER: "latest",
        SERVER_MEMORY: String(plans[plan])
      },
      limits: { memory: plans[plan], swap: 0, disk: plan === "free" ? 10240 : plan === "starter" ? 25600 : 51200, io: 500, cpu: plan === "free" ? 100 : 200 },
      feature_limits: { databases: 1, backups: 1, allocations: 1 },
      allocation: { default: allocation.attributes.id },
      deploy: { locations: [Number(process.env.PANEL_LOCATION_ID)], dedicated_ip: false, port_range: [] }
    });

    const attr = created.attributes;
    db.prepare(`INSERT INTO servers(user_id,panel_server_id,identifier,name,software,version,memory_mb,status)
      VALUES(?,?,?,?,?,?,?,?)`).run(req.user.id, attr.id, attr.identifier, name, software, version, plans[plan], "created");
    res.json({ message: "تم إرسال طلب إنشاء السيرفر", server: { id: attr.id, identifier: attr.identifier, name } });
  } catch (e) {
    console.error("Provisioning failed:", e.message);
    res.status(502).json({ error: "تعذر إنشاء السيرفر من لوحة الاستضافة. تحقق من إعدادات Pterodactyl والـ Egg." });
  }
});

app.get("/api/server/:id/console", auth, async (req, res) => {
  const server = db.prepare("SELECT * FROM servers WHERE id=? AND user_id=?").get(req.params.id, req.user.id);
  if (!server) return res.status(404).json({ error: "السيرفر غير موجود" });
  if (!process.env.PANEL_CLIENT_KEY) return res.status(503).json({ error: "مفتاح Client API غير مضبوط" });
  try {
    const r = await fetch(`${process.env.PANEL_URL}/api/client/servers/${server.identifier}/resources`, {
      headers: { Authorization: `Bearer ${process.env.PANEL_CLIENT_KEY}`, Accept: "Application/vnd.pterodactyl.v1+json" }
    });
    const data = await r.json();
    res.status(r.status).json(data);
  } catch { res.status(502).json({ error: "تعذر الاتصال بلوحة السيرفرات" }); }
});

app.get("/api/health", (_req, res) => res.json({ status: "ok", service: "Sponge Host API" }));
app.get("*", (_req, res) => res.sendFile(process.cwd() + "/public/index.html"));
app.listen(PORT, () => console.log(`Sponge Host running on port ${PORT}`));
