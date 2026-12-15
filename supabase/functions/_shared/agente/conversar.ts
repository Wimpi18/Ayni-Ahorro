// Orquesta un turno de conversación: lee el historial, responde, guarda y avisa al equipo.
// Usa interfaces para la base de datos y el email, así se prueba sin Supabase ni Resend.
import {
  enlaceWhatsapp,
  type Canal,
  type MensajeHistorial,
  type Modelo,
  type Motivo,
  responder,
} from "./nucleo.ts";

export interface Conversacion {
  id: string;
  canal: Canal;
  whatsappId: string | null;
  estado: "activa" | "derivada";
  nombre: string;
  contacto: string;
  derivadaEn: Date | null;
}

export interface MensajeNuevo {
  rol: "usuario" | "agente";
  texto: string;
  idExterno?: string;
}

export interface Almacen {
  historial(conversacionId: string): Promise<MensajeHistorial[]>;
  guardarMensajes(conversacionId: string, mensajes: MensajeNuevo[]): Promise<void>;
  actualizarContacto(conversacionId: string, datos: { nombre: string; contacto: string }): Promise<void>;
  marcarDerivada(conversacionId: string, datos: { motivo: Motivo; resumen: string }): Promise<void>;
  /** Mensajes de personas recibidos hoy, en todas las conversaciones. */
  mensajesDeHoy(): Promise<number>;
}

export interface AvisoDerivacion {
  conversacionId: string;
  canal: Canal;
  nombre: string;
  contacto: string;
  whatsappId: string | null;
  motivo: Motivo;
  resumen: string;
  ultimosMensajes: MensajeHistorial[];
}

export interface Avisador {
  avisarDerivacion(aviso: AvisoDerivacion): Promise<void>;
}

/** Tiempo tras el cual una conversación ya derivada puede volver a avisar al equipo. */
export const HORAS_PARA_REAVISAR = 24;

export const TEXTO_TOPE_DIARIO =
  "Hoy recibimos muchas consultas y no puedo responderte por aquí. Escríbenos por WhatsApp y te atiende una persona del equipo 🙏";

export interface EntradaConversar {
  almacen: Almacen;
  avisador: Avisador;
  modelo: Modelo;
  instrucciones: string;
  conversacion: Conversacion;
  mensaje: unknown;
  idExterno?: string;
  /** Tope de mensajes de personas por día (protege el gasto en la API). */
  topeDiario: number;
  ahora?: Date;
  /** Para registrar errores sin cortar la respuesta (por defecto console.error). */
  registrarError?: (mensaje: string, error: unknown) => void;
}

export interface ResultadoConversar {
  texto: string;
  derivada: boolean;
  avisoEnviado: boolean;
}

export async function conversar(e: EntradaConversar): Promise<ResultadoConversar> {
  const registrarError = e.registrarError ?? ((m, err) => console.error(m, err));
  const ahora = e.ahora ?? new Date();
  const conv = e.conversacion;

  if ((await e.almacen.mensajesDeHoy()) >= e.topeDiario) {
    if (typeof e.mensaje === "string" && e.mensaje.trim()) {
      await e.almacen.guardarMensajes(conv.id, [
        { rol: "usuario", texto: e.mensaje.trim().slice(0, 4000), idExterno: e.idExterno },
        { rol: "agente", texto: TEXTO_TOPE_DIARIO },
      ]);
    }
    return { texto: TEXTO_TOPE_DIARIO, derivada: conv.estado === "derivada", avisoEnviado: false };
  }

  const historial = await e.almacen.historial(conv.id);
  const r = await responder({
    modelo: e.modelo,
    instrucciones: e.instrucciones,
    canal: conv.canal,
    historial,
    mensaje: e.mensaje,
  });

  if (r.detalleError) registrarError("El modelo falló", r.detalleError);

  const nuevos: MensajeNuevo[] = [];
  if (r.mensajeGuardable) {
    nuevos.push({ rol: "usuario", texto: r.mensajeGuardable, idExterno: e.idExterno });
  }
  nuevos.push({ rol: "agente", texto: r.texto });
  await e.almacen.guardarMensajes(conv.id, nuevos);

  const nombre = r.nombre || conv.nombre;
  const contacto = r.contacto || conv.contacto;
  if (nombre !== conv.nombre || contacto !== conv.contacto) {
    await e.almacen.actualizarContacto(conv.id, { nombre, contacto });
  }

  if (!r.derivar) {
    return { texto: r.texto, derivada: conv.estado === "derivada", avisoEnviado: false };
  }

  const yaAvisadaHacePoco = conv.estado === "derivada" && conv.derivadaEn !== null &&
    ahora.getTime() - conv.derivadaEn.getTime() < HORAS_PARA_REAVISAR * 3_600_000;
  if (yaAvisadaHacePoco) return { texto: r.texto, derivada: true, avisoEnviado: false };

  await e.almacen.marcarDerivada(conv.id, { motivo: r.motivo, resumen: r.resumen });
  let avisoEnviado = false;
  try {
    await e.avisador.avisarDerivacion({
      conversacionId: conv.id,
      canal: conv.canal,
      nombre,
      contacto,
      whatsappId: conv.whatsappId,
      motivo: r.motivo,
      resumen: r.resumen,
      ultimosMensajes: [...historial, ...nuevos.map(({ rol, texto }) => ({ rol, texto }))].slice(-10),
    });
    avisoEnviado = true;
  } catch (error) {
    // La persona igual recibe su respuesta; la conversación queda marcada como derivada
    // y se puede encontrar en Supabase aunque el email falle.
    registrarError("No se pudo enviar el aviso de derivación", error);
  }
  return { texto: r.texto, derivada: true, avisoEnviado };
}

