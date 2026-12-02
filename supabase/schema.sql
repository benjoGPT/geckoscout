-- GeckoScout schema. Paste into Supabase → SQL Editor → Run.

-- One row per scout run; the app shows the latest. Old runs are kept as an audit trail of what the agent saw.
create table if not exists scout_runs (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  scouts jsonb not null
);
create index if not exists scout_runs_created_at_idx on scout_runs (created_at desc);

-- Every logged pick. `data` holds the full Pick object (entry, verdict, perf, alert flags).
create table if not exists picks (
  id text primary key,
  token_address text not null,
  picked_at timestamptz not null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists picks_picked_at_idx on picks (picked_at);

create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists picks_touch on picks;
create trigger picks_touch before update on picks for each row execute function touch_updated_at();

-- Lock both tables down. With RLS on and no policies, the public (anon/publishable) key can read nothing;
-- only the server-side secret key (which bypasses RLS) can read or write.
alter table scout_runs enable row level security;
alter table picks enable row level security;

-- Telegram /watch: one row per (chat, token). Safe to run on an existing project: it only adds this table.
create table if not exists watches (
  chat_id text not null,
  token_address text not null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  primary key (chat_id, token_address)
);
alter table watches enable row level security;
