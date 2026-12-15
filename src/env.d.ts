/// <reference types="astro/client" />

interface ImportMetaEnv {
  readonly PUBLIC_SUPABASE_URL?: string;
  readonly PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string;
  readonly PUBLIC_AGENTE_URL?: string;
  readonly PUBLIC_URL_REGISTRO?: string;
  readonly PUBLIC_WHATSAPP_EQUIPO?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
