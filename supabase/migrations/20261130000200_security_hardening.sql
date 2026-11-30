-- Brilha.social — hardening follow-up for the initial schema.
begin;

-- PostgreSQL does not allow now() in a partial-index predicate.
drop index if exists public.stories_active_idx;
create index if not exists stories_expires_at_idx on public.stories (expires_at desc);

-- A receiver may mark a message as read, but may not rewrite its sender,
-- recipient, body or timestamp.
create or replace function public.guard_message_update()
returns trigger language plpgsql
set search_path = public
as $$
begin
  if new.id is distinct from old.id
     or new.sender_id is distinct from old.sender_id
     or new.receiver_id is distinct from old.receiver_id
     or new.content is distinct from old.content
     or new.created_at is distinct from old.created_at
     or old.receiver_id <> auth.uid() then
    raise exception 'Only the recipient may mark a message as read';
  end if;
  return new;
end;
$$;
drop trigger if exists messages_guard_update on public.messages;
create trigger messages_guard_update before update on public.messages
for each row execute function public.guard_message_update();

-- A recipient may only change the read flag on their own notification.
create or replace function public.guard_notification_update()
returns trigger language plpgsql
set search_path = public
as $$
begin
  if new.id is distinct from old.id
     or new.recipient_id is distinct from old.recipient_id
     or new.actor_id is distinct from old.actor_id
     or new.type is distinct from old.type
     or new.post_id is distinct from old.post_id
     or new.comment_id is distinct from old.comment_id
     or new.created_at is distinct from old.created_at
     or old.recipient_id <> auth.uid() then
    raise exception 'Only the recipient may mark a notification as read';
  end if;
  return new;
end;
$$;
drop trigger if exists notifications_guard_update on public.notifications;
create trigger notifications_guard_update before update on public.notifications
for each row execute function public.guard_notification_update();

-- Private story objects are readable only while a matching story is active.
drop policy if exists "story_media_read_authenticated" on storage.objects;
create policy "story_media_read_authenticated" on storage.objects for select to authenticated
using (
  bucket_id = 'story-media'
  and exists (
    select 1 from public.stories s
    where s.media_url = name and s.expires_at > now()
  )
);

commit;
