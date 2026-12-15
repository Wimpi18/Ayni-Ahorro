// Guarda conversaciones y mensajes en Supabase con la llave de servicio.
// Corre en Deno (Edge Functions). Las tablas están en supabase/migrations/002_agente.sql.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import type { Almacen, Conversacion, MensajeNuevo } from "./conversar.ts";
import type { MensajeHistorial, Motivo } from "./nucleo.ts";

interface FilaConversacion {
  id: string;
  canal: "web" | "whatsapp";
  whatsapp_id: string | null;
  estado: "activa" | "derivada";
  nombre: string;
  contacto: string;
  derivada_en: string | null;
}

const COLUMNAS = "id, canal, whatsapp_id, estado, nombre, contacto, derivada_en";

function aConversacion(f: FilaConversacion): Conversacion {
  return {
    id: f.id,
    canal: f.canal,
    whatsappId: f.whatsapp_id,
    estado: f.estado,
    nombre: f.nombre,
    contacto: f.contacto,
    derivadaEn: f.derivada_en ? new Date(f.derivada_en) : null,
  };
}

/** Inicio del día de hoy en Bolivia (UTC−4), en UTC. */
function inicioDelDiaBolivia(ahora = new Date()): Date {
  const bolivia = new Date(ahora.getTime() - 4 * 3_600_000);
  bolivia.setUTCHours(0, 0, 0, 0);
  return new Date(bolivia.getTime() + 4 * 3_600_000);
}

export class AlmacenSupabase implements Almacen {
  private db: SupabaseClient;

  constructor(url: string, serviceKey: string) {
    this.db = createClient(url, serviceKey, { auth: { persistSession: false } });
  }

  async crearConversacionWeb(utm: Record<string, string>): Promise<Conversacion> {
    const { data, error } = await this.db
      .from("conversaciones")
      .insert({ canal: "web", utm })
      .select(COLUMNAS)
      .single();
    if (error) throw error;
    return aConversacion(data as FilaConversacion);
  }

  async obtenerConversacionWeb(id: string): Promise<Conversacion | null> {
    const { data, error } = await this.db
      .from("conversaciones")
      .select(COLUMNAS)
      .eq("id", id)
      .eq("canal", "web")
      .maybeSingle();
    if (error) throw error;
    return data ? aConversacion(data as FilaConversacion) : null;
  }

  async obtenerOCrearWhatsapp(whatsappId: string): Promise<Conversacion> {
    const buscar = async () => {
      const { data, error } = await this.db
        .from("conversaciones")
        .select(COLUMNAS)
        .eq("canal", "whatsapp")
        .eq("whatsapp_id", whatsappId)
        .maybeSingle();
      if (error) throw error;
      return data ? aConversacion(data as FilaConversacion) : null;
    };
    const existente = await buscar();
    if (existente) return existente;

    const { data, error } = await this.db
      .from("conversaciones")
      .insert({ canal: "whatsapp", whatsapp_id: whatsappId })
      .select(COLUMNAS)
      .single();
    if (error?.code === "23505") {
      // Otro aviso de Meta creó la conversación al mismo tiempo.
      const creada = await buscar();
      if (creada) return creada;
    }
    if (error) throw error;
    return aConversacion(data as FilaConversacion);
  }

  async existeMensajeExterno(idExterno: string): Promise<boolean> {
    const { count, error } = await this.db
      .from("mensajes")
      .select("id", { count: "exact", head: true })
      .eq("id_externo", idExterno);
    if (error) throw error;
    return (count ?? 0) > 0;
  }

  async historial(conversacionId: string): Promise<MensajeHistorial[]> {
    const { data, error } = await this.db
      .from("mensajes")
      .select("rol, texto")
      .eq("conversacion_id", conversacionId)
      .order("creado_en", { ascending: false })
      .order("id", { ascending: false })
      // Alcanza para contar el límite de mensajes por conversación (LIMITES en nucleo.ts);
      // al modelo solo se envían los últimos.
      .limit(100);
    if (error) throw error;
    return (data as MensajeHistorial[]).reverse();
  }

  async guardarMensajes(conversacionId: string, mensajes: MensajeNuevo[]): Promise<void> {
    const filas = mensajes.map((m) => ({
      conversacion_id: conversacionId,
      rol: m.rol,
      texto: m.texto,
      id_externo: m.idExterno ?? null,
    }));
    const { error } = await this.db.from("mensajes").insert(filas);
    if (error) throw error;
    const { error: errorFecha } = await this.db
      .from("conversaciones")
      .update({ actualizada_en: new Date().toISOString() })
      .eq("id", conversacionId);
    if (errorFecha) throw errorFecha;
  }

  async actualizarContacto(conversacionId: string, datos: { nombre: string; contacto: string }) {
    const { error } = await this.db
      .from("conversaciones")
      .update({ nombre: datos.nombre.slice(0, 200), contacto: datos.contacto.slice(0, 100) })
      .eq("id", conversacionId);
    if (error) throw error;
  }

  async marcarDerivada(conversacionId: string, datos: { motivo: Motivo; resumen: string }) {
    const { error } = await this.db
      .from("conversaciones")
      .update({
        estado: "derivada",
        motivo_derivacion: datos.motivo,
        resumen: datos.resumen.slice(0, 2000),
        derivada_en: new Date().toISOString(),
      })
      .eq("id", conversacionId);
    if (error) throw error;
  }

  async mensajesDeHoy(): Promise<number> {
    const { count, error } = await this.db
      .from("mensajes")
      .select("id", { count: "exact", head: true })
      .eq("rol", "usuario")
      .gte("creado_en", inicioDelDiaBolivia().toISOString());
    if (error) throw error;
    return count ?? 0;
  }
}
