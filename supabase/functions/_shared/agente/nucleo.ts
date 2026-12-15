// Núcleo del agente: no sabe de canales, base de datos ni proveedores.
// Recibe el historial y el mensaje nuevo, consulta al modelo y decide qué responder.
// Sin dependencias de Deno ni de Supabase, para poder probarlo con Node.

export type Canal = "web" | "whatsapp";

export interface MensajeHistorial {
  rol: "usuario" | "agente";
  texto: string;
}

export const MOTIVOS = [
  "ninguno",
  "pide_persona",
  "sin_respuesta",
  "dinero_o_legal",
  "queja",
  "problema_en_grupo",
] as const;
export type Motivo = (typeof MOTIVOS)[number];

export interface SalidaModelo {
  respuesta: string;
  derivar: boolean;
  motivo: Motivo;
  resumen: string;
  nombre: string;
  contacto: string;
}

/** Esquema JSON de la salida, para las salidas estructuradas de la API. */
export const ESQUEMA_SALIDA = {
  type: "object",
  properties: {
    respuesta: { type: "string" },
    derivar: { type: "boolean" },
    motivo: { type: "string", enum: [...MOTIVOS] },
    resumen: { type: "string" },
    nombre: { type: "string" },
    contacto: { type: "string" },
  },
  required: ["respuesta", "derivar", "motivo", "resumen", "nombre", "contacto"],
  additionalProperties: false,
} as const;

export type ResultadoModelo =
  | { tipo: "ok"; salida: SalidaModelo }
  | { tipo: "rechazo" }
  | { tipo: "error"; detalle: string };

export interface EntradaModelo {
  instrucciones: string;
  canal: Canal;
  mensajes: MensajeClaude[];
}

export interface Modelo {
  generar(entrada: EntradaModelo): Promise<ResultadoModelo>;
}

export interface MensajeClaude {
  role: "user" | "assistant";
  content: string;
}

export const LIMITES = {
  /** Caracteres máximos de un mensaje de la persona. */
  largoMaxMensaje: 1000,
  /** Mensajes del historial que se envían al modelo. */
  historialMax: 20,
  /** Mensajes de la persona por conversación antes de cortar. */
  mensajesMaxPorConversacion: 40,
} as const;

export const TEXTOS = {
  vacio: "No me llegó ningún texto. ¿Me cuentas en qué te ayudo? 🙂",
  muyLargo:
    "Tu mensaje es un poco largo para mí. ¿Me lo puedes resumir en pocas líneas?",
  limite:
    "Ya hablamos bastante por aquí 🙂 Para seguir, lo mejor es que te atienda una persona del equipo por WhatsApp.",
  error:
    "Perdón, tuve un problema para responderte. ¿Lo intentas de nuevo en un momento? Si prefieres, escríbenos por WhatsApp.",
  rechazo:
    "Con eso no te puedo ayudar, pero cualquier duda sobre Ayni Ahorro te la respondo con gusto. ¿Qué te gustaría saber?",
} as const;

export type Validacion = { ok: true; texto: string } | { ok: false; respuesta: string };

export function validarMensaje(texto: unknown): Validacion {
  if (typeof texto !== "string") return { ok: false, respuesta: TEXTOS.vacio };
  const limpio = texto.trim();
  if (limpio.length === 0) return { ok: false, respuesta: TEXTOS.vacio };
  if (limpio.length > LIMITES.largoMaxMensaje) {
    return { ok: false, respuesta: TEXTOS.muyLargo };
  }
  return { ok: true, texto: limpio };
}

/** Convierte el historial al formato de la API: empieza con la persona y alterna roles. */
export function aMensajesClaude(historial: MensajeHistorial[]): MensajeClaude[] {
  const recientes = historial.slice(-LIMITES.historialMax);
  const primero = recientes.findIndex((m) => m.rol === "usuario");
  if (primero === -1) return [];
  const mensajes: MensajeClaude[] = [];
  for (const m of recientes.slice(primero)) {
    const role = m.rol === "usuario" ? "user" : "assistant";
    const anterior = mensajes[mensajes.length - 1];
    if (anterior && anterior.role === role) {
      anterior.content += `\n\n${m.texto}`;
    } else {
      mensajes.push({ role, content: m.texto });
    }
  }
  return mensajes;
}

