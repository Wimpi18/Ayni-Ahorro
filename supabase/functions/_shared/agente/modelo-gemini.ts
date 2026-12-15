// Adaptador del modelo para Google Gemini (plan gratis de Google AI Studio).
// Ojo: en el plan gratis, Google usa las conversaciones para mejorar sus productos
// y pueden leerlas personas de Google. Ver la página de privacidad.
// Corre en Deno (Edge Functions de Supabase).
import { GoogleGenAI } from "npm:@google/genai@3.9.0";
import {
  type Canal,
  type EntradaModelo,
  ESQUEMA_SALIDA,
  type Modelo,
  parsearSalida,
  type ResultadoModelo,
} from "./nucleo.ts";

export interface ConfigGemini {
  apiKey: string;
  /**
   * Por defecto gemini-3.5-flash-lite: con la clave gratis responde en ~2 s.
   * (Probado el 15/12/2026: gemini-3.8-flash no respondía en 90 s y gemini-3.5-flash tardaba ~19 s.)
   */
  modelo?: string;
}

const NOTA_CANAL: Record<Canal, string> = {
  web: "Canal de esta conversación: chat web. No tienes el número de la persona: pídele su nombre y su WhatsApp antes de derivar.",
  whatsapp: "Canal de esta conversación: WhatsApp. Ya tienes su número; no hace falta pedírselo para derivar.",
};

export function crearModeloGemini(config: ConfigGemini): Modelo {
  // Límite de 25 s: si el modelo se cuelga, el agente pide disculpas en vez de dejar esperando.
  const cliente = new GoogleGenAI({ apiKey: config.apiKey, httpOptions: { timeout: 25_000 } });
  const modelo = config.modelo ?? "gemini-3.5-flash-lite";

  return {
    async generar(entrada: EntradaModelo): Promise<ResultadoModelo> {
      try {
        const respuesta = await cliente.models.generateContent({
          model: modelo,
          contents: entrada.mensajes.map((m) => ({
            role: m.role === "assistant" ? "model" : "user",
            parts: [{ text: m.content }],
          })),
          config: {
            systemInstruction: `${entrada.instrucciones}\n\n${NOTA_CANAL[entrada.canal]}`,
            responseMimeType: "application/json",
            responseJsonSchema: ESQUEMA_SALIDA,
            maxOutputTokens: 4000,
          },
        });

        if (respuesta.promptFeedback?.blockReason) return { tipo: "rechazo" };
        const fin = respuesta.candidates?.[0]?.finishReason;
        if (fin === "SAFETY" || fin === "PROHIBITED_CONTENT" || fin === "BLOCKLIST") {
          return { tipo: "rechazo" };
        }
        if (fin === "MAX_TOKENS") {
          return { tipo: "error", detalle: "La respuesta se cortó por maxOutputTokens" };
        }

        const salida = parsearSalida(respuesta.text ?? "");
        if (!salida) return { tipo: "error", detalle: `Salida del modelo inválida (fin: ${fin ?? "?"})` };
        return { tipo: "ok", salida };
      } catch (error) {
        // Con la cuota gratis agotada, Gemini responde 429: el agente pide disculpas
        // y ofrece WhatsApp (ver TEXTOS.error en nucleo.ts).
        return { tipo: "error", detalle: String(error) };
      }
    },
  };
}
