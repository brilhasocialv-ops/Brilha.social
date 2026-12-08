import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default || "";
const db = createClient(url, service, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "https://brilha-social.vercel.app", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-api-version", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const patterns: [string, RegExp, number][] = [
 ["threat", /\b(vou te matar|vou matar você|ameaç[ao]|te encontrar e acabar)\b/i, .95],
 ["hate", /\b(morte a|extermin(ar|em)|inferior por ser|raça imunda)\b/i, .9],
 ["harassment", /\b(vou te perseguir|não vou te deixar em paz|vou divulgar seus dados)\b/i, .82],
 ["scam", /\b(pague agora|senha do banco|pix garantido|clique para receber prêmio)\b/i, .75],
 ["spam", /(https?:\/\/[^ ]+\s*){4,}/i, .7]
];
function assess(text: string) {
 const flags = patterns.filter(([, re]) => re.test(text)).map(([category,, confidence]) => ({ category, confidence }));
 return { flags, risk: flags.some(x => x.confidence >= .9) ? "urgent" : flags.length ? "elevated" : "normal" };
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
   const assessed = assess(details);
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
    body: "Nova denúncia · " + target_type + " · Protocolo " + report.protocol + " · " + reason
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
   const { data, error } = await db.from("moderation_actions").select("*").in("action", ["temporary_ban", "account_terminated", "suspension"]).order("created_at", { ascending: false }).limit(300);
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
     if (["temporary_restriction","suspension"].includes(item.action)) {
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
   let updated: any = null;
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
   // A denúncia só sai da fila depois que todas as etapas da decisão forem concluídas.
   const { data: finalizedReport, error: finalizeError } = await db.from("content_reports").update({
    status: decision === "no_violation" ? "dismissed" : "actioned",
    decision,
    decision_note: note || null,
    reviewed_by: user.id,
    reviewed_at: new Date().toISOString()
   }).eq("id", report_id).eq("status", "pending").select("*").single();
   if (finalizeError) throw finalizeError;
   updated = finalizedReport;
   return reply({ report: updated, note: "Decisão registrada e aviso encaminhado quando aplicável." });
  }
  return reply({ error: "Ação inválida" }, 400);
 } catch (e) {
  console.error("brilha-moderation:", e);
  return reply({ error: "Falha ao processar solicitação" }, 500);
 }
});