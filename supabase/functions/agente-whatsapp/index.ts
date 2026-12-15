// Webhook de WhatsApp Cloud API.
// GET: verificación del webhook que hace Meta al configurarlo.
// POST: mensajes entrantes. Se valida la firma X-Hub-Signature-256 con el App Secret,
// se responde 200 enseguida y la respuesta del agente se envía en segundo plano.
// Se despliega con --no-verify-jwt: Meta no manda un JWT de Supabase.
import { AlmacenSupabase } from "../_shared/agente/almacen-supabase.ts";
import { crearAvisadorResend } from "../_shared/agente/avisador-resend.ts";
import { leerConfigWhatsapp } from "../_shared/agente/config.ts";
import { construirInstrucciones } from "../_shared/agente/conocimiento.ts";
import { conversar } from "../_shared/agente/conversar.ts";
import { crearModelo } from "../_shared/agente/modelo.ts";
import { TEXTOS } from "../_shared/agente/nucleo.ts";

declare const EdgeRuntime: { waitUntil(promesa: Promise<unknown>): void } | undefined;

const config = leerConfigWhatsapp();
const almacen = new AlmacenSupabase(config.supabaseUrl, config.supabaseServiceKey);
const modelo = crearModelo(config);
const avisador = crearAvisadorResend({
  apiKey: config.resendApiKey,
  de: config.avisoEmailDe,
  para: config.avisoEmailPara,
});
const instrucciones = construirInstrucciones({ urlRegistro: config.urlRegistro });

const SOLO_TEXTO =
  "Por ahora solo puedo leer mensajes de texto 🙂 ¿Me escribes tu consulta? Si necesitas mandar una foto o un audio, te paso con alguien del equipo.";

async function firmaValida(cuerpo: string, firma: string | null): Promise<boolean> {
  if (!firma?.startsWith("sha256=")) return false;
  const clave = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(config.appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", clave, new TextEncoder().encode(cuerpo)));
  const esperado = "sha256=" + Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
  if (esperado.length !== firma.length) return false;
  let diferencia = 0;
  for (let i = 0; i < esperado.length; i++) diferencia |= esperado.charCodeAt(i) ^ firma.charCodeAt(i);
  return diferencia === 0;
}

async function enviarTexto(para: string, texto: string): Promise<void> {
  const res = await fetch(
    `https://graph.facebook.com/${config.graphVersion}/${config.phoneNumberId}/messages`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${config.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: para,
        type: "text",
        text: { body: texto, preview_url: true },
      }),
    },
  );
  if (!res.ok) throw new Error(`WhatsApp respondió ${res.status}: ${await res.text()}`);
}

interface MensajeEntrante {
  from: string;
  id: string;
  type: string;
  text?: { body?: string };
}

async function atender(m: MensajeEntrante): Promise<void> {
  try {
    if (await almacen.existeMensajeExterno(m.id)) return; // Meta reenvió el mismo aviso.
    if (m.type !== "text") {
      await enviarTexto(m.from, SOLO_TEXTO);
      return;
    }
    const conversacion = await almacen.obtenerOCrearWhatsapp(m.from);
    const resultado = await conversar({
      almacen,
      avisador,
      modelo,
      instrucciones,
      conversacion,
      mensaje: m.text?.body ?? "",
      idExterno: m.id,
      topeDiario: config.topeDiario,
    });
    await enviarTexto(m.from, resultado.texto);
  } catch (error) {
    console.error("agente-whatsapp", error);
    try {
      await enviarTexto(m.from, TEXTOS.error);
    } catch (errorEnvio) {
      console.error("agente-whatsapp: no se pudo enviar la disculpa", errorEnvio);
    }
  }
}

function mensajesDelAviso(datos: unknown): MensajeEntrante[] {
  const mensajes: MensajeEntrante[] = [];
  const entradas = (datos as { entry?: unknown[] })?.entry ?? [];
  for (const entrada of entradas) {
    for (const cambio of (entrada as { changes?: unknown[] })?.changes ?? []) {
      const valor = (cambio as { value?: Record<string, unknown> })?.value;
      const metadata = valor?.metadata as { phone_number_id?: string } | undefined;
      if (metadata?.phone_number_id !== config.phoneNumberId) continue;
      for (const m of (valor?.messages as MensajeEntrante[] | undefined) ?? []) {
        if (typeof m?.from === "string" && /^[0-9]{6,20}$/.test(m.from) && typeof m.id === "string") {
          mensajes.push(m);
        }
      }
    }
  }
  return mensajes;
}

Deno.serve(async (req) => {
  const url = new URL(req.url);

  if (req.method === "GET") {
    const modo = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const desafio = url.searchParams.get("hub.challenge");
    if (modo === "subscribe" && token === config.verifyToken && desafio) {
      return new Response(desafio, { status: 200 });
    }
    return new Response("Prohibido", { status: 403 });
  }

  if (req.method !== "POST") return new Response("Método no permitido", { status: 405 });

  const cuerpo = await req.text();
  if (!(await firmaValida(cuerpo, req.headers.get("X-Hub-Signature-256")))) {
    return new Response("Firma inválida", { status: 401 });
  }

  let datos: unknown;
  try {
    datos = JSON.parse(cuerpo);
  } catch {
    return new Response("JSON inválido", { status: 400 });
  }

  // Los avisos de estado (entregado, leído) no traen mensajes y se ignoran.
  const trabajo = Promise.all(mensajesDelAviso(datos).map(atender));
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(trabajo);
  else await trabajo;
  return new Response("ok", { status: 200 });
});
