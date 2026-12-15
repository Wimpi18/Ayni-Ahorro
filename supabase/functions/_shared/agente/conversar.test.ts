// Pruebas de la orquestación. Correr con: npm run test:agente
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  type Almacen,
  armarEmailAviso,
  type AvisoDerivacion,
  type Conversacion,
  conversar,
  HORAS_PARA_REAVISAR,
  type MensajeNuevo,
  TEXTO_TOPE_DIARIO,
} from "./conversar.ts";
import type { MensajeHistorial, Modelo, SalidaModelo } from "./nucleo.ts";

function almacenFalso(historial: MensajeHistorial[] = [], mensajesHoy = 0) {
  const guardados: MensajeNuevo[] = [];
  const contactos: { nombre: string; contacto: string }[] = [];
  const derivadas: { motivo: string; resumen: string }[] = [];
  const almacen: Almacen = {
    historial: () => Promise.resolve(historial),
    guardarMensajes: (_id, m) => {
      guardados.push(...m);
      return Promise.resolve();
    },
    actualizarContacto: (_id, d) => {
      contactos.push(d);
      return Promise.resolve();
    },
    marcarDerivada: (_id, d) => {
      derivadas.push(d);
      return Promise.resolve();
    },
    mensajesDeHoy: () => Promise.resolve(mensajesHoy),
  };
  return { almacen, guardados, contactos, derivadas };
}

function avisadorFalso(falla = false) {
  const avisos: AvisoDerivacion[] = [];
  return {
    avisos,
    avisador: {
      avisarDerivacion(a: AvisoDerivacion) {
        if (falla) return Promise.reject(new Error("Resend caído"));
        avisos.push(a);
        return Promise.resolve();
      },
    },
  };
}

function modelo(salida: Partial<SalidaModelo>): Modelo {
  return {
    generar: () =>
      Promise.resolve({
        tipo: "ok",
        salida: {
          respuesta: "Respuesta",
          derivar: false,
          motivo: "ninguno",
          resumen: "",
          nombre: "",
          contacto: "",
          ...salida,
        },
      }),
  };
}

const conversacionWeb: Conversacion = {
  id: "c1",
  canal: "web",
  whatsappId: null,
  estado: "activa",
  nombre: "",
  contacto: "",
  derivadaEn: null,
};

const sinLogs = () => {};

test("guarda el mensaje de la persona y la respuesta", async () => {
  const { almacen, guardados } = almacenFalso();
  const { avisador, avisos } = avisadorFalso();
  const r = await conversar({
    almacen, avisador, modelo: modelo({}), instrucciones: "i",
    conversacion: conversacionWeb, mensaje: "hola", topeDiario: 100, idExterno: "wamid.1",
  });
  assert.equal(r.texto, "Respuesta");
  assert.deepEqual(guardados, [
    { rol: "usuario", texto: "hola", idExterno: "wamid.1" },
    { rol: "agente", texto: "Respuesta" },
  ]);
  assert.equal(avisos.length, 0);
});

test("guarda el nombre y el contacto cuando la persona los da", async () => {
  const { almacen, contactos } = almacenFalso();
  const { avisador } = avisadorFalso();
  await conversar({
    almacen, avisador, modelo: modelo({ nombre: "Ana", contacto: "70000000" }), instrucciones: "i",
    conversacion: conversacionWeb, mensaje: "soy Ana, 70000000", topeDiario: 100,
  });
  assert.deepEqual(contactos, [{ nombre: "Ana", contacto: "70000000" }]);
});

test("al derivar marca la conversación y avisa al equipo una vez", async () => {
  const { almacen, derivadas } = almacenFalso([{ rol: "usuario", texto: "antes" }, { rol: "agente", texto: "ok" }]);
  const { avisador, avisos } = avisadorFalso();
  const r = await conversar({
    almacen, avisador,
    modelo: modelo({ derivar: true, motivo: "pide_persona", resumen: "Quiere hablar con alguien.", nombre: "Ana", contacto: "70000000" }),
    instrucciones: "i", conversacion: conversacionWeb, mensaje: "quiero hablar con alguien", topeDiario: 100,
  });
  assert.equal(r.derivada, true);
  assert.equal(r.avisoEnviado, true);
  assert.deepEqual(derivadas, [{ motivo: "pide_persona", resumen: "Quiere hablar con alguien." }]);
  assert.equal(avisos.length, 1);
  assert.equal(avisos[0].nombre, "Ana");
  assert.equal(avisos[0].ultimosMensajes.at(-1)?.texto, "Respuesta");
  assert.equal(avisos[0].ultimosMensajes.length, 4);
});

