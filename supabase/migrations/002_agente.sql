-- Conversaciones del agente de Ayni Ahorro (chat web y WhatsApp).
-- Ejecuta este archivo en el SQL Editor de tu proyecto Supabase, después de 001_waitlist.sql.
-- Solo las Edge Functions (con la llave de servicio) leen y escriben estas tablas:
-- el navegador no tiene ningún permiso sobre ellas.

begin;

create table if not exists public.conversaciones (
  id uuid primary key default gen_random_uuid(),
  canal text not null check (canal in ('web', 'whatsapp')),
  -- Número de WhatsApp de la persona (wa_id, solo dígitos). Nulo en el chat web.
  whatsapp_id text,
  -- Nombre y contacto que la persona dio en la conversación.
  nombre text not null default '',
  contacto text not null default '',
  estado text not null default 'activa' check (estado in ('activa', 'derivada')),
  motivo_derivacion text,
  resumen text,
  -- Parámetros UTM con los que llegó al chat web (fuente, campaña...).
  utm jsonb not null default '{}'::jsonb,
  creada_en timestamptz not null default now(),
  actualizada_en timestamptz not null default now(),
  derivada_en timestamptz,
  constraint conversaciones_whatsapp_id check (
    (canal = 'whatsapp' and whatsapp_id ~ '^[0-9]{6,20}$') or (canal = 'web' and whatsapp_id is null)
  )
);

-- Una conversación por número de WhatsApp: si vuelve a escribir, sigue la misma.
create unique index if not exists conversaciones_whatsapp_unica
  on public.conversaciones (whatsapp_id) where canal = 'whatsapp';
create index if not exists conversaciones_derivadas
  on public.conversaciones (derivada_en desc) where estado = 'derivada';

create table if not exists public.mensajes (
  id bigint generated always as identity primary key,
  conversacion_id uuid not null references public.conversaciones (id) on delete cascade,
  rol text not null check (rol in ('usuario', 'agente')),
  texto text not null check (char_length(texto) between 1 and 4000),
  -- Id del mensaje en WhatsApp: evita responder dos veces si Meta reenvía el aviso.
  id_externo text unique,
  creado_en timestamptz not null default now()
);

create index if not exists mensajes_por_conversacion
  on public.mensajes (conversacion_id, creado_en);
create index if not exists mensajes_por_fecha
  on public.mensajes (creado_en) where rol = 'usuario';

alter table public.conversaciones enable row level security;
alter table public.mensajes enable row level security;
revoke all on table public.conversaciones from anon, authenticated;
revoke all on table public.mensajes from anon, authenticated;

commit;
