create extension if not exists pgcrypto;

create table public.shared_sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  players jsonb not null,
  schedule jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint shared_sessions_players_array check (jsonb_typeof(players) = 'array'),
  constraint shared_sessions_schedule_array check (jsonb_typeof(schedule) = 'array'),
  constraint shared_sessions_expires_after_created check (expires_at > created_at)
);

create table public.shared_match_states (
  session_id uuid not null references public.shared_sessions(id) on delete cascade,
  match_key text not null,
  played boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (session_id, match_key)
);

create index shared_sessions_token_hash_idx
  on public.shared_sessions (token_hash);

create index shared_sessions_expires_at_idx
  on public.shared_sessions (expires_at);

create index shared_match_states_session_played_idx
  on public.shared_match_states (session_id, played);

alter table public.shared_sessions enable row level security;
alter table public.shared_match_states enable row level security;

revoke all on public.shared_sessions from anon, authenticated;
revoke all on public.shared_match_states from anon, authenticated;
grant all on public.shared_sessions to service_role;
grant all on public.shared_match_states to service_role;

create or replace function public.set_shared_match_states_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger shared_match_states_set_updated_at
before update on public.shared_match_states
for each row
execute function public.set_shared_match_states_updated_at();