test("no vuelve a avisar si ya se derivó hace poco", async () => {
  const ahora = new Date("2026-12-14T12:00:00Z");
  const { almacen, derivadas } = almacenFalso();
  const { avisador, avisos } = avisadorFalso();
  const r = await conversar({
    almacen, avisador, modelo: modelo({ derivar: true, motivo: "queja", resumen: "x" }), instrucciones: "i",
    conversacion: { ...conversacionWeb, estado: "derivada", derivadaEn: new Date(ahora.getTime() - 3_600_000) },
    mensaje: "sigo esperando", topeDiario: 100, ahora,
  });
  assert.equal(r.derivada, true);
  assert.equal(avisos.length, 0);
  assert.equal(derivadas.length, 0);
});

test("vuelve a avisar si la derivación anterior es vieja", async () => {
  const ahora = new Date("2026-12-14T12:00:00Z");
  const { almacen } = almacenFalso();
  const { avisador, avisos } = avisadorFalso();
  await conversar({
    almacen, avisador, modelo: modelo({ derivar: true, motivo: "queja", resumen: "x" }), instrucciones: "i",
    conversacion: {
      ...conversacionWeb, estado: "derivada",
      derivadaEn: new Date(ahora.getTime() - (HORAS_PARA_REAVISAR + 1) * 3_600_000),
    },
    mensaje: "otra cosa", topeDiario: 100, ahora,
  });
  assert.equal(avisos.length, 1);
});

test("si el email falla, la persona igual recibe su respuesta", async () => {
  const { almacen, derivadas } = almacenFalso();
  const { avisador } = avisadorFalso(true);
  const errores: string[] = [];
  const r = await conversar({
    almacen, avisador, modelo: modelo({ derivar: true, motivo: "pide_persona", resumen: "x" }), instrucciones: "i",
    conversacion: conversacionWeb, mensaje: "persona por favor", topeDiario: 100,
    registrarError: (m) => errores.push(m),
  });
  assert.equal(r.texto, "Respuesta");
  assert.equal(r.avisoEnviado, false);
  assert.equal(derivadas.length, 1);
  assert.equal(errores.length, 1);
});

test("con el tope diario alcanzado no llama al modelo", async () => {
  const { almacen, guardados } = almacenFalso([], 500);
  const { avisador } = avisadorFalso();
  let llamado = false;
  const m: Modelo = { generar: () => { llamado = true; return Promise.resolve({ tipo: "rechazo" }); } };
  const r = await conversar({
    almacen, avisador, modelo: m, instrucciones: "i",
    conversacion: conversacionWeb, mensaje: "hola", topeDiario: 500, registrarError: sinLogs,
  });
  assert.equal(r.texto, TEXTO_TOPE_DIARIO);
  assert.equal(llamado, false);
  assert.equal(guardados.length, 2);
});

test("el email de aviso trae el enlace de WhatsApp y escapa el HTML", () => {
  const email = armarEmailAviso({
    conversacionId: "c1", canal: "whatsapp", nombre: "Ana <script>", contacto: "",
    whatsappId: "59170000000", motivo: "dinero_o_legal", resumen: "No le llegó un pago.",
    ultimosMensajes: [{ rol: "usuario", texto: "<b>hola</b>" }],
  });
  assert.match(email.asunto, /Ana <script>/);
  assert.match(email.texto, /https:\/\/wa\.me\/59170000000\?text=/);
  assert.doesNotMatch(email.html, /<script>/);
  assert.match(email.html, /&lt;b&gt;hola&lt;\/b&gt;/);
});

test("el email de aviso indica si la persona no dejó contacto", () => {
  const email = armarEmailAviso({
    conversacionId: "c1", canal: "web", nombre: "", contacto: "", whatsappId: null,
    motivo: "sin_respuesta", resumen: "", ultimosMensajes: [],
  });
  assert.match(email.texto, /no lo dio/);
  assert.doesNotMatch(email.texto, /wa\.me/);
});
