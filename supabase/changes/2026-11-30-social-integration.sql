-- Brilha social data layer hardening and story media support.
-- Applied to the hosted project lskpfpuzzslzygeyflaf on 2026-11-30.
-- Kept here as an auditable change record; this is not a generated CLI migration.

alter table public.stories add column if not exists caption text not null default '';
alter table public.stories add column if not exists video_url text;
alter table public.stories alter column image_url drop not null;

revoke all on table public.profiles, public.posts, public.stories, public.follows,
  public.likes, public.comments, public.conversations, public.conversation_members, public.messages
from anon;
grant select, insert, update, delete on table public.profiles, public.posts, public.stories,
  public.follows, public.likes, public.comments, public.conversations,
  public.conversation_members, public.messages to authenticated;

-- Membership lookup is private so policies can avoid recursive reads of the
-- conversation_members table through its own RLS policy.
create schema if not exists private;
create or replace function private.is_conversation_member(target_conversation_id uuid)
returns boolean language sql security definer set search_path = '' stable
as $$
  select exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = target_conversation_id
      and cm.user_id = (select auth.uid())
  );
$$;
revoke all on function private.is_conversation_member(uuid) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_conversation_member(uuid) to authenticated;

drop policy if exists "members read conversations" on public.conversations;
create policy "members read conversations" on public.conversations for select to authenticated using (private.is_conversation_member(id));
drop policy if exists "members read membership" on public.conversation_members;
create policy "members read membership" on public.conversation_members for select to authenticated using (private.is_conversation_member(conversation_id));
drop policy if exists "members read messages" on public.messages;
create policy "members read messages" on public.messages for select to authenticated using (private.is_conversation_member(conversation_id));
drop policy if exists "members send messages as themselves" on public.messages;
create policy "members send messages as themselves" on public.messages for insert to authenticated with check ((select auth.uid()) = sender_id and private.is_conversation_member(conversation_id));

-- Cache auth.uid() once per statement in ownership policies.
drop policy if exists "users create own comments" on public.comments;
create policy "users create own comments" on public.comments for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "users delete own comments" on public.comments;
create policy "users delete own comments" on public.comments for delete to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "users join as themselves" on public.conversation_members;
create policy "users join as themselves" on public.conversation_members for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "users follow as themselves" on public.follows;
create policy "users follow as themselves" on public.follows for insert to authenticated with check ((select auth.uid()) = follower_id);
drop policy if exists "users unfollow as themselves" on public.follows;
create policy "users unfollow as themselves" on public.follows for delete to authenticated using ((select auth.uid()) = follower_id);
drop policy if exists "users like as themselves" on public.likes;
create policy "users like as themselves" on public.likes for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "users remove own likes" on public.likes;
create policy "users remove own likes" on public.likes for delete to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "users create own posts" on public.posts;
create policy "users create own posts" on public.posts for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "users delete own posts" on public.posts;
create policy "users delete own posts" on public.posts for delete to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "users update own posts" on public.posts;
create policy "users update own posts" on public.posts for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "users create own profile" on public.profiles;
create policy "users create own profile" on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
drop policy if exists "users update own profile" on public.profiles;
create policy "users update own profile" on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
drop policy if exists "users create own stories" on public.stories;
create policy "users create own stories" on public.stories for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "users delete own stories" on public.stories;
create policy "users delete own stories" on public.stories for delete to authenticated using ((select auth.uid()) = user_id);
