// Pruebas del núcleo del agente. Correr con: npm run test:agente
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aMensajesClaude,
  enlaceWhatsapp,
  LIMITES,
  type MensajeHistorial,
  type Modelo,
  parsearSalida,
  type ResultadoModelo,
  responder,
  type SalidaModelo,
  TEXTOS,
} from "./nucleo.ts";

const salidaBase: SalidaModelo = {
  respuesta: "¡Hola! ¿Te cuento cómo funciona?",
  derivar: false,
  motivo: "ninguno",
  resumen: "",
  nombre: "",
  contacto: "",
};

function modeloFijo(resultado: ResultadoModelo) {
  const llamadas: Parameters<Modelo["generar"]>[0][] = [];
  const modelo: Modelo = {
    generar(entrada) {
      llamadas.push(entrada);
      return Promise.resolve(resultado);
    },
  };
  return { modelo, llamadas };
}

const base = { instrucciones: "instrucciones", canal: "web" as const, historial: [] };

test("un mensaje vacío no llama al modelo", async () => {
  const { modelo, llamadas } = modeloFijo({ tipo: "ok", salida: salidaBase });
  const r = await responder({ ...base, modelo, mensaje: "   " });
  assert.equal(r.texto, TEXTOS.vacio);
  assert.equal(r.origen, "validacion");
  assert.equal(r.mensajeGuardable, "");
  assert.equal(llamadas.length, 0);
});

test("un mensaje demasiado largo no llama al modelo", async () => {
  const { modelo, llamadas } = modeloFijo({ tipo: "ok", salida: salidaBase });
  const r = await responder({ ...base, modelo, mensaje: "a".repeat(LIMITES.largoMaxMensaje + 1) });
  assert.equal(r.texto, TEXTOS.muyLargo);
  assert.equal(llamadas.length, 0);
});

test("un mensaje que no es texto se trata como vacío", async () => {
  const { modelo } = modeloFijo({ tipo: "ok", salida: salidaBase });
  const r = await responder({ ...base, modelo, mensaje: { hack: true } });
  assert.equal(r.texto, TEXTOS.vacio);
});

test("responde con lo que dice el modelo y guarda el mensaje recortado", async () => {
  const { modelo, llamadas } = modeloFijo({ tipo: "ok", salida: salidaBase });
  const r = await responder({ ...base, modelo, mensaje: "  hola, más info  " });
  assert.equal(r.texto, salidaBase.respuesta);
  assert.equal(r.origen, "modelo");
  assert.equal(r.derivar, false);
  assert.equal(r.mensajeGuardable, "hola, más info");
  assert.deepEqual(llamadas[0].mensajes, [{ role: "user", content: "hola, más info" }]);
  assert.equal(llamadas[0].canal, "web");
});

test("deriva cuando el modelo lo pide con un motivo", async () => {
  const { modelo } = modeloFijo({
    tipo: "ok",
    salida: {
      ...salidaBase,
      respuesta: "Te paso con el equipo.",
      derivar: true,
      motivo: "pide_persona",
      resumen: "Quiere hablar con una persona.",
      nombre: "Ana",
      contacto: "+591 70000000",
    },
  });
  const r = await responder({ ...base, modelo, mensaje: "quiero hablar con alguien" });
  assert.equal(r.derivar, true);
  assert.equal(r.motivo, "pide_persona");
  assert.equal(r.resumen, "Quiere hablar con una persona.");
  assert.equal(r.nombre, "Ana");
});

test("no deriva si el modelo marca derivar sin motivo", async () => {
  const { modelo } = modeloFijo({
    tipo: "ok",
    salida: { ...salidaBase, derivar: true, motivo: "ninguno", resumen: "x" },
  });
  const r = await responder({ ...base, modelo, mensaje: "hola" });
  assert.equal(r.derivar, false);
  assert.equal(r.resumen, "");
});

test("un rechazo del modelo da una respuesta amable y no deriva", async () => {
  const { modelo } = modeloFijo({ tipo: "rechazo" });
  const r = await responder({ ...base, modelo, mensaje: "algo raro" });
  assert.equal(r.texto, TEXTOS.rechazo);
  assert.equal(r.derivar, false);
  assert.equal(r.origen, "rechazo");
});

test("un error del modelo da un mensaje de disculpa", async () => {
  const { modelo } = modeloFijo({ tipo: "error", detalle: "timeout" });
  const r = await responder({ ...base, modelo, mensaje: "hola" });
  assert.equal(r.texto, TEXTOS.error);
  assert.equal(r.origen, "error");
  assert.equal(r.mensajeGuardable, "hola");
  assert.equal(r.detalleError, "timeout");
});

test("corta la conversación al llegar al límite de mensajes", async () => {
  const { modelo, llamadas } = modeloFijo({ tipo: "ok", salida: salidaBase });
  const historial: MensajeHistorial[] = [];
  for (let i = 0; i < LIMITES.mensajesMaxPorConversacion; i++) {
    historial.push({ rol: "usuario", texto: `m${i}` }, { rol: "agente", texto: `r${i}` });
  }
  const r = await responder({ ...base, modelo, historial, mensaje: "otro" });
  assert.equal(r.texto, TEXTOS.limite);
  assert.equal(llamadas.length, 0);
});

test("el historial empieza por la persona y une mensajes seguidos del mismo rol", () => {
  const mensajes = aMensajesClaude([
    { rol: "agente", texto: "¡Hola! Soy el asistente." },
    { rol: "usuario", texto: "hola" },
    { rol: "usuario", texto: "más info" },
    { rol: "agente", texto: "Claro." },
  ]);
  assert.deepEqual(mensajes, [
    { role: "user", content: "hola\n\nmás info" },
    { role: "assistant", content: "Claro." },
  ]);
});

test("solo se envían los últimos mensajes del historial", () => {
  const historial: MensajeHistorial[] = [];
  for (let i = 0; i < 30; i++) {
    historial.push({ rol: i % 2 === 0 ? "usuario" : "agente", texto: `m${i}` });
  }
  const mensajes = aMensajesClaude(historial);
  assert.ok(mensajes.length <= LIMITES.historialMax);
  assert.equal(mensajes[0].role, "user");
  assert.equal(mensajes[mensajes.length - 1].content, "m29");
});

test("parsearSalida acepta una salida válida y rechaza las inválidas", () => {
  assert.deepEqual(parsearSalida(JSON.stringify(salidaBase)), salidaBase);
  assert.equal(parsearSalida("no es json"), null);
  assert.equal(parsearSalida(JSON.stringify({ ...salidaBase, motivo: "otro" })), null);
  assert.equal(parsearSalida(JSON.stringify({ ...salidaBase, respuesta: "  " })), null);
  assert.equal(parsearSalida(JSON.stringify({ ...salidaBase, derivar: "sí" })), null);
  const { contacto: _c, ...sinContacto } = salidaBase;
  assert.equal(parsearSalida(JSON.stringify(sinContacto)), null);
});

test("enlaceWhatsapp deja solo dígitos y codifica el texto", () => {
  assert.equal(
    enlaceWhatsapp("+591 700-00000", "Hola, quiero info"),
    "https://wa.me/59170000000?text=Hola%2C%20quiero%20info",
  );
});
