import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" },
});
const questions: Record<string, string> = {
  pet: "Qual era o nome do seu primeiro animal de estimação?",
  friend: "Qual era o primeiro nome do seu melhor amigo ou amiga de infância?",
  teacher: "Qual era o sobrenome da sua professora ou do seu professor favorito?",
};
const url = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imxza3BmcHV6enNsenlnZXlmbGFmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYwNzg2NTAsImV4cCI6MjExMTY1NDY1MH0.Fc7g8I74hiGBAT4JiVZkx-zf6bdLE5LDZt5zovAhZpY";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !serviceKey) throw new Error("Missing Supabase server environment");
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

function bytesToHex(bytes: Uint8Array) { return Array.from(bytes).map(x => x.toString(16).padStart(2, "0")).join(""); }
function randomHex(length = 16) { const b = new Uint8Array(length); crypto.getRandomValues(b); return bytesToHex(b); }
async function sha256(value: string) { return bytesToHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))); }
function normalizeAnswer(value: unknown) {
  return String(value ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase("pt-BR").replace(/\s+/g, " ");
}
async function derive(value: string, saltHex: string) {
  const salt = new Uint8Array(saltHex.match(/.{2}/g)!.map(x => parseInt(x, 16)));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(value), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 310000 }, key, 256);
  return bytesToHex(new Uint8Array(bits));
}
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0; for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function hashAnswer(value: string) {
  const salt = randomHex(16);
  return { salt, hash: await derive(normalizeAnswer(value), salt) };
}
async function rateLimit(key: string) {
  const key_hash = await sha256(key);
  const { data, error } = await admin.from("brila_recovery_limits").select("*").eq("key_hash", key_hash).maybeSingle();
  if (error) throw error;
  const now = Date.now();
  if (data?.blocked_until && new Date(data.blocked_until).getTime() > now) return false;
  const inWindow = data && now - new Date(data.window_started_at).getTime() < 15 * 60 * 1000;
  const attempts = inWindow ? data.attempts + 1 : 1;
  const window_started_at = inWindow ? data.window_started_at : new Date().toISOString();
  const blocked_until = attempts >= 5 ? new Date(now + 30 * 60 * 1000).toISOString() : null;
  const { error: upsertError } = await admin.from("brila_recovery_limits").upsert({ key_hash, attempts, window_started_at, blocked_until });
  if (upsertError) throw upsertError;
  return attempts <= 5;
}
async function findAuthUser(email: string) {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const found = data.users.find(u => (u.email || "").toLowerCase() === email);
    if (found) return found;
    if (data.users.length < 1000) break;
  }
  return null;
}
async function signup(body: any) {
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  const username = String(body.username || "").trim().replace(/^@/, "").toLowerCase();
  const answers = body.answers || {};
  if (!/^\S+@\S+\.\S+$/.test(email) || password.length < 8 || !/^[a-z0-9._]{3,18}$/.test(username)) {
    return json({ error: "Confira o e-mail, a senha (mínimo 8 caracteres) e o @usuário (3 a 18 caracteres)." }, 400);
  }
  if (Object.keys(questions).some(k => normalizeAnswer(answers[k]).length < 2 || normalizeAnswer(answers[k]).length > 100)) {
    return json({ error: "Preencha as três respostas de segurança (2 a 100 caracteres)." }, 400);
  }
  const { data: duplicate, error: dupError } = await admin.from("profiles").select("id").eq("username", username).maybeSingle();
  if (dupError) throw dupError;
  if (duplicate) return json({ error: "Esse @usuário já está em uso." }, 409);

  const response = await fetch(url + "/auth/v1/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json", "apikey": anonKey },
    body: JSON.stringify({ email, password, data: { username, display_name: username } }),
  });
  const authData = await response.json();
  if (!response.ok || !authData.user?.id) return json({ error: authData.msg || authData.message || authData.error_description || "Não foi possível criar a conta. Confira os dados e tente novamente." }, response.status || 400);
  if (Array.isArray(authData.user.identities) && authData.user.identities.length === 0) return json({ error: "Este e-mail já possui uma conta. Entre ou use a recuperação de senha." }, 409);

  const stored: Record<string, unknown> = {};
  for (const key of Object.keys(questions)) stored[key] = await hashAnswer(answers[key]);
  const { error: storeError } = await admin.from("brila_recovery_answers").insert({ user_id: authData.user.id, answers: stored });
  if (storeError) {
    console.error('Recovery setup insert failed after signup:', storeError);
    return json({ error: 'Conta criada, mas as perguntas de recuperação não foram salvas. Entre na conta e configure em Segurança da conta.' }, 500);
  }
  return json({ user: authData.user, session: authData.session || null });
}
async function setup(body: any, req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Entre na sua conta para configurar a recuperação." }, 401);
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "Sessão inválida. Entre novamente." }, 401);
  const answers = body.answers || {};
  if (Object.keys(questions).some(k => normalizeAnswer(answers[k]).length < 2 || normalizeAnswer(answers[k]).length > 100)) {
    return json({ error: "Preencha as três respostas (2 a 100 caracteres)." }, 400);
  }
  const stored: Record<string, unknown> = {};
  for (const key of Object.keys(questions)) stored[key] = await hashAnswer(answers[key]);
  const { error } = await admin.from("brila_recovery_answers").upsert({ user_id: authData.user.id, answers: stored, updated_at: new Date().toISOString() });
  if (error) throw error;
  return json({ ok: true });
}
async function recoveryQuestion(body: any, req: Request) {
  const email = String(body.email || "").trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) return json({ error: "Informe um e-mail válido." }, 400);
  const ip = (req.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
  const allowed = await rateLimit("email:" + email) && await rateLimit("ip:" + ip);
  if (!allowed) return json({ error: "Muitas tentativas. Aguarde 30 minutos antes de tentar novamente." }, 429);

  const user = await findAuthUser(email);
  let userId: string | null = null;
  let selectedId = Object.keys(questions)[crypto.getRandomValues(new Uint32Array(1))[0] % 3];
  let record: any = null;
  if (user) {
    const { data } = await admin.from("brila_recovery_answers").select("answers").eq("user_id", user.id).maybeSingle();
    if (data?.answers?.[selectedId]) { userId = user.id; record = data.answers[selectedId]; }
  }
  if (!record) {
    selectedId = Object.keys(questions)[crypto.getRandomValues(new Uint32Array(1))[0] % 3];
    const dummy = await hashAnswer(randomHex(24));
    record = dummy;
    userId = null;
  }
  const { data: challenge, error } = await admin.from("brila_recovery_challenges").insert({
    user_id: userId, question_id: selectedId, salt: record.salt, answer_hash: record.hash,
    expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
  }).select("id").single();
  if (error) throw error;
  return json({ challengeId: challenge.id, question: questions[selectedId] });
}
async function verifyAnswer(body: any) {
  const id = String(body.challengeId || "");
  const answer = normalizeAnswer(body.answer);
  if (!id || answer.length < 1 || answer.length > 100) return json({ error: "Resposta incorreta ou tentativa expirada." }, 400);
  const { data: challenge, error } = await admin.from("brila_recovery_challenges").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!challenge || challenge.consumed_at || challenge.verified_at || new Date(challenge.expires_at).getTime() < Date.now() || challenge.attempts >= 5) {
    return json({ error: "Resposta incorreta ou tentativa expirada." }, 400);
  }
  const candidate = await derive(answer, challenge.salt);
  if (!safeEqual(candidate, challenge.answer_hash) || !challenge.user_id) {
    await admin.from("brila_recovery_challenges").update({ attempts: challenge.attempts + 1 }).eq("id", id);
    return json({ error: "Resposta incorreta. Confira e tente novamente." }, 400);
  }
  const resetToken = randomHex(32);
  const { error: updateError } = await admin.from("brila_recovery_challenges").update({
    verified_at: new Date().toISOString(), reset_token_hash: await sha256(resetToken),
    reset_expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
  }).eq("id", id);
  if (updateError) throw updateError;
  return json({ resetToken });
}
async function resetPassword(body: any) {
  const id = String(body.challengeId || "");
  const token = String(body.resetToken || "");
  const password = String(body.password || "");
  if (password.length < 8 || password.length > 128) return json({ error: "A nova senha deve ter entre 8 e 128 caracteres." }, 400);
  const { data: challenge, error } = await admin.from("brila_recovery_challenges").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!challenge || !challenge.user_id || challenge.consumed_at || !challenge.verified_at ||
      !challenge.reset_expires_at || new Date(challenge.reset_expires_at).getTime() < Date.now() ||
      !safeEqual(await sha256(token), challenge.reset_token_hash || "")) {
    return json({ error: "Sessão de recuperação inválida ou expirada. Comece novamente." }, 400);
  }
  const { data: claimed, error: claimError } = await admin.from("brila_recovery_challenges")
    .update({ consumed_at: new Date().toISOString() }).eq("id", id).is("consumed_at", null).select("id").maybeSingle();
  if (claimError) throw claimError;
  if (!claimed) return json({ error: "Esta recuperação já foi utilizada. Comece novamente." }, 400);
  const { error: passwordError } = await admin.auth.admin.updateUserById(challenge.user_id, { password });
  if (passwordError) throw passwordError;
  return json({ ok: true });
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  try {
    const body = await req.json();
    switch (body.action) {
      case "signup": return await signup(body);
      case "setup": return await setup(body, req);
      case "question": return await recoveryQuestion(body, req);
      case "verify": return await verifyAnswer(body);
      case "reset": return await resetPassword(body);
      default: return json({ error: "Ação inválida." }, 400);
    }
  } catch (error) {
    console.error("brila-account-security:", error);
    return json({ error: "Não foi possível concluir a operação. Tente novamente." }, 500);
  }
});