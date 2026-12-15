// Endpoint del chat web de la landing.
// POST { conversacionId?: string, mensaje: string, utm?: Record<string, string> }
//   -> { conversacionId, respuesta, derivada }
// Se despliega con --no-verify-jwt: lo llama el navegador sin sesión. Se protege con
// la lista de orígenes permitidos, los límites por conversación y el tope diario.
import { AlmacenSupabase } from "../_shared/agente/almacen-supabase.ts";
import { crearAvisadorResend } from "../_shared/agente/avisador-resend.ts";
import { leerConfigWeb } from "../_shared/agente/config.ts";
import { construirInstrucciones } from "../_shared/agente/conocimiento.ts";
import { conversar } from "../_shared/agente/conversar.ts";
import { crearModelo } from "../_shared/agente/modelo.ts";
import { TEXTOS } from "../_shared/agente/nucleo.ts";

const config = leerConfigWeb();
const almacen = new AlmacenSupabase(config.supabaseUrl, config.supabaseServiceKey);
const modelo = crearModelo(config);
const avisador = crearAvisadorResend({
  apiKey: config.resendApiKey,
  de: config.avisoEmailDe,
  para: config.avisoEmailPara,
});
const instrucciones = construirInstrucciones({ urlRegistro: config.urlRegistro });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLAVES_UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];

function limpiarUtm(utm: unknown): Record<string, string> {
  if (typeof utm !== "object" || utm === null) return {};
  const limpio: Record<string, string> = {};
  for (const clave of CLAVES_UTM) {
    const valor = (utm as Record<string, unknown>)[clave];
    if (typeof valor === "string" && valor.trim()) limpio[clave] = valor.trim().slice(0, 100);
  }
  return limpio;
}

function cabecerasCors(origen: string | null): Record<string, string> {
  const permitido = origen !== null && config.origenesPermitidos.includes(origen);
  return {
    ...(permitido ? { "Access-Control-Allow-Origin": origen } : {}),
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info",
    Vary: "Origin",
  };
}

function json(cuerpo: unknown, estado: number, cors: Record<string, string>) {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  const origen = req.headers.get("Origin");
  const cors = cabecerasCors(origen);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405, cors);
  if (origen === null || !config.origenesPermitidos.includes(origen)) {
    return json({ error: "Origen no permitido" }, 403, cors);
  }

  let cuerpo: Record<string, unknown>;
  try {
    cuerpo = await req.json();
  } catch {
    return json({ error: "JSON inválido" }, 400, cors);
  }

  try {
    const id = typeof cuerpo.conversacionId === "string" && UUID.test(cuerpo.conversacionId)
      ? cuerpo.conversacionId
      : null;
    const conversacion = (id && await almacen.obtenerConversacionWeb(id)) ||
      await almacen.crearConversacionWeb(limpiarUtm(cuerpo.utm));

    const resultado = await conversar({
      almacen,
      avisador,
      modelo,
      instrucciones,
      conversacion,
      mensaje: cuerpo.mensaje,
      topeDiario: config.topeDiario,
    });
    return json(
      { conversacionId: conversacion.id, respuesta: resultado.texto, derivada: resultado.derivada },
      200,
      cors,
    );
  } catch (error) {
    console.error("agente-web", error);
    return json({ error: "Error interno", respuesta: TEXTOS.error }, 500, cors);
  }
});