const NOMBRES_MOTIVO: Record<Motivo, string> = {
  ninguno: "Sin motivo",
  pide_persona: "Pide hablar con una persona",
  sin_respuesta: "Pregunta que el agente no pudo responder",
  dinero_o_legal: "Tema de dinero o legal",
  queja: "Queja o reclamo",
  problema_en_grupo: "Problema dentro de un grupo",
};

function escaparHtml(texto: string): string {
  return texto
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** Arma el email de aviso al equipo. */
export function armarEmailAviso(a: AvisoDerivacion): { asunto: string; texto: string; html: string } {
  const quien = a.nombre || "Persona sin nombre";
  const canal = a.canal === "whatsapp" ? "WhatsApp" : "chat web";
  const numero = a.whatsappId ?? a.contacto.replace(/\D/g, "");
  const saludo = `Hola${a.nombre ? ` ${a.nombre}` : ""}, te escribo de Ayni Ahorro por tu consulta.`;
  const enlace = numero.length >= 6 ? enlaceWhatsapp(numero, saludo) : null;

  const lineas = [
    `${quien} necesita que alguien del equipo le escriba.`,
    "",
    `Motivo: ${NOMBRES_MOTIVO[a.motivo]}`,
    `Canal: ${canal}`,
    `Contacto: ${a.whatsappId ? `+${a.whatsappId}` : a.contacto || "no lo dio (puede escribir desde el botón de WhatsApp)"}`,
    enlace ? `Escribirle: ${enlace}` : "",
    "",
    `Resumen: ${a.resumen || "(sin resumen)"}`,
    "",
    "Últimos mensajes:",
    ...a.ultimosMensajes.map((m) => `${m.rol === "usuario" ? "Persona" : "Agente"}: ${m.texto}`),
    "",
    `Conversación ${a.conversacionId} (tabla conversaciones en Supabase).`,
  ].filter((l, i, todas) => l !== "" || todas[i - 1] !== "");

  const html = `<div style="font-family:sans-serif;font-size:15px;line-height:1.5;color:#181818">
<p><strong>${escaparHtml(quien)}</strong> necesita que alguien del equipo le escriba.</p>
<p>Motivo: ${escaparHtml(NOMBRES_MOTIVO[a.motivo])}<br>Canal: ${canal}<br>Contacto: ${
    escaparHtml(a.whatsappId ? `+${a.whatsappId}` : a.contacto || "no lo dio")
  }</p>
${enlace ? `<p><a href="${escaparHtml(enlace)}">Escribirle por WhatsApp</a></p>` : ""}
<p><strong>Resumen:</strong> ${escaparHtml(a.resumen || "(sin resumen)")}</p>
<p><strong>Últimos mensajes:</strong></p>
<ul>${
    a.ultimosMensajes
      .map((m) => `<li><strong>${m.rol === "usuario" ? "Persona" : "Agente"}:</strong> ${escaparHtml(m.texto)}</li>`)
      .join("")
  }</ul>
<p style="color:#565C70;font-size:13px">Conversación ${escaparHtml(a.conversacionId)} (tabla conversaciones en Supabase).</p>
</div>`;

  return { asunto: `Ayni: ${quien} pide atención (${NOMBRES_MOTIVO[a.motivo]})`, texto: lineas.join("\n"), html };
}
