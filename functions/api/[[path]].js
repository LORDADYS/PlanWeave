const encoder = new TextEncoder();
const SESSION_DAYS = 30;
const PASSWORD_ITERATIONS = 310000;

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}
function fail(message, status = 400) { return json({ error: message }, status); }
function cookieValue(request, name) {
  const raw = request.headers.get("Cookie") || "";
  const item = raw.split(";").map(v => v.trim()).find(v => v.startsWith(name + "="));
  return item ? decodeURIComponent(item.slice(name.length + 1)) : null;
}
function cookie(token, maxAge) {
  return `pw_session=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
function validOrigin(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try { return new URL(origin).host === new URL(request.url).host; } catch { return false; }
}
async function digest(value) {
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2, "0")).join("");
}
function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map(x => x.toString(16).padStart(2, "0")).join("");
}
async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: Uint8Array.from(atob(salt), c => c.charCodeAt(0)), iterations: PASSWORD_ITERATIONS }, key, 256);
  return [...new Uint8Array(bits)].map(x => x.toString(16).padStart(2, "0")).join("");
}
function newSalt() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...b));
}
async function body(request) {
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > 1_100_000) throw new Error("too_large");
  return await request.json();
}
async function checkAuthLimit(request, login, action, db) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const fingerprint = await digest(ip + "|" + login + "|" + action);
  await db.prepare(`INSERT INTO auth_attempts(fingerprint,action,attempts,window_started_at) VALUES(?,?,1,datetime('now'))
    ON CONFLICT(fingerprint,action) DO UPDATE SET
    attempts=CASE WHEN window_started_at <= datetime('now','-15 minutes') THEN 1 ELSE attempts+1 END,
    window_started_at=CASE WHEN window_started_at <= datetime('now','-15 minutes') THEN datetime('now') ELSE window_started_at END`).bind(fingerprint, action).run();
  const row = await db.prepare("SELECT attempts FROM auth_attempts WHERE fingerprint=? AND action=?").bind(fingerprint, action).first();
  await db.prepare("DELETE FROM auth_attempts WHERE window_started_at < datetime('now','-1 day')").run();
  return { limited: Number(row?.attempts || 0) > 8, fingerprint };
}
async function clearAuthLimit(fingerprint, action, db) {
  await db.prepare("DELETE FROM auth_attempts WHERE fingerprint=? AND action=?").bind(fingerprint, action).run();
}
async function currentUser(request, db) {
  const token = cookieValue(request, "pw_session");
  if (!token) return null;
  const hash = await digest(token);
  return await db.prepare(`SELECT users.id, users.login, users.at_nickname, users.at_profile FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.token_hash=? AND sessions.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')`).bind(hash).first();
}
async function createSession(userId, db) {
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  await db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)").bind(await digest(token), userId, expires).run();
  return token;
}
function safeProject(row) {
  return { id: row.id, name: row.name, visibility: row.visibility, data: JSON.parse(row.data_json), createdAt: row.created_at, updatedAt: row.updated_at };
}
export async function onRequest({ request, env }) {
  const db = env.DB;
  if (!db) return fail("Database binding DB is not configured.", 503);
  const url = new URL(request.url);
  const route = url.pathname.replace(/\/+$/, "");
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { Allow: "GET, POST, PUT, DELETE, OPTIONS" } });
  if (!validOrigin(request)) return fail("Cross-origin request blocked.", 403);
  try {
    if (route === "/api/health" && request.method === "GET") {
      await db.prepare("SELECT 1").first();
      return json({ ok: true, service: "PlanWeave API", version: "1.0.0.0" });
    }
    if (route === "/api/register" && request.method === "POST") {
      const input = await body(request);
      const login = String(input.login || "").trim().toLowerCase();
      const atNickname = String(input.atNickname || "").trim();
      const atProfile = String(input.atProfile || "").trim().replace(/^https?:\/\/(www\.)?author\.today\/u\//i, "").replace(/^\//, "").replace(/\/$/, "");
      const password = String(input.password || "");
      const backupPassword = String(input.backupPassword || "");
      if (!/^[\p{L}\p{N}][\p{L}\p{N}_.-]{2,29}$/u.test(login)) return fail("Логин: 3–30 символов, буквы, цифры, точка, дефис или подчёркивание.");
      const attempt = await checkAuthLimit(request, login, "register", db);
      if (attempt.limited) return fail("Слишком много попыток. Подожди 15 минут и попробуй снова.", 429);
      if (atNickname.length < 2 || atNickname.length > 60) return fail("Укажи никнейм Author.Today длиной от 2 до 60 символов.");
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(atProfile)) return fail("Укажи часть ссылки профиля Author.Today после /u/.");
      if (password.length < 12 || password.length > 128) return fail("Основной пароль должен содержать от 12 до 128 символов.");
      if (backupPassword.length < 12 || backupPassword.length > 128) return fail("Резервный пароль должен содержать от 12 до 128 символов.");
      if (password === backupPassword) return fail("Основной и резервный пароли должны отличаться.");
      const existing = await db.prepare("SELECT id FROM users WHERE login=? OR at_profile=?").bind(login, atProfile).first();
      if (existing) return fail("Этот логин или адрес профиля Author.Today уже используется.", 409);
      const id = crypto.randomUUID();
      const salt = newSalt();
      const backupSalt = newSalt();
      const hash = await passwordHash(password, salt);
      const backupHash = await passwordHash(backupPassword, backupSalt);
      const internalEmail = login + "@accounts.planweave.invalid";
      await db.prepare("INSERT INTO users(id,email,password_hash,password_salt,login,at_nickname,at_profile,backup_password_hash,backup_password_salt) VALUES(?,?,?,?,?,?,?,?,?)")
        .bind(id, internalEmail, hash, salt, login, atNickname, atProfile, backupHash, backupSalt).run();
      await clearAuthLimit(attempt.fingerprint, "register", db);
      const token = await createSession(id, db);
      return json({ user: { id, login, atNickname, atProfile } }, 201, { "set-cookie": cookie(token, SESSION_DAYS * 86400) });
    }
    if (route === "/api/login" && request.method === "POST") {
      const input = await body(request);
      const login = String(input.login || "").trim().toLowerCase();
      const password = String(input.password || "");
      if (password.length > 128) return fail("Неверный логин или пароль.", 401);
      const attempt = await checkAuthLimit(request, login, "login", db);
      if (attempt.limited) return fail("Слишком много попыток входа. Подожди 15 минут.", 429);
      const user = await db.prepare("SELECT id,login,at_nickname,at_profile,password_hash,password_salt FROM users WHERE login=?").bind(login).first();
      const salt = user?.password_salt || newSalt();
      const hash = await passwordHash(password, salt);
      if (!user || hash !== user.password_hash) return fail("Неверный логин или пароль.", 401);
      await clearAuthLimit(attempt.fingerprint, "login", db);
      const token = await createSession(user.id, db);
      return json({ user: { id: user.id, login: user.login, atNickname: user.at_nickname, atProfile: user.at_profile } }, 200, { "set-cookie": cookie(token, SESSION_DAYS * 86400) });
    }
    if (route === "/api/recover" && request.method === "POST") {
      const input = await body(request);
      const login = String(input.login || "").trim().toLowerCase();
      const backupPassword = String(input.backupPassword || "");
      const newPassword = String(input.newPassword || "");
      if (backupPassword.length > 128 || newPassword.length < 12 || newPassword.length > 128) return fail("Неверные данные восстановления или новый пароль. Новый пароль должен содержать от 12 до 128 символов.");
      const attempt = await checkAuthLimit(request, login, "recover", db);
      if (attempt.limited) return fail("Слишком много попыток восстановления. Подожди 15 минут.", 429);
      const user = await db.prepare("SELECT id,login,at_nickname,at_profile,backup_password_hash,backup_password_salt FROM users WHERE login=?").bind(login).first();
      const salt = user?.backup_password_salt || newSalt();
      const hash = await passwordHash(backupPassword, salt);
      if (!user || !user.backup_password_hash || hash !== user.backup_password_hash) return fail("Неверный логин или резервный пароль.", 401);
      await clearAuthLimit(attempt.fingerprint, "recover", db);
      if (newPassword === backupPassword) return fail("Новый основной пароль должен отличаться от резервного.");
      const newSaltValue = newSalt();
      const newHash = await passwordHash(newPassword, newSaltValue);
      await db.prepare("UPDATE users SET password_hash=?,password_salt=? WHERE id=?").bind(newHash, newSaltValue, user.id).run();
      await db.prepare("DELETE FROM sessions WHERE user_id=?").bind(user.id).run();
      const token = await createSession(user.id, db);
      return json({ user: { id: user.id, login: user.login, atNickname: user.at_nickname, atProfile: user.at_profile } }, 200, { "set-cookie": cookie(token, SESSION_DAYS * 86400) });
    }
    if (route === "/api/logout" && request.method === "POST") {
      const token = cookieValue(request, "pw_session");
      if (token) await db.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await digest(token)).run();
      return json({ ok: true }, 200, { "set-cookie": cookie("", 0) });
    }
    const user = await currentUser(request, db);
    if (route === "/api/me" && request.method === "GET") return json({ user: user ? { id: user.id, login: user.login, atNickname: user.at_nickname, atProfile: user.at_profile } : null });
    if (route.startsWith("/api/projects")) {
      if (!user) return fail("Для этого действия нужно войти в аккаунт.", 401);
      if (route === "/api/projects" && request.method === "GET") {
        const rows = await db.prepare("SELECT * FROM projects WHERE owner_id=? ORDER BY updated_at DESC").bind(user.id).all();
        return json({ projects: (rows.results || []).map(safeProject) });
      }
      if (route === "/api/projects" && request.method === "POST") {
        const input = await body(request);
        const name = String(input.name || "Новый проект").trim().slice(0, 100);
        const data = input.data && typeof input.data === "object" ? input.data : { nodes: [], edges: [] };
        const serialized = JSON.stringify(data);
        if (serialized.length > 1_000_000) return fail("Проект слишком большой.", 413);
        const count = await db.prepare("SELECT COUNT(*) AS n FROM projects WHERE owner_id=?").bind(user.id).first();
        if (count.n >= 100) return fail("Достигнут лимит в 100 проектов.", 409);
        const id = crypto.randomUUID();
        await db.prepare("INSERT INTO projects(id,owner_id,name,data_json) VALUES(?,?,?,?)").bind(id, user.id, name, serialized).run();
        const row = await db.prepare("SELECT * FROM projects WHERE id=? AND owner_id=?").bind(id, user.id).first();
        return json({ project: safeProject(row) }, 201);
      }
      const match = route.match(/^\/api\/projects\/([0-9a-f-]{36})$/i);
      if (match) {
        const id = match[1];
        if (request.method === "GET") {
          const row = await db.prepare("SELECT * FROM projects WHERE id=? AND owner_id=?").bind(id, user.id).first();
          return row ? json({ project: safeProject(row) }) : fail("Проект не найден.", 404);
        }
        if (request.method === "PUT") {
          const input = await body(request);
          const name = String(input.name || "Без названия").trim().slice(0, 100);
          const serialized = JSON.stringify(input.data && typeof input.data === "object" ? input.data : { nodes: [], edges: [] });
          if (serialized.length > 1_000_000) return fail("Проект слишком большой.", 413);
          const result = await db.prepare("UPDATE projects SET name=?,data_json=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND owner_id=?").bind(name, serialized, id, user.id).run();
          if (!result.meta?.changes) return fail("Проект не найден.", 404);
          const row = await db.prepare("SELECT * FROM projects WHERE id=? AND owner_id=?").bind(id, user.id).first();
          return json({ project: safeProject(row) });
        }
        if (request.method === "DELETE") {
          const result = await db.prepare("DELETE FROM projects WHERE id=? AND owner_id=?").bind(id, user.id).run();
          return result.meta?.changes ? json({ ok: true }) : fail("Проект не найден.", 404);
        }
      }
    }
    return fail("Маршрут не найден.", 404);
  } catch (error) {
    if (error?.message === "too_large") return fail("Запрос слишком большой.", 413);
    return fail("Внутренняя ошибка сервера.", 500);
  }
}
