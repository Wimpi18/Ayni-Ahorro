// Elige el proveedor del modelo según el secreto AGENTE_PROVEEDOR.
import { crearModeloClaude } from "./modelo-claude.ts";
import { crearModeloGemini } from "./modelo-gemini.ts";
import type { Modelo } from "./nucleo.ts";

export function crearModelo(config: {
  proveedor: "gemini" | "claude";
  apiKey: string;
  modelo?: string;
  esfuerzo: "low" | "medium" | "high";
}): Modelo {
  if (config.proveedor === "claude") {
    return crearModeloClaude({ apiKey: config.apiKey, modelo: config.modelo, esfuerzo: config.esfuerzo });
  }
  return crearModeloGemini({ apiKey: config.apiKey, modelo: config.modelo });
}
