-- Estruturas privadas usadas pela Edge Function brila-account-security.
-- As respostas são armazenadas somente como hashes PBKDF2 com salt individual.
create table if not exists public.brila_recovery_answers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  answers jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.brila_recovery_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  question_id text not null,
  salt text not null,
  answer_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0,
  verified_at timestamptz,
  reset_token_hash text,
  reset_expires_at timestamptz,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.brila_recovery_limits (
  key_hash text primary key,
  attempts integer not null default 0,
  window_started_at timestamptz not null default now(),
  blocked_until timestamptz
);
alter table public.brila_recovery_answers enable row level security;
alter table public.brila_recovery_challenges enable row level security;
alter table public.brila_recovery_limits enable row level security;
revoke all on public.brila_recovery_answers, public.brila_recovery_challenges, public.brila_recovery_limits from anon, authenticated;
grant select, insert, update, delete on public.brila_recovery_answers, public.brila_recovery_challenges, public.brila_recovery_limits to service_role;
