import { NextRequest, NextResponse } from "next/server";
import { ipDePeticion, limitePorIp } from "@/lib/limiteIp";
import { crearClienteAdmin } from "@/lib/supabase/admin";

// Telegram llama a esto por cada mensaje que le mandan al bot. Lo único que
// nos importa: "/start <token>", el deep-link que arma la pantalla de Mi
// Empresa (t.me/<bot>?start=<token>, ver /api/telegram/generar-codigo) --
// vincula el chat_id real del dueño del negocio a su empresa, sin que nunca
// tengamos que pedirle su usuario de Telegram a mano. El token (no el
// empresaId crudo, que no es secreto) es la prueba de que quien lo generó ya
// estaba logueado como dueño/admin de esa empresa -- de un solo uso y expira
// a los 10 minutos.
export async function POST(req: NextRequest) {
  if (!limitePorIp(ipDePeticion(req), 60)) {
    return NextResponse.json({ error: "Demasiadas peticiones" }, { status: 429 });
  }

  // Telegram manda este header con el secret_token configurado en setWebhook.
  // Si todavía no está puesto TELEGRAM_WEBHOOK_SECRET, el webhook rechaza
  // todo en vez de aceptarlo sin validar nada (fail-closed, no fail-open).
  const secreto = req.headers.get("x-telegram-bot-api-secret-token");
  if (!process.env.TELEGRAM_WEBHOOK_SECRET || secreto !== process.env.TELEGRAM_WEBHOOK_SECRET) {
    return NextResponse.json({ error: "Token inválido" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const texto: string | undefined = body?.message?.text;
  const chatId = body?.message?.chat?.id;

  if (texto?.startsWith("/start ") && chatId) {
    const token = texto.slice("/start ".length).trim();
    const admin = crearClienteAdmin();
    const { data: empresa } = await admin
      .from("empresas")
      .select("id")
      .eq("telegram_link_token", token)
      .gt("telegram_link_token_exp", new Date().toISOString())
      .single();
    if (empresa) {
      // Se limpia el token al usarlo: de un solo uso, no se puede reutilizar
      // el mismo link para vincular otro chat después.
      await admin.from("empresas").update({ telegram_chat_id: String(chatId), telegram_link_token: null, telegram_link_token_exp: null }).eq("id", empresa.id);
      await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text: "Listo, tu negocio ya está conectado. Acá te vamos a avisar de clientes inactivos y otras alertas de Frondix." }),
      });
    }
  }

  return NextResponse.json({ ok: true });
}
