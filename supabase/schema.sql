-- Run once in Supabase: Dashboard -> SQL Editor -> New query -> paste -> Run.
-- The app talks to these tables only from the server with the service-role key,
-- so Row Level Security is on with no policies: the public anon key can read nothing.

create table if not exists public.clients (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  website     text not null default '',
  share_token text not null unique,
  logo_url    text,
  created_at  timestamptz not null default now()
);

create table if not exists public.reports (
  client_id   uuid not null references public.clients(id) on delete cascade,
  month       text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  status      text not null default 'draft' check (status in ('draft', 'published')),
  uploaded_at timestamptz not null default now(),
  file_name   text,
  warnings    integer not null default 0,
  data        jsonb not null,
  primary key (client_id, month)
);

create index if not exists reports_client_status on public.reports (client_id, status);

alter table public.clients enable row level security;
alter table public.reports enable row level security;
