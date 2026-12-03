// @ts-nocheck
/* =====================================================================
   DuoPlay: BACKEND DO PAINEL ADMINISTRATIVO (Supabase Edge Function "painel")
   - Login em 4 camadas: e-mail + senha + chave de acesso + código do autenticador (TOTP).
   - Senha: PBKDF2-SHA256. Chave de acesso: só o hash fica no banco. Segredo do TOTP: criptografado no banco.
   - Sessão: token aleatório (só o hash fica no banco), 8 h no máximo e 30 min sem uso.
   - Toda ação sensível exige papel adequado e é gravada na auditoria.
   - Tokens (licenças) criados aqui valem no app; o resgate no app só aceita token do painel ou do Duoly.
   ===================================================================== */
const SB = Deno.env.get("SUPABASE_URL"), SVC = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const ORIGINS = ["https://duoplayretro.netlify.app"];
const enc = new TextEncoder();
const AL = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";                      // mesmo alfabeto dos tokens do Duoly

/* ---------- utilitários ---------- */
const cors = (req) => { const o = req.headers.get("origin"); return { "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0], "Access-Control-Allow-Headers": "content-type, x-panel-token", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Vary": "Origin" }; };
const json = (req, status, body) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (s) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
const eq = (a, b) => { a = String(a); b = String(b); if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const rndHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const uuid = (s) => typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

async function pbkdf2(pw, saltHex, iter) {
  const key = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]);
  const salt = new Uint8Array(saltHex.match(/../g).map((h) => parseInt(h, 16)));
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, key, 256));
}
function b32dec(s) {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = 0, val = 0; const out = [];
  for (const c of String(s).replace(/=+$/, "").toUpperCase()) { const i = A.indexOf(c); if (i < 0) continue; val = (val << 5) | i; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return new Uint8Array(out);
}
function b32enc(bytes) { const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = 0, val = 0, out = ""; for (const b of bytes) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += A[(val >>> (bits - 5)) & 31]; bits -= 5; } } if (bits > 0) out += A[(val << (5 - bits)) & 31]; return out; }
async function totp(secret, step) {
  const key = await crypto.subtle.importKey("raw", b32dec(secret), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const buf = new ArrayBuffer(8), dv = new DataView(buf); dv.setUint32(0, Math.floor(step / 4294967296)); dv.setUint32(4, step >>> 0);
  const h = new Uint8Array(await crypto.subtle.sign("HMAC", key, buf)), o = h[19] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1000000).padStart(6, "0");
}
async function verifyTotp(secret, code, lastStep) {       // aceita ±30 s e nunca aceita o mesmo código duas vezes
  if (!/^\d{6}$/.test(code)) return 0;
  const cur = Math.floor(Date.now() / 30000);
  for (const d of [0, -1, 1]) { const st = cur + d; if (st <= lastStep) continue; if (eq(await totp(secret, st), code)) return st; }
  return 0;
}

