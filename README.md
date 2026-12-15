# Ayni Ahorro

Landing breve en **Astro**, con textos centralizados y lista de espera conectada directamente a **Supabase**. No requiere servidor propio. Todo el proyecto vive en `ayni-landing/`, separado de los screenshots originales.

## Desarrollo

Requiere Node.js 22.12 o superior.

```bash
npm install
npm run dev
```

Abre `http://localhost:4321`.

## Conectar la lista de espera

1. En Supabase, abre **SQL Editor** y ejecuta `supabase/migrations/001_waitlist.sql`.
2. Crea un archivo `.env` en la raíz usando `.env.example` como referencia.
3. En **Settings → API**, copia la URL y la **publishable key** de tu proyecto:

```dotenv
PUBLIC_SUPABASE_URL=https://tu-proyecto.supabase.co
PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

También admite la clave pública `anon` heredada en la misma variable. Nunca pongas una clave `service_role` o `secret` en variables `PUBLIC_*`.

4. Reinicia `npm run dev`. Al enviar el formulario, el correo aparecerá en **Table Editor → waitlist**.

El formulario utiliza la función `join_waitlist`. Los correos se normalizan y no se duplican; inscribirse por segunda vez muestra la misma confirmación. Los visitantes no pueden consultar la lista. Sin configuración válida, se informa que la lista todavía no está disponible y no se simula una inscripción.

La conexión almacena correos; no envía emails automáticamente. Puedes exportar la lista desde Supabase para comunicar el lanzamiento.

## Cambiar el contenido

| Qué cambiar | Archivo |
| --- | --- |
| Textos, preguntas, nombres del ejemplo y SEO | `src/content/landing.ts` |
| Colores, tipografía y tokens | `src/styles/tokens.css` |
| Composición y responsive | `src/styles/global.css` |
| Página principal | `src/pages/index.astro` |
| Información de privacidad | `src/pages/privacidad.astro` |
| Integración de Supabase | `src/components/WaitlistForm.astro` |
| Logo web optimizado | `public/logo-ayni-ahorro.webp` |
| Logo original proporcionado | `public/Logo Ayni Ahorro.jpeg` |

El ejemplo de la ronda es interactivo y está identificado como ejemplo. El contenido describe una propuesta en desarrollo, no un servicio ya disponible. No incluye datos ficticios de tracción ni promesas de pagos automáticos.

## Compilar y desplegar

```bash
npm run build
npm run preview
```

Publica `dist/` en un alojamiento estático como Netlify, Vercel o Cloudflare Pages. Comando de build: `npm run build`. Directorio de salida: `dist`. Configura las dos variables públicas antes del build: Astro las incorpora durante la compilación, por lo que cualquier cambio requiere un nuevo despliegue.

Cuando tengas dominio, añade `site` en `astro.config.mjs` y configura una imagen social si quieres una vista previa con imagen al compartir.

## Agente conversacional (chat web + WhatsApp)

Un solo agente responde dudas sobre Ayni Ahorro y, cuando hace falta, pasa la conversación al equipo por email. Funciona en dos canales con el mismo "cerebro":

| Pieza | Archivo |
| --- | --- |
| Lo que sabe el agente (producto, tono, reglas, cuándo derivar) | `supabase/functions/_shared/agente/conocimiento.ts` |
| Núcleo y orquestación (sin dependencias, con pruebas) | `supabase/functions/_shared/agente/nucleo.ts`, `conversar.ts` |
| Modelo: Gemini (por defecto) o Claude, según `AGENTE_PROVEEDOR` | `modelo.ts`, `modelo-gemini.ts`, `modelo-claude.ts` |
| Supabase y Resend | `almacen-supabase.ts`, `avisador-resend.ts` |
| Chat web (Edge Function) | `supabase/functions/agente-web/index.ts` |
| WhatsApp (webhook de la Cloud API) | `supabase/functions/agente-whatsapp/index.ts` |
| Chat en la página | `src/components/ChatAgente.astro` (textos en `src/content/landing.ts`) |
| Tablas `conversaciones` y `mensajes` | `supabase/migrations/002_agente.sql` |

**Si cambia algo del producto** (montos, comisión, plazos, turnos, pasos de registro), hay que actualizar `conocimiento.ts`. La fuente de verdad es la spec y los ADR del repo `Ayni-Ahorro-MVP`.

### Puesta en marcha

1. **Tablas:** en el SQL Editor de Supabase, ejecuta `supabase/migrations/002_agente.sql`.
2. **Claves:**
   - **Gemini (gratis):** en [aistudio.google.com](https://aistudio.google.com), con una cuenta de Google del equipo, entra a **Get API key** y crea una clave. No pide tarjeta. En **Rate limits** revisa qué modelos tienen cuota gratis y, si hace falta, pon ese modelo en `AGENTE_MODELO`. En el plan gratis, Google usa las conversaciones para mejorar sus productos y pueden leerlas personas de Google: la página de privacidad tiene que decirlo.
   - **Claude (opcional, de pago):** con `AGENTE_PROVEEDOR=claude`, crea una clave en [console.anthropic.com](https://console.anthropic.com). Con `claude-haiku-5-5` cuesta del orden de US$0,40 cada 100 conversaciones.
   - **Resend:** en [resend.com](https://resend.com) > **API Keys**, crea una clave con permiso de envío. Sin dominio verificado, solo envía al correo con el que te registraste.
3. **Secretos:** copia `supabase/functions/.env.example` a `supabase/functions/.env`, complétalo y súbelo:
   ```bash
   npx supabase login
   npx supabase secrets set --env-file supabase/functions/.env --project-ref <ref>
   ```
   Para empezar solo con el chat web, completa también los `WHATSAPP_*` con cualquier valor provisorio, o despliega solo `agente-web`.
4. **Desplegar** (sin verificación de JWT: el navegador y Meta no tienen sesión de Supabase):
   ```bash
   npx supabase functions deploy agente-web --no-verify-jwt --project-ref <ref>
   npx supabase functions deploy agente-whatsapp --no-verify-jwt --project-ref <ref>
   ```
5. **Chat en la página:** en `.env`, define `PUBLIC_AGENTE_URL=https://<ref>.supabase.co/functions/v1/agente-web` y `PUBLIC_WHATSAPP_EQUIPO`. Agrega el dominio de la landing (y `http://localhost:4321` para probar) en el secreto `ORIGENES_PERMITIDOS`.

