// Adaptador del modelo: llama a la API de Claude y devuelve un ResultadoModelo.
// Corre en Deno (Edge Functions de Supabase).
import Anthropic from "npm:@anthropic-ai/sdk@1.20.0";
import {
  type Canal,
  type EntradaModelo,
  ESQUEMA_SALIDA,
  type Modelo,
  parsearSalida,
  type ResultadoModelo,
} from "./nucleo.ts";

type Esfuerzo = "low" | "medium" | "high";

export interface ConfigClaude {
  apiKey: string;
  /** Por defecto claude-opus-5-5. */
  modelo?: string;
  /** Por defecto "low": en chat responde rápido y suele alcanzar. */
  esfuerzo?: Esfuerzo;
}

const NOTA_CANAL: Record<Canal, string> = {
  web: "Canal de esta conversación: chat web. No tienes el número de la persona: pídele su nombre y su WhatsApp antes de derivar.",
  whatsapp: "Canal de esta conversación: WhatsApp. Ya tienes su número; no hace falta pedírselo para derivar.",
};

export function crearModeloClaude(config: ConfigClaude): Modelo {
  const cliente = new Anthropic({ apiKey: config.apiKey, timeout: 30_000, maxRetries: 1 });
  const modelo = config.modelo ?? "claude-opus-5-5";
  const esfuerzo = config.esfuerzo ?? "low";

  return {
    async generar(entrada: EntradaModelo): Promise<ResultadoModelo> {
      try {
        const respuesta = await cliente.beta.messages.create({
          model: modelo,
          max_tokens: 4000,
          // Si un clasificador de seguridad rechaza la consulta, la API la reintenta
          // con el modelo de respaldo recomendado, dentro de la misma llamada.
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          system: [
            // Las instrucciones no cambian entre conversaciones: quedan en caché.
            { type: "text", text: entrada.instrucciones, cache_control: { type: "ephemeral" } },
            { type: "text", text: NOTA_CANAL[entrada.canal] },
          ],
          messages: entrada.mensajes,
          output_config: {
            effort: esfuerzo,
            format: { type: "json_schema", schema: ESQUEMA_SALIDA },
          },
        });

        if (respuesta.stop_reason === "refusal") return { tipo: "rechazo" };
        if (respuesta.stop_reason === "max_tokens") {
          return { tipo: "error", detalle: "La respuesta se cortó por max_tokens" };
        }

        const texto = respuesta.content
          .flatMap((bloque) => (bloque.type === "text" ? [bloque.text] : []))
          .join("");
        const salida = parsearSalida(texto);
        if (!salida) return { tipo: "error", detalle: "Salida del modelo inválida" };
        return { tipo: "ok", salida };
      } catch (error) {
        if (error instanceof Anthropic.RateLimitError) {
          return { tipo: "error", detalle: "Límite de uso de la API" };
        }
        if (error instanceof Anthropic.APIError) {
          return { tipo: "error", detalle: `API ${error.status}: ${error.message}` };
        }
        return { tipo: "error", detalle: String(error) };
      }
    },
  };
}
