import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default || "";
const db = createClient(url, service, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "https://brilha-social.vercel.app", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-api-version", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const patterns: [string, RegExp, number][] = [
 ["threat", /\b(vou te matar|vou matar você|ameaç[ao]|te encontrar e acabar|vou te agredir)\b/i, .96],
 ["hate", /\b(morte a|extermin(ar|em)|inferior por ser|raça imunda|não deveria existir por ser)\b/i, .94],
 ["harassment", /\b(vou te perseguir|não vou te deixar em paz|vou divulgar seus dados|vou acabar com sua vida)\b/i, .88],
 ["bullying", /\b(você é um lixo|todo mundo deveria te odiar|vou te humilhar|ninguém gosta de você)\b/i, .84],
 ["sexual", /\b(pornografia|nudez explícita|conteúdo sexual explícito|foto íntima|vídeo íntimo)\b/i, .9],
 ["minor_safety", /\b(pedofilia|exploração sexual infantil|aliciamento de menor|nudez infantil|imagem íntima de menor)\b/i, .99],
 ["scam", /\b(pague agora|senha do banco|pix garantido|clique para receber prêmio)\b/i, .8],
 ["spam", /(https?:\/\/[^ ]+\s*){4,}/i, .72]
];
function assess(text: string, reportedReason = "other") {
 const flags = patterns.filter(([, re]) => re.test(text)).map(([category,, confidence]) => ({ category, confidence }));
 if (reportedReason !== "other" && !flags.some(x => x.category === reportedReason)) {
  const confidence = reportedReason === "minor_safety" ? .99 : reportedReason === "sexual" ? .9 : .68;
  flags.push({ category: reportedReason, confidence });
 }
 const risk = flags.some(x => ["minor_safety","self_harm","sexual","threat"].includes(x.category) || x.confidence >= .94) ? "urgent" : flags.length ? "elevated" : "normal";
 return { flags, risk };
}
async function getReportContent(report: any) {
 const id = String(report.target_id || "");
 let content: any = null;
 let ownerId: string | null = report.reported_user_id || null;
 if (report.target_type === "post") {
  const { data, error } = await db.from("posts").select("id,user_id,image_url,caption,media_type").eq("id", id).maybeSingle();
  if (error) throw error;
  content = data ? { image_url: data.image_url, caption: data.caption, media_type: data.media_type } : null;
  ownerId = data?.user_id || ownerId;
 } else if (report.target_type === "story") {
  const { data, error } = await db.from("stories").select("id,user_id,image_url,video_url,caption").eq("id", id).maybeSingle();
  if (error) throw error;
  content = data ? { image_url: data.image_url, video_url: data.video_url, caption: data.caption } : null;
  ownerId = data?.user_id || ownerId;
 } else if (report.target_type === "comment") {
  const { data, error } = await db.from("comments").select("id,user_id,body").eq("id", id).maybeSingle();
  if (error) throw error;
  content = data ? { body: data.body } : null;
  ownerId = data?.user_id || ownerId;
 } else if (report.target_type === "message") {
  const { data, error } = await db.from("messages").select("id,sender_id,body").eq("id", id).maybeSingle();
  if (error) throw error;
  content = data ? { body: data.body } : null;
  ownerId = data?.sender_id || ownerId;
 } else if (report.target_type === "profile") {
  const { data, error } = await db.from("profiles").select("id,username,display_name,bio,avatar_url").eq("id", id).maybeSingle();
  if (error) throw error;
  content = data ? { bio: data.bio, image_url: data.avatar_url } : null;
  ownerId = data?.id || ownerId;
 }
 if (ownerId) {
  const { data: author, error } = await db.from("profiles").select("username,display_name").eq("id", ownerId).maybeSingle();
  if (error) throw error;
  if (content) content.author = author || null;
 }
 return content;
}
async function getUser(req: Request) {
 const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
 if (!token) return null;
 const { data, error } = await db.auth.getUser(token);
 return error ? null : data.user;
}
async function isModerator(user: any) {
 return user?.id === "f3299334-e7ad-4f09-b20a-29c65cc9d893" && String(user?.email || "").toLowerCase() === "viniciusbuenorodriguez@gmail.com";
}
async function syncAccountAccessBan(userId: string) {
 const now = new Date();
 const { data, error } = await db.from("moderation_actions").select("ends_at,starts_at").eq("user_id", userId).eq("action", "block_account_access").lte("starts_at", now.toISOString()).or("ends_at.is.null,ends_at.gt." + now.toISOString());
 if (error) throw error;
 if (!(data || []).length) {
  const { error: unbanError } = await db.auth.admin.updateUserById(userId, { ban_duration: "none" });
  if (unbanError) throw unbanError;
  return;
 }
 if ((data || []).some(item => !item.ends_at)) {
  const { error: banError } = await db.auth.admin.updateUserById(userId, { ban_duration: "876000h" });
  if (banError) throw banError;
  return;
 }
 const latest = Math.max(...(data || []).map(item => new Date(item.ends_at).getTime()));
 const hours = Math.max(1, Math.ceil((latest - now.getTime()) / 3600000));
 const { error: banError } = await db.auth.admin.updateUserById(userId, { ban_duration: String(hours) + "h" });
 if (banError) throw banError;
}
async function sendReportEmail(report: any, reporterEmail: string | null) {
 const key = Deno.env.get("RESEND_API_KEY");
 if (!key) return "not_configured";
 const body = [
  "Nova denúncia recebida no Brilha Social",
  "Protocolo: " + report.protocol,
  "Tipo: " + report.target_type,
  "ID do conteúdo: " + report.target_id,
  "Usuário denunciado: " + (report.reported_user_id || "não informado"),
  "Motivo: " + report.reason,
  "Detalhes: " + (report.details || "Não informado"),
  "Risco: " + report.risk_level,
  "Sinalizações: " + (report.risk_flags || []).join(", "),
  "Denunciante: " + (reporterEmail || "não disponível"),
  "Data: " + report.created_at
 ].join("\n");
 const res = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" }, body: JSON.stringify({ from: Deno.env.get("REPORT_FROM_EMAIL") || "Brilha Social <onboarding@resend.dev>", to: ["Brilhasocialv@gmail.com"], subject: "Denúncia " + report.protocol + " — Brilha Social", text: body }) });
 return res.ok ? "sent" : "failed";
}
Deno.serve(async req => {
 if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
 if (req.method !== "POST") return reply({ error: "Método não permitido" }, 405);
 try {
  const user = await getUser(req);
  if (!user) return reply({ error: "Sessão inválida" }, 401);
  const body = await req.json();
  const action = String(body.action || "");
  if (action === "my_status") {
   const [actionsResult, appealsResult] = await Promise.all([
    db.from("moderation_actions").select("id,report_id,action,reason,starts_at,ends_at,created_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(100),
    db.from("content_appeals").select("id,report_id,reason,status,reviewer_note,created_at,reviewed_at").eq("appellant_id", user.id).order("created_at", { ascending: false }).limit(100)
   ]);
   if (actionsResult.error) throw actionsResult.error;
   if (appealsResult.error) throw appealsResult.error;
   return reply({ actions: actionsResult.data || [], appeals: appealsResult.data || [] });
  }
  if (action === "my_reports") {
   const { data, error } = await db.from("content_reports")
    .select("id,target_type,target_id,reason,details,status,protocol,risk_level,created_at,decision,decision_note,reviewed_at")
    .eq("reporter_id", user.id).order("created_at", { ascending: false }).limit(100);
   if (error) throw error;
   return reply({ reports: data || [] });
  }
  if (action === "report") {
   const target_type = String(body.target_type || "");
   const reason = String(body.reason || "");
   const target_id = String(body.target_id || "");
   const allowedTypes = ["post","story","comment","profile","message"];
   const allowedReasons = ["hate","harassment","violence","sexual","minor_safety","privacy","impersonation","spam","scam","illegal","copyright","self_harm","other"];
   const details = String(body.details || "").slice(0, 2000);
   if (!allowedTypes.includes(target_type) || !allowedReasons.includes(reason) || !target_id || target_id.length > 200) return reply({ error: "Dados da denúncia inválidos" }, 400);
   let reportedUserId: string | null = null;
   if (target_type === "profile") {
    const { data: target } = await db.from("profiles").select("id").eq("id", target_id).maybeSingle();
    if (!target) return reply({ error: "Perfil não encontrado" }, 404);
    reportedUserId = target.id;
   } else if (target_type === "post" || target_type === "story" || target_type === "comment") {
    const table = target_type === "post" ? "posts" : target_type === "story" ? "stories" : "comments";
    const { data: target } = await db.from(table).select("user_id").eq("id", target_id).maybeSingle();
    if (!target) return reply({ error: "Conteúdo não encontrado" }, 404);
    reportedUserId = target.user_id;
   } else if (target_type === "message") {
    const { data: target } = await db.from("messages").select("sender_id,conversation_id").eq("id", target_id).maybeSingle();
    if (!target) return reply({ error: "Mensagem não encontrada" }, 404);
    const { data: membership } = await db.from("conversation_members").select("user_id").eq("conversation_id", target.conversation_id).eq("user_id", user.id).maybeSingle();
    if (!membership) return reply({ error: "Mensagem não encontrada" }, 404);
    reportedUserId = target.sender_id;
   }
   if (reportedUserId === user.id) return reply({ error: "Você não pode denunciar seu próprio conteúdo" }, 400);
   const { count: recentReports, error: rateError } = await db.from("content_reports").select("id", { count: "exact", head: true }).eq("reporter_id", user.id).gte("created_at", new Date(Date.now() - 60 * 60 * 1000).toISOString());
   if (rateError) throw rateError;
   if ((recentReports || 0) >= 10) return reply({ error: "Limite de denúncias por hora atingido. Tente novamente mais tarde." }, 429);
   const assessed = assess(details, reason);
   const { data: report, error } = await db.from("content_reports").insert({ reporter_id: user.id, target_type, target_id, reported_user_id: reportedUserId, reason, details, risk_level: assessed.risk, risk_flags: assessed.flags.map(x => x.category) }).select("*").single();
   if (error) throw error;
   if (assessed.flags.length) {
    await db.from("moderation_flags").insert(assessed.flags.map(x => ({ report_id: report.id, category: x.category, confidence: x.confidence, excerpt: details.slice(0, 500) })));
   }
   const emailStatus = await sendReportEmail(report, user.email || null);
   await db.from("content_reports").update({ email_status: emailStatus, email_sent_at: emailStatus === "sent" ? new Date().toISOString() : null }).eq("id", report.id);
   const moderatorId = "f3299334-e7ad-4f09-b20a-29c65cc9d893";
   const { error: notificationError } = await db.from("notifications").insert({
    recipient_id: moderatorId,
    actor_id: user.id,
    post_id: null,
    notification_type: "moderation_report",
    body: (assessed.risk === "urgent" ? "🚨 PRIORIDADE MÁXIMA · " : "") + "Nova denúncia · " + target_type + " · Protocolo " + report.protocol + " · " + reason
   });
   const moderatorNotificationStatus = notificationError ? "failed" : "sent";
   if (notificationError) console.error("Brilha moderator notification:", notificationError);
   return reply({ ok: true, protocol: report.protocol, status: "pending", email_status: emailStatus, moderator_notification_status: moderatorNotificationStatus, risk_level: assessed.risk, requires_human_review: true });
  }
  if (action === "appeal") {
   const report_id = String(body.report_id || "");
   const reason = String(body.reason || "").trim();
   if (reason.length < 10 || reason.length > 3000) return reply({ error: "A contestação deve ter entre 10 e 3.000 caracteres" }, 400);
   const { data: report } = await db.from("content_reports").select("id,reported_user_id,reporter_id,decision").eq("id", report_id).maybeSingle();
   if (!report || (report.reported_user_id !== user.id && report.reporter_id !== user.id)) return reply({ error: "Denúncia não encontrada" }, 404);
   const { data, error } = await db.from("content_appeals").insert({ report_id, appellant_id: user.id, reason }).select("id,status,created_at").single();
   if (error) throw error;
   return reply({ ok: true, appeal: data });
  }
  if (action === "verification_status") {
   const result = { email_verified: Boolean(user.email_confirmed_at), phone_verified: Boolean(user.phone_confirmed_at), verification_required_for_trust: true };
   for (const [method, verified] of [["email", result.email_verified], ["phone", result.phone_verified]] as const) {
    await db.from("account_verification_events").insert({ user_id: user.id, method, verified });
   }
   return reply(result);
  }
  if (!await isModerator(user)) return reply({ error: "Acesso restrito à moderação" }, 403);
  if (action === "restriction_history") {
   const restrictionActions = ["block_photos","block_account_access","block_stories","block_text_posts","block_chat"];
   const { data, error } = await db.from("moderation_actions").select("id,user_id,report_id,action,reason,starts_at,ends_at,created_at,created_by").in("action", restrictionActions).order("created_at", { ascending: false }).limit(500);
   if (error) throw error;
   const rows = await Promise.all((data || []).map(async item => {
    const { data: profile } = await db.from("profiles").select("username,display_name").eq("id", item.user_id).maybeSingle();
    return { ...item, profile: profile || null, active: new Date(item.starts_at).getTime() <= Date.now() && (!item.ends_at || new Date(item.ends_at).getTime() > Date.now()) };
   }));
   return reply({ restrictions: rows });
  }
  if (action === "apply_restrictions") {
   const targetUserId = String(body.user_id || "");
   const reportId = body.report_id ? String(body.report_id) : null;
   const note = String(body.note || "").trim().slice(0, 2000);
   const allowed = new Set(["block_photos","block_account_access","block_stories","block_text_posts","block_chat"]);
   const requested = Array.isArray(body.restrictions) ? body.restrictions : [];
   if (!targetUserId || requested.length < 1 || requested.length > 5 || note.length < 8) return reply({ error: "Selecione ao menos um bloqueio e informe o motivo." }, 400);
   const unique = new Set();
   for (const item of requested) {
    if (!allowed.has(String(item.action)) || unique.has(String(item.action))) return reply({ error: "Tipo de bloqueio inválido ou repetido." }, 400);
    unique.add(String(item.action));
    if (item.duration_hours !== null && (!Number.isInteger(item.duration_hours) || item.duration_hours < 1 || item.duration_hours > 8760)) return reply({ error: "O prazo deve ser entre 1 e 8.760 horas, ou sem prazo." }, 400);
   }
   if (targetUserId === user.id) return reply({ error: "A moderação não pode aplicar bloqueios à própria conta." }, 400);
   const { data: targetAuth, error: targetError } = await db.auth.admin.getUserById(targetUserId);
   if (targetError || !targetAuth?.user) return reply({ error: "Conta do usuário não encontrada." }, 404);
   const now = new Date();
   const labels: Record<string,string> = {
    block_photos: "bloqueio de publicar fotos",
    block_account_access: "bloqueio de acesso à conta",
    block_stories: "bloqueio de publicar Stories",
    block_text_posts: "bloqueio de publicar textos",
    block_chat: "bloqueio do chat"
   };
   const rows = requested.map((item: any) => ({
    user_id: targetUserId,
    report_id: reportId,
    action: String(item.action),
    reason: note,
    created_by: user.id,
    starts_at: now.toISOString(),
    ends_at: item.duration_hours === null ? null : new Date(now.getTime() + item.duration_hours * 3600000).toISOString()
   }));
   const { data: inserted, error: insertError } = await db.from("moderation_actions").insert(rows).select("id,user_id,report_id,action,reason,starts_at,ends_at,created_at");
   if (insertError) throw insertError;
   const notices = (inserted || []).map(item => {
    const duration = item.ends_at ? " até " + new Date(item.ends_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : " por tempo indeterminado";
    return "A moderação Brilha aplicou " + labels[item.action] + duration + ". Motivo: " + note + " Esta medida segue as Diretrizes da Comunidade Brilha. Você pode consultar as medidas em Segurança e diretrizes.";
   });
   const { error: notificationError } = await db.from("notifications").insert((inserted || []).map((item, i) => ({
    recipient_id: targetUserId, actor_id: user.id, post_id: null, notification_type: "moderation_notice", body: notices[i]
   })));
   if (notificationError) throw notificationError;
   if (unique.has("block_account_access")) {
    await syncAccountAccessBan(targetUserId);
    const email = targetAuth.user.email, key = Deno.env.get("RESEND_API_KEY");
    if (email && key) {
     const mailText = notices[(inserted || []).findIndex(item => item.action === "block_account_access")];
     const mail = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" }, body: JSON.stringify({ from: Deno.env.get("REPORT_FROM_EMAIL") || "Brilha Social <onboarding@resend.dev>", to: [email], subject: "Acesso temporariamente bloqueado — Brilha Social", text: mailText }) });
     if (!mail.ok) console.error("Brilha account restriction email failed:", await mail.text());
    }
   }
   if (reportId) {
    const { error: reportError } = await db.from("content_reports").update({ status: "actioned", decision: "temporary_ban", decision_note: note, reviewed_by: user.id, reviewed_at: now.toISOString() }).eq("id", reportId);
    if (reportError) throw reportError;
   }
   return reply({ ok: true, restrictions: inserted || [], notice: "Bloqueios registrados e avisos encaminhados." });
  }
  if (action === "remove_restriction") {
   const restrictionId = String(body.restriction_id || "");
   if (!restrictionId) return reply({ error: "Bloqueio não informado." }, 400);
   const { data: item, error: itemError } = await db.from("moderation_actions").select("id,user_id,action,reason").eq("id", restrictionId).maybeSingle();
   if (itemError) throw itemError;
   if (!item || !["block_photos","block_account_access","block_stories","block_text_posts","block_chat"].includes(item.action)) return reply({ error: "Bloqueio não encontrado." }, 404);
   const now = new Date().toISOString();
   const { error: updateError } = await db.from("moderation_actions").update({ ends_at: now }).eq("id", restrictionId);
   if (updateError) throw updateError;
   if (item.action === "block_account_access") await syncAccountAccessBan(item.user_id);
   const { error: noticeError } = await db.from("notifications").insert({ recipient_id: item.user_id, actor_id: user.id, post_id: null, notification_type: "moderation_notice", body: "A moderação Brilha retirou uma restrição da sua conta. Consulte Segurança e diretrizes para ver o histórico." });
   if (noticeError) throw noticeError;
   return reply({ ok: true });
  }
  if (action === "queue") {
   const [reportsResult, appealsResult] = await Promise.all([
    db.from("content_reports").select("*").eq("status", "pending").order("created_at", { ascending: false }).limit(200),
    db.from("content_appeals").select("*").order("created_at", { ascending: false }).limit(200)
   ]);
   if (reportsResult.error) throw reportsResult.error;
   if (appealsResult.error) throw appealsResult.error;
   const reports = await Promise.all((reportsResult.data || []).map(async report => ({ ...report, content: await getReportContent(report) })));
   return reply({ reports, appeals: appealsResult.data || [] });
  }
  if (action === "history") {
   const decision = String(body.decision || "");
   if (!["content_removed", "no_violation"].includes(decision)) return reply({ error: "Histórico inválido" }, 400);
   const historyQuery = decision === "content_removed"
    ? db.from("content_reports").select("*").in("decision", ["content_removed", "warning", "temporary_ban", "account_terminated"])
    : db.from("content_reports").select("*").eq("decision", "no_violation");
   const { data, error } = await historyQuery.order("reviewed_at", { ascending: false }).limit(300);
   if (error) throw error;
   const history = await Promise.all((data || []).map(async report => ({ ...report, content: await getReportContent(report) })));
   return reply({ history });
  }
  if (action === "bans") {
   const { data, error } = await db.from("moderation_actions").select("*").in("action", ["temporary_ban", "account_terminated", "suspension", "block_account_access"]).order("created_at", { ascending: false }).limit(300);
   if (error) throw error;
   const bans = await Promise.all((data || []).map(async item => {
    const { data: profile } = await db.from("profiles").select("username,display_name").eq("id", item.user_id).maybeSingle();
    return { ...item, profile: profile || null, permanent: item.action === "account_terminated", active: item.action === "account_terminated" || !item.ends_at || new Date(item.ends_at).getTime() > Date.now() };
   }));
   return reply({ bans });
  }
  if (action === "review_appeal") {
   const appeal_id = String(body.appeal_id || "");
   const status = String(body.status || "");
   if (!["accepted","rejected","reviewing"].includes(status)) return reply({ error: "Status inválido" }, 400);
   const { data, error } = await db.from("content_appeals").update({ status, reviewer_id: user.id, reviewer_note: String(body.note || "").slice(0,2000), reviewed_at: new Date().toISOString() }).eq("id", appeal_id).select("*").single();
   if (error) throw error;
   if (status === "accepted") {
    const reportId = data.report_id;
    const { data: actions, error: actionsError } = await db.from("moderation_actions").select("user_id,action").eq("report_id", reportId);
    if (actionsError) throw actionsError;
    const { error: closeActionsError } = await db.from("moderation_actions").update({ ends_at: new Date().toISOString() }).eq("report_id", reportId);
    if (closeActionsError) throw closeActionsError;
    for (const item of actions || []) {
     if (item.action === "block_account_access") await syncAccountAccessBan(item.user_id);
     else if (["temporary_restriction","suspension","temporary_ban"].includes(item.action)) {
      const { error: unbanError } = await db.auth.admin.updateUserById(item.user_id, { ban_duration: "none" });
      if (unbanError) throw unbanError;
     }
    }
   }
   return reply({ appeal: data });
  }
  if (action === "decide_report") {
   const report_id = String(body.report_id || ""), decision = String(body.decision || "");
   if (!["no_violation","content_removed","warning","temporary_ban","account_terminated"].includes(decision)) return reply({ error: "Decisão inválida" }, 400);
   const { data: report, error: fetchError } = await db.from("content_reports").select("*").eq("id", report_id).single();
   if (fetchError) throw fetchError;
   const note = String(body.note || "").trim().slice(0,2000);
   if (decision !== "no_violation" && note.length < 8) return reply({ error: "Inclua uma observação para o usuário." }, 400);
   let days = null;
   if (decision === "temporary_ban") {
    const period = String(body.ban_period || "");
    if (period === "one_week") days = 7;
    else if (period === "three_months") days = 90;
    else return reply({ error: "Escolha 1 semana ou 3 meses." }, 400);
   }
   const { data: updated, error } = await db.from("content_reports").update({
    status: decision === "no_violation" ? "dismissed" : "actioned", decision, decision_note: note || null,
    reviewed_by: user.id, reviewed_at: new Date().toISOString()
   }).eq("id", report_id).select("*").single();
   if (error) throw error;
   const ownerId = report.reported_user_id || null;
   const heading = decision === "content_removed" ? "Sua publicação foi removida" : decision === "warning" ? "Aviso de moderação" : decision === "temporary_ban" ? "Suspensão temporária da conta" : decision === "account_terminated" ? "Encerramento permanente da conta" : "";
   const durationText = days === 7 ? "1 semana" : days === 90 ? "3 meses" : "";
   const notice = heading + "\n\n" + note + (durationText ? "\n\nPrazo: " + durationText + "." : "") +
    "\n\nEsta medida foi aplicada após análise de uma denúncia e considera as Diretrizes da Comunidade Brilha. Respeite as regras de convivência, segurança, privacidade e direitos de outras pessoas. Se acredita que houve um engano, utilize o canal de contestação disponível no aplicativo.";
   if (decision === "content_removed") {
    const table = report.target_type === "post" ? "posts" : report.target_type === "story" ? "stories" : report.target_type === "comment" ? "comments" : report.target_type === "message" ? "messages" : null;
    if (table) { const { error: removeError } = await db.from(table).delete().eq("id", report.target_id); if (removeError) throw removeError; }
   }
   if (ownerId && decision !== "no_violation") {
    const actionName = decision;
    const endsAt = days ? new Date(Date.now() + days * 86400000).toISOString() : null;
    const { error: actionError } = await db.from("moderation_actions").insert({ user_id: ownerId, report_id, action: actionName, reason: note, created_by: user.id, ends_at: endsAt });
    if (actionError) throw actionError;
    if (decision === "temporary_ban") {
     const { error: banError } = await db.auth.admin.updateUserById(ownerId, { ban_duration: String(days * 24) + "h" });
     if (banError) throw banError;
    }
    const { data: authData } = await db.auth.admin.getUserById(ownerId);
    const email = authData?.user?.email, key = Deno.env.get("RESEND_API_KEY");
    if (email && key && (decision === "temporary_ban" || decision === "account_terminated")) {
     const mail = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" }, body: JSON.stringify({ from: Deno.env.get("REPORT_FROM_EMAIL") || "Brilha Social <onboarding@resend.dev>", to: [email], subject: "Aviso importante — Brilha Social", text: notice }) });
     if (!mail.ok) console.error("Moderation email failed:", await mail.text());
    }
    if (decision === "account_terminated") {
     const { error: terminationError } = await db.rpc("brila_terminate_user", { p_user_id: ownerId, p_report_id: report_id, p_created_by: user.id, p_reason: note });
     if (terminationError) throw terminationError;
    } else {
     const { error: notificationError } = await db.from("notifications").insert({ recipient_id: ownerId, actor_id: user.id, post_id: null, notification_type: "moderation_notice", body: notice });
     if (notificationError) throw notificationError;
    }
   }
   return reply({ report: updated, note: "Decisão registrada e aviso encaminhado quando aplicável." });
  }
  return reply({ error: "Ação inválida" }, 400);
 } catch (e) {
  console.error("brilha-moderation:", e);
  return reply({ error: "Falha ao processar solicitação" }, 500);
 }
});