### WhatsApp con celulares de prueba (antes de verificar Meta Business)

1. En [Meta for Developers](https://developers.facebook.com), crea una app de tipo **Empresa** y agrega el producto **WhatsApp**. Meta da un número de prueba.
2. En **WhatsApp > API Setup**, agrega como destinatarios los celulares del equipo (hasta 5). Copia el **Phone number ID** y genera un **token de acceso** (el temporal dura 24 h; para pruebas largas, crea un usuario del sistema con token permanente).
3. En **Configuración de la app > Básica**, copia el **App Secret**.
4. Carga esos valores en los secretos `WHATSAPP_*`, inventa un `WHATSAPP_VERIFY_TOKEN` y vuelve a desplegar `agente-whatsapp`.
5. En **WhatsApp > Configuration > Webhook**, pon la URL `https://<ref>.supabase.co/functions/v1/agente-whatsapp`, el mismo verify token, y suscríbete al campo **messages**.
6. Desde un celular registrado, escribe al número de prueba.

Cuando Meta verifique el negocio, solo cambian el número, el `WHATSAPP_PHONE_NUMBER_ID` y el token.

### Protecciones

- El navegador no tiene permisos sobre las tablas: solo las Edge Functions, con la llave de servicio.
- El chat web solo acepta llamadas desde `ORIGENES_PERMITIDOS`; el webhook valida la firma de Meta con el App Secret.
- Límites: 1000 caracteres por mensaje, 40 mensajes por conversación y `TOPE_DIARIO_MENSAJES` en total por día, para acotar el gasto en la API.
- El agente no pide carnet, fotos, datos bancarios ni códigos por chat.

### Pruebas

```bash
npm run test:agente      # núcleo y orquestación (Node)
npm run check:funciones  # tipos de las Edge Functions (Deno)
```

### Ver las conversaciones derivadas

En Supabase, **Table Editor > conversaciones**, filtrando `estado = derivada`. Cada derivación también llega por email con un enlace para escribirle a la persona por WhatsApp.