/** Valida el JSON que devuelve el modelo. Devuelve null si no cumple el esquema. */
export function parsearSalida(json: string): SalidaModelo | null {
  let datos: unknown;
  try {
    datos = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof datos !== "object" || datos === null) return null;
  const d = datos as Record<string, unknown>;
  const esTexto = (v: unknown): v is string => typeof v === "string";
  if (
    !esTexto(d.respuesta) || d.respuesta.trim() === "" ||
    typeof d.derivar !== "boolean" ||
    !esTexto(d.motivo) || !(MOTIVOS as readonly string[]).includes(d.motivo) ||
    !esTexto(d.resumen) || !esTexto(d.nombre) || !esTexto(d.contacto)
  ) {
    return null;
  }
  return {
    respuesta: d.respuesta.trim(),
    derivar: d.derivar,
    motivo: d.motivo as Motivo,
    resumen: d.resumen.trim(),
    nombre: d.nombre.trim(),
    contacto: d.contacto.trim(),
  };
}

export type Origen = "modelo" | "validacion" | "limite" | "rechazo" | "error";

export interface Respuesta {
  texto: string;
  derivar: boolean;
  motivo: Motivo;
  resumen: string;
  nombre: string;
  contacto: string;
  origen: Origen;
  /** Texto de la persona ya validado, para guardarlo. Vacío si no pasó la validación. */
  mensajeGuardable: string;
  /** Detalle técnico cuando el modelo falló, para los logs. */
  detalleError?: string;
}

export interface EntradaResponder {
  modelo: Modelo;
  instrucciones: string;
  canal: Canal;
  /** Historial previo, sin el mensaje nuevo. */
  historial: MensajeHistorial[];
  mensaje: unknown;
}

function sinDerivar(texto: string, origen: Origen, mensajeGuardable = ""): Respuesta {
  return {
    texto,
    derivar: false,
    motivo: "ninguno",
    resumen: "",
    nombre: "",
    contacto: "",
    origen,
    mensajeGuardable,
  };
}

export async function responder(e: EntradaResponder): Promise<Respuesta> {
  const validacion = validarMensaje(e.mensaje);
  if (validacion.ok === false) return sinDerivar(validacion.respuesta, "validacion");
  const texto = validacion.texto;

  const mensajesPersona = e.historial.filter((m) => m.rol === "usuario").length;
  if (mensajesPersona >= LIMITES.mensajesMaxPorConversacion) {
    return sinDerivar(TEXTOS.limite, "limite", texto);
  }

  const mensajes = aMensajesClaude([...e.historial, { rol: "usuario", texto }]);
  const resultado = await e.modelo.generar({
    instrucciones: e.instrucciones,
    canal: e.canal,
    mensajes,
  });

  if (resultado.tipo === "rechazo") return sinDerivar(TEXTOS.rechazo, "rechazo", texto);
  if (resultado.tipo === "error") {
    return { ...sinDerivar(TEXTOS.error, "error", texto), detalleError: resultado.detalle };
  }

  const s = resultado.salida;
  const derivar = s.derivar && s.motivo !== "ninguno";
  return {
    texto: s.respuesta,
    derivar,
    motivo: derivar ? s.motivo : "ninguno",
    resumen: derivar ? s.resumen : "",
    nombre: s.nombre,
    contacto: s.contacto,
    origen: "modelo",
    mensajeGuardable: texto,
  };
}

/** Enlace wa.me con un mensaje ya escrito. `numero` en formato internacional, solo dígitos. */
export function enlaceWhatsapp(numero: string, texto: string): string {
  const digitos = numero.replace(/\D/g, "");
  return `https://wa.me/${digitos}?text=${encodeURIComponent(texto)}`;
}
