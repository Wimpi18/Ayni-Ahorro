// Envía el aviso de derivación por email con Resend (https://resend.com).
import { armarEmailAviso, type AvisoDerivacion, type Avisador } from "./conversar.ts";

export function crearAvisadorResend(config: { apiKey: string; de: string; para: string[] }): Avisador {
  return {
    async avisarDerivacion(aviso: AvisoDerivacion) {
      if (config.para.length === 0) throw new Error("Falta AVISO_EMAIL_PARA");
      const email = armarEmailAviso(aviso);
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: config.de,
          to: config.para,
          subject: email.asunto,
          text: email.texto,
          html: email.html,
        }),
      });
      if (!res.ok) throw new Error(`Resend respondió ${res.status}: ${await res.text()}`);
    },
  };
}
