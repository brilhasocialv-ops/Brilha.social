-- Permanent account termination: retain only irreversible identity hashes so a deleted
-- account cannot immediately re-register with the same email address or phone number.
create extension if not exists pgcrypto with schema extensions;

create table if not exists private.banned_identities (
  id uuid primary key default gen_random_uuid(),
  email_sha256 text,
  phone_sha256 text,
  report_id uuid,
  moderator_id uuid,
  reason text not null default '',
  created_at timestamptz not null default now(),
  constraint banned_identity_has_identifier check (email_sha256 is not null or phone_sha256 is not null)
);

create unique index if not exists banned_identities_email_sha256_uq
  on private.banned_identities(email_sha256) where email_sha256 is not null;
create unique index if not exists banned_identities_phone_sha256_uq
  on private.banned_identities(phone_sha256) where phone_sha256 is not null;

alter table private.banned_identities enable row level security;
revoke all on private.banned_identities from public, anon, authenticated;
grant all on private.banned_identities to service_role;

create or replace function private.reject_banned_identity_signup()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, private, extensions
as $$
declare
  v_email_hash text;
  v_phone_hash text;
begin
  if new.email is not null and btrim(new.email) <> '' then
    v_email_hash := encode(extensions.digest(convert_to(lower(btrim(new.email)), 'UTF8'), 'sha256'), 'hex');
    if exists (select 1 from private.banned_identities b where b.email_sha256 = v_email_hash) then
      raise exception 'Este cadastro não pode ser concluído.' using errcode = '23505';
    end if;
  end if;

  if new.phone is not null and btrim(new.phone) <> '' then
    v_phone_hash := encode(extensions.digest(convert_to(regexp_replace(new.phone, '[^0-9]', '', 'g'), 'UTF8'), 'sha256'), 'hex');
    if exists (select 1 from private.banned_identities b where b.phone_sha256 = v_phone_hash) then
      raise exception 'Este cadastro não pode ser concluído.' using errcode = '23505';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.reject_banned_identity_signup() from public, anon, authenticated;

drop trigger if exists brila_reject_banned_identity_signup on auth.users;
create trigger brila_reject_banned_identity_signup
before insert on auth.users
for each row execute function private.reject_banned_identity_signup();

create or replace function public.brila_terminate_user(
  p_user_id uuid,
  p_report_id uuid,
  p_created_by uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, private, extensions, auth
as $$
declare
  target auth.users%rowtype;
  v_email_hash text;
  v_phone_hash text;
begin
  select * into target from auth.users where id = p_user_id for update;
  if not found then
    raise exception 'Conta não encontrada para encerramento.';
  end if;

  if target.email is not null and btrim(target.email) <> '' then
    v_email_hash := encode(extensions.digest(convert_to(lower(btrim(target.email)), 'UTF8'), 'sha256'), 'hex');
  end if;
  if target.phone is not null and btrim(target.phone) <> '' then
    v_phone_hash := encode(extensions.digest(convert_to(regexp_replace(target.phone, '[^0-9]', '', 'g'), 'UTF8'), 'sha256'), 'hex');
  end if;

  if v_email_hash is null and v_phone_hash is null then
    raise exception 'A conta não possui e-mail ou telefone verificável para registrar o bloqueio permanente.';
  end if;

  insert into private.banned_identities(email_sha256, phone_sha256, report_id, moderator_id, reason)
  values (v_email_hash, v_phone_hash, p_report_id, p_created_by, coalesce(left(p_reason, 2000), ''))
  on conflict do nothing;

  delete from auth.users where id = p_user_id;
end;
$$;

revoke all on function public.brila_terminate_user(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.brila_terminate_user(uuid, uuid, uuid, text) to service_role;
