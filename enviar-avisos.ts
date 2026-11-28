// Función de Supabase: envía las notificaciones de la bitácora de la moto.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
let vapidError = "";
try {
  webpush.setVapidDetails(
    Deno.env.get("VAPID_SUBJECT")!,
    Deno.env.get("VAPID_PUBLIC")!,
    Deno.env.get("VAPID_PRIVATE")!,
  );
} catch (e) {
  vapidError = String(e);
}

// deno-lint-ignore no-explicit-any
async function enviar(subs: any[], payload: unknown, errores: string[] = []): Promise<number> {
  let ok = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload),
      );
      ok++;
    } catch (e) {
      // deno-lint-ignore no-explicit-any
      const err = e as any;
      const code = err.statusCode;
      errores.push(`código ${code ?? "?"}: ${String(err.body ?? err.message ?? err).slice(0, 120)}`);
      if (code === 404 || code === 410) {
        await admin.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
      }
    }
  }
  return ok;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (vapidError) return json({ error: "Claves VAPID mal configuradas (revisa los Secrets): " + vapidError }, 500);
  const body = await req.json().catch(() => ({}));

  // Aviso de prueba: lo pide una persona con sesión iniciada, solo para sus propios teléfonos
  if (body.test) {
    const token = (req.headers.get("authorization") || "").replace("Bearer ", "");
    const { data } = await admin.auth.getUser(token);
    if (!data?.user) return json({ error: "No autorizado" }, 401);
    const { data: subs } = await admin.from("push_subscriptions").select("*").eq("user_id", data.user.id);
    const errores: string[] = [];
    const n = await enviar(subs ?? [], { title: "Bitácora de la moto", body: "✅ Los avisos funcionan", tag: "prueba" }, errores);
    return json({ enviados: n, suscripciones: (subs ?? []).length, errores });
  }

  // Aviso diario: lo llama la tarea programada con una clave secreta
  if (req.headers.get("x-cron-secret") !== Deno.env.get("CRON_SECRET")) return json({ error: "No autorizado" }, 401);

  const hoy = new Date().toISOString().slice(0, 10);
  const { data: rems } = await admin.from("reminders").select("id,user_id,due,title");
  let enviados = 0;
  for (const r of rems ?? []) {
    const d = Math.round((Date.parse(r.due) - Date.parse(hoy)) / 864e5);
    if (!(d === 0 || d === 1 || d === 7 || (d < 0 && d % 7 === 0))) continue;
    const texto = d === 0 ? "toca HOY" : d === 1 ? "toca MAÑANA" : d === 7 ? "toca en 7 días" : "sigue pendiente";
    const { data: subs } = await admin.from("push_subscriptions").select("*").eq("user_id", r.user_id);
    enviados += await enviar(subs ?? [], {
      title: "Mantenimiento de tu moto",
      body: `${r.title} - ${texto}`,
      tag: `rem-${r.id}`,
    });
  }
  return json({ enviados });
});