-- Bitácora de la moto: configuración de Supabase
-- ANTES de ejecutar: cambia TU_PROJECT_REF y TU_CLAVE_SECRETA (más abajo, en el paso 4).
-- Luego pega TODO en Supabase > SQL Editor > New query y toca Run.

-- 1) Datos de cada persona (una fila por usuario)
create table if not exists public.bitacora (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);

-- 2) Fechas de los avisos (las sube la página cada vez que guardas)
create table if not exists public.reminders (
  id      bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  due     date not null,
  title   text not null
);

-- 3) Teléfonos que activaron los avisos
create table if not exists public.push_subscriptions (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);

-- Privacidad: cada persona solo puede ver y modificar SUS filas
alter table public.bitacora           enable row level security;
alter table public.reminders          enable row level security;
alter table public.push_subscriptions enable row level security;

drop policy if exists "bitacora_propia" on public.bitacora;
create policy "bitacora_propia" on public.bitacora for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "reminders_propios" on public.reminders;
create policy "reminders_propios" on public.reminders for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "push_propias" on public.push_subscriptions;
create policy "push_propias" on public.push_subscriptions for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.bitacora           from anon;
revoke all on public.reminders          from anon;
revoke all on public.push_subscriptions from anon;

-- 4) Tarea diaria: 13:00 UTC = 8:00 am (invierno) o 9:00 am (verano) en Montreal
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('avisos-moto')
where exists (select 1 from cron.job where jobname = 'avisos-moto');

select cron.schedule(
  'avisos-moto',
  '0 13 * * *',
  $job$
  select net.http_post(
    url     := 'https://jlmxicomkgvskxcrkdkj.supabase.co/functions/v1/enviar-avisos',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', 'BOGb2IgnTegSRfnSlv-jBoEyM6-KlggbPeFB19lID1idR3qqHyK7riEpf_UJTXP27RkIjN4BnuqrpuoLNiArJHQ'),
    body    := '{}'::jsonb
  );
  $job$
);