async function pg(path, { method = "GET", body, headers = {} } = {}) {
  try {
    const r = await fetch(SB + "/rest/v1" + path, { method, headers: { apikey: SVC, Authorization: "Bearer " + SVC, "Content-Type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const t = await r.text(); let d = null; try { d = t ? JSON.parse(t) : null; } catch { /* sem JSON */ }
    return { ok: r.ok, status: r.status, data: d };
  } catch { return { ok: false, status: 502, data: null }; }
}
const rpc = (fn, args) => pg("/rpc/" + fn, { method: "POST", body: args });
const limited = async (key, lim, win) => { const r = await rpc("rl_hit", { p_key: await sha256(key), p_lim: lim, p_win: win }); return r.ok ? r.data !== true : true; };
const audit = (admin, action, detail, ip) => pg("/dp_admin_audit", { method: "POST", body: { admin_id: admin, action, detail: detail || null, ip } });

async function auth(req) {
  const t = req.headers.get("x-panel-token") || "";
  if (!/^[0-9a-f]{64}$/.test(t)) return null;
  const dg = await sha256(t);
  const r = await pg(`/dp_admin_sessions?digest=eq.${dg}&select=digest,expires_at,last_seen,dp_admins(id,email,role,must_change)`);
  const s = r.ok && r.data && r.data[0]; if (!s || !s.dp_admins) return null;
  const now = Date.now();
  if (new Date(s.expires_at).getTime() < now || now - new Date(s.last_seen).getTime() > 30 * 60000) { await pg(`/dp_admin_sessions?digest=eq.${dg}`, { method: "DELETE" }); return null; }
  await pg(`/dp_admin_sessions?digest=eq.${dg}`, { method: "PATCH", body: { last_seen: new Date().toISOString() } });
  return { digest: dg, ...s.dp_admins };
}
const can = (a, ...roles) => roles.includes(a.role);

function requireDb(result) {
  if (!result.ok) throw new Error("persistencia_indisponivel");
  return result.data;
}
function newToken() { const b = crypto.getRandomValues(new Uint8Array(28)); let c = ""; for (const x of b) c += AL[x % 32]; return c; }
const showToken = (suffix) => "DPLY" + suffix;
const PRESETS = { "1m": { days: 30 }, "3m": { days: 90 }, "6m": { days: 180 }, "1y": { days: 365 }, perm: { days: null } };

Deno.serve(async (req) => {
  try {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
    if (!SB || !SVC) return json(req, 500, { error: "not_configured" });
    const origin = req.headers.get("origin");
    if (origin && !ORIGINS.includes(origin)) return json(req, 403, { error: "forbidden" });
    const url = new URL(req.url), path = url.pathname.replace(/^\/functions\/v1\/painel/, "").replace(/^\/painel/, "").replace(/\/+$/, "") || "/";
    const ip = (req.headers.get("x-forwarded-for") || "0").split(",")[0].trim();
    let b = {}; if (req.method === "POST") { try { b = await req.json(); } catch { b = {}; } if (!b || typeof b !== "object" || Array.isArray(b)) b = {}; }
    const route = req.method + " " + path;

    /* ---------- login ---------- */
    if (route === "POST /login") {
      if (await limited("padm:ip:" + ip, 15, 900)) return json(req, 429, { error: "muitas_tentativas" });
      const email = String(b.email || "").toLowerCase().trim().slice(0, 254);
      const password = String(b.password || "").slice(0, 200), key = String(b.key || "").trim().slice(0, 200), code = String(b.code || "").replace(/\s/g, "");
      if (await limited("padm:em:" + email, 8, 900)) return json(req, 429, { error: "muitas_tentativas" });
      const a = ((await pg(`/dp_admins?email=eq.${encodeURIComponent(email)}&select=*`)).data || [])[0];
      const ph = await pbkdf2(password, a ? a.pass_salt : "00".repeat(16), a ? a.pass_iter : 310000);   // mesmo custo com ou sem conta
      const passOk = !!a && eq(ph, a.pass_hash);
      const keyOk = !!a && eq(await sha256("dpk:" + key), a.key_hash);
      const locked = !!a && a.locked_until && new Date(a.locked_until).getTime() > Date.now();
      let step = 0;
      if (a && passOk && keyOk && !locked) { const sec = requireDb(await rpc("dp_panel_totp", { p_admin: a.id })); step = sec ? await verifyTotp(sec, code, Number(a.last_totp_step)) : 0; }
      if (!a || !passOk || !keyOk || !step || locked) {
        if (a && !locked) { const f = a.fails + 1; await pg(`/dp_admins?id=eq.${a.id}`, { method: "PATCH", body: { fails: f, locked_until: f >= 5 ? new Date(Date.now() + 15 * 60000).toISOString() : null } }); await audit(a.id, "login_falhou", { passOk, keyOk }, ip); }
        return json(req, 401, { error: "credenciais_invalidas" });   // uma única mensagem: não revela qual camada falhou
      }
      const token = rndHex(32);
      const claim = await pg(`/dp_admins?id=eq.${a.id}&last_totp_step=lt.${step}&pass_hash=eq.${a.pass_hash}&select=id`, {
        method: "PATCH", headers: { Prefer: "return=representation" },
        body: { fails: 0, locked_until: null, last_login: new Date().toISOString(), last_totp_step: step }
      });
      if (!requireDb(claim)?.length) return json(req, 401, { error: "credenciais_invalidas" });
      requireDb(await pg("/dp_admin_sessions", { method: "POST", body: { digest: await sha256(token), admin_id: a.id, expires_at: new Date(Date.now() + 8 * 3600000).toISOString(), ip } }));
      await audit(a.id, "login", null, ip);
      return json(req, 200, { token, role: a.role, email: a.email, must_change: a.must_change });
    }

    /* ---------- daqui em diante: precisa de sessão ---------- */
    const s = await auth(req);
    if (!s) return json(req, 401, { error: "sessao_invalida" });
    if (s.must_change && !["GET /me", "POST /password/change", "POST /logout"].includes(route)) return json(req, 403, { error: "troque_a_senha" });

    if (route === "GET /me") return json(req, 200, { email: s.email, role: s.role, must_change: s.must_change });
    if (route === "POST /logout") { await pg(`/dp_admin_sessions?digest=eq.${s.digest}`, { method: "DELETE" }); return json(req, 200, { ok: true }); }

    if (route === "POST /password/change") {
      if (await limited("padm:pw:" + s.id, 6, 900)) return json(req, 429, { error: "muitas_tentativas" });
      const cur = String(b.current || ""), nw = String(b.next || "");
      const a = ((await pg(`/dp_admins?id=eq.${s.id}&select=pass_salt,pass_hash,pass_iter`)).data || [])[0];
      if (!a || !eq(await pbkdf2(cur, a.pass_salt, a.pass_iter), a.pass_hash)) return json(req, 401, { error: "senha_atual_incorreta" });
      if (nw.length < 12 || nw.length > 200 || nw === cur || !/[a-z]/.test(nw) || !/[A-Z]/.test(nw) || !/\d/.test(nw)) return json(req, 400, { error: "senha_fraca" });
      const salt = rndHex(16);
      requireDb(await pg(`/dp_admins?id=eq.${s.id}`, { method: "PATCH", body: { pass_salt: salt, pass_hash: await pbkdf2(nw, salt, 310000), pass_iter: 310000, must_change: false } }));
      requireDb(await pg(`/dp_admin_sessions?admin_id=eq.${s.id}&digest=neq.${s.digest}`, { method: "DELETE" }));   // derruba as outras sessões
      await audit(s.id, "senha_alterada", null, ip);
      return json(req, 200, { ok: true });
    }

    if (route === "POST /2fa/regenerate") {
      if (await limited("padm:2fa:" + s.id, 6, 900)) return json(req, 429, { error: "muitas_tentativas" });                         // novo segredo do autenticador (aparece uma vez)
      const a = ((await pg(`/dp_admins?id=eq.${s.id}&select=pass_salt,pass_hash,pass_iter`)).data || [])[0];
      if (!a || !eq(await pbkdf2(String(b.password || ""), a.pass_salt, a.pass_iter), a.pass_hash)) return json(req, 401, { error: "senha_incorreta" });
      const secret = b32enc(crypto.getRandomValues(new Uint8Array(20)));
      requireDb(await rpc("dp_panel_set_totp", { p_admin: s.id, p_secret: secret }));
      requireDb(await pg(`/dp_admins?id=eq.${s.id}`, { method: "PATCH", body: { last_totp_step: 0 } }));
      requireDb(await pg(`/dp_admin_sessions?admin_id=eq.${s.id}&digest=neq.${s.digest}`, { method: "DELETE" }));
      await audit(s.id, "2fa_regenerado", null, ip);
      return json(req, 200, { secret, uri: `otpauth://totp/DuoPlay%20Painel:${encodeURIComponent(s.email)}?secret=${secret}&issuer=DuoPlay%20Painel` });
    }

    if (route === "GET /stats") return json(req, 200, (await rpc("dp_panel_stats", {})).data || {});
    if (route === "GET /users") {
      const q = (url.searchParams.get("q") || "").slice(0, 60);
      return json(req, 200, { users: (await rpc("dp_panel_users", { p_q: q, p_limit: 50 })).data || [] });
    }

    if (route === "POST /users/ban" || route === "POST /users/unban") {
      if (!can(s, "dono", "administrador", "suporte")) return json(req, 403, { error: "sem_permissao" });
      if (!uuid(b.user_id)) return json(req, 400, { error: "invalid_input" });
      const ban = route === "POST /users/ban";
      let dur = "none";
      if (ban) { const h = b.hours === null || b.hours === undefined ? null : Number(b.hours); if (h !== null && (!Number.isInteger(h) || h < 1 || h > 87600)) return json(req, 400, { error: "invalid_input" }); dur = (h === null ? 876000 : h) + "h"; }
      const r = await fetch(`${SB}/auth/v1/admin/users/${b.user_id}`, { method: "PUT", headers: { apikey: SVC, Authorization: "Bearer " + SVC, "Content-Type": "application/json" }, body: JSON.stringify({ ban_duration: dur }) });
      if (!r.ok) return json(req, 502, { error: "auth_error" });
      if (ban) await pg(`/app_tokens?user_id=eq.${b.user_id}`, { method: "DELETE" });   // derruba os apps vinculados
      await audit(s.id, ban ? "usuario_banido" : "usuario_desbanido", { user: b.user_id, duracao: dur, motivo: String(b.reason || "").slice(0, 200) }, ip);
      return json(req, 200, { ok: true });
    }

    if (route === "GET /licenses") return json(req, 200, { licenses: (await rpc("dp_panel_licenses", { p_limit: 100 })).data || [] });

    if (route === "POST /licenses/issue") {                         // gera tokens: 1 mês, 3, 6, 1 ano, permanente ou personalizado (dias + horas)
      if (!can(s, "dono", "administrador")) return json(req, 403, { error: "sem_permissao" });
      if (await limited("padm:issue:" + s.id, 30, 3600)) return json(req, 429, { error: "muitas_tentativas" });
      let days = null, seconds = null, nome = "";
      if (typeof b.preset === "string" && Object.hasOwn(PRESETS, b.preset)) { days = PRESETS[b.preset].days; nome = b.preset === "perm" ? "Permanente" : b.preset; }
      else if (b.preset === "custom") {
        const d = Number(b.days || 0), h = Number(b.hours || 0);
        if (!Number.isInteger(d) || !Number.isInteger(h) || d < 0 || h < 0 || h > 23 || d > 3650 || d * 24 + h < 1) return json(req, 400, { error: "duracao_invalida" });
        seconds = (d * 24 + h) * 3600; nome = `${d}d ${h}h`;
      } else return json(req, 400, { error: "duracao_invalida" });
      const qty = b.qty === undefined ? 1 : b.qty; if (!Number.isInteger(qty) || qty < 1 || qty > 20) return json(req, 400, { error: "invalid_input" });
      const etiqueta = String(b.label || "").replace(/[\u0000-\u001f<>]/g, "").slice(0, 50);
      const out = [];
      for (let i = 0; i < qty; i++) {
        const suffix = newToken();
        const r = await rpc("dp_panel_issue", { p_admin: s.id, p_digest: await sha256("DPLY" + suffix), p_label: `Painel ${nome}${etiqueta ? " · " + etiqueta : ""}`, p_days: days, p_seconds: seconds, p_ip: ip });
        if (!r.ok) return json(req, 502, { error: "db_error", gerados: out });
        out.push(showToken(suffix));
      }
      return json(req, 200, { tokens: out, aviso: "Guarde agora: por segurança os tokens não podem ser mostrados de novo." });   // só o hash fica no banco
    }

    if (route === "POST /licenses/revoke") {
      if (!can(s, "dono", "administrador")) return json(req, 403, { error: "sem_permissao" });
      if (!uuid(b.id)) return json(req, 400, { error: "invalid_input" });
      const r = await rpc("dp_panel_revoke", { p_admin: s.id, p_id: b.id, p_ip: ip });
      return json(req, r.ok && r.data === true ? 200 : 404, r.data === true ? { ok: true } : { error: "not_found" });
    }

    if (route === "GET /orders") {
      if (!can(s, "dono", "administrador", "financeiro")) return json(req, 403, { error: "sem_permissao" });
      return json(req, 200, { orders: (await rpc("dp_panel_orders", { p_limit: 100 })).data || [] });
    }
    if (route === "GET /audit") {
      if (!can(s, "dono", "administrador")) return json(req, 403, { error: "sem_permissao" });
      const r = await pg("/dp_admin_audit?select=at,action,detail,ip&order=at.desc&limit=100");
      return json(req, 200, { audit: r.data || [] });
    }
    return json(req, 404, { error: "not_found" });
  } catch (e) { console.error("painel_error", e && e.message); return json(req, 500, { error: "server_error" }); }
});
