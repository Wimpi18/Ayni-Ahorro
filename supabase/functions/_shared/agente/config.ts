// Lee la configuración de las Edge Functions desde los secretos de Supabase.
// Ver supabase/functions/.env.example.

function requerido(nombre: string): string {
  const valor = Deno.env.get(nombre)?.trim();
  if (!valor) throw new Error(`Falta el secreto ${nombre}`);
  return valor;
}

function opcional(nombre: string, porDefecto = ""): string {
  return Deno.env.get(nombre)?.trim() || porDefecto;
}

function lista(nombre: string): string[] {
  return opcional(nombre).split(",").map((v) => v.trim()).filter(Boolean);
}

export function leerConfigComun() {
  const esfuerzo = opcional("AGENTE_ESFUERZO", "low");
  if (!["low", "medium", "high"].includes(esfuerzo)) {
    throw new Error("AGENTE_ESFUERZO debe ser low, medium o high");
  }
  const proveedor = opcional("AGENTE_PROVEEDOR", "gemini");
  if (proveedor !== "gemini" && proveedor !== "claude") {
    throw new Error("AGENTE_PROVEEDOR debe ser gemini o claude");
  }
  const tope = Number(opcional("TOPE_DIARIO_MENSAJES", "500"));
  if (!Number.isInteger(tope) || tope < 1) throw new Error("TOPE_DIARIO_MENSAJES debe ser un entero positivo");

  return {
    supabaseUrl: requerido("SUPABASE_URL"),
    supabaseServiceKey: requerido("SUPABASE_SERVICE_ROLE_KEY"),
    proveedor: proveedor as "gemini" | "claude",
    apiKey: requerido(proveedor === "gemini" ? "GEMINI_API_KEY" : "ANTHROPIC_API_KEY"),
    // Vacío: cada adaptador usa su modelo por defecto.
    modelo: opcional("AGENTE_MODELO") || undefined,
    esfuerzo: esfuerzo as "low" | "medium" | "high",
    // Opcional mientras la app no esté publicada.
    urlRegistro: opcional("URL_REGISTRO"),
    topeDiario: tope,
    resendApiKey: requerido("RESEND_API_KEY"),
    avisoEmailPara: lista("AVISO_EMAIL_PARA"),
    avisoEmailDe: opcional("AVISO_EMAIL_DE", "Agente Ayni <onboarding@resend.dev>"),
  };
}

export function leerConfigWeb() {
  return { ...leerConfigComun(), origenesPermitidos: lista("ORIGENES_PERMITIDOS") };
}

export function leerConfigWhatsapp() {
  return {
    ...leerConfigComun(),
    verifyToken: requerido("WHATSAPP_VERIFY_TOKEN"),
    appSecret: requerido("WHATSAPP_APP_SECRET"),
    accessToken: requerido("WHATSAPP_ACCESS_TOKEN"),
    phoneNumberId: requerido("WHATSAPP_PHONE_NUMBER_ID"),
    graphVersion: opcional("WHATSAPP_GRAPH_VERSION", "v23.0"),
  };
}
