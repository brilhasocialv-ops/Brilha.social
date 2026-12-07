-- User-controlled blocking and muting, with server-side enforcement.
create table if not exists public.user_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint user_blocks_no_self check (blocker_id <> blocked_id)
);
create table if not exists public.user_mutes (
  muter_id uuid not null references public.profiles(id) on delete cascade,
  muted_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (muter_id, muted_id),
  constraint user_mutes_no_self check (muter_id <> muted_id)
);
create index if not exists user_blocks_blocked_idx on public.user_blocks(blocked_id);
create index if not exists user_mutes_muted_idx on public.user_mutes(muted_id);
alter table public.user_blocks enable row level security;
alter table public.user_mutes enable row level security;
grant select, insert, delete on public.user_blocks to authenticated;
grant select, insert, delete on public.user_mutes to authenticated;
drop policy if exists "users read own blocks" on public.user_blocks;
create policy "users read own blocks" on public.user_blocks for select to authenticated using (blocker_id = (select auth.uid()));
drop policy if exists "users create own blocks" on public.user_blocks;
create policy "users create own blocks" on public.user_blocks for insert to authenticated with check (blocker_id = (select auth.uid()));
drop policy if exists "users remove own blocks" on public.user_blocks;
create policy "users remove own blocks" on public.user_blocks for delete to authenticated using (blocker_id = (select auth.uid()));
drop policy if exists "users read own mutes" on public.user_mutes;
create policy "users read own mutes" on public.user_mutes for select to authenticated using (muter_id = (select auth.uid()));
drop policy if exists "users create own mutes" on public.user_mutes;
create policy "users create own mutes" on public.user_mutes for insert to authenticated with check (muter_id = (select auth.uid()));
drop policy if exists "users remove own mutes" on public.user_mutes;
create policy "users remove own mutes" on public.user_mutes for delete to authenticated using (muter_id = (select auth.uid()));

drop policy if exists "posts readable according to profile privacy" on public.posts;
create policy "posts readable according to profile privacy" on public.posts
for select to authenticated
using (
  can_view_profile_content(user_id)
  and not exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = (select auth.uid()) and b.blocked_id = posts.user_id)
       or (b.blocker_id = posts.user_id and b.blocked_id = (select auth.uid()))
  )
);
drop policy if exists "stories readable according to profile privacy" on public.stories;
create policy "stories readable according to profile privacy" on public.stories
for select to authenticated
using (
  expires_at > now()
  and can_view_profile_content(user_id)
  and not exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = (select auth.uid()) and b.blocked_id = stories.user_id)
       or (b.blocker_id = stories.user_id and b.blocked_id = (select auth.uid()))
  )
);
drop policy if exists "comments readable according to post privacy" on public.comments;
create policy "comments readable according to post privacy" on public.comments
for select to authenticated
using (
  exists (
    select 1 from public.posts p
    where p.id = comments.post_id
      and can_view_profile_content(p.user_id)
      and not exists (
        select 1 from public.user_blocks b
        where (b.blocker_id = (select auth.uid()) and b.blocked_id = p.user_id)
           or (b.blocker_id = p.user_id and b.blocked_id = (select auth.uid()))
      )
  )
);
drop policy if exists "users create comments on visible posts" on public.comments;
create policy "users create comments on visible posts" on public.comments
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.posts p
    where p.id = comments.post_id
      and can_view_profile_content(p.user_id)
      and not exists (
        select 1 from public.user_blocks b
        where (b.blocker_id = (select auth.uid()) and b.blocked_id = p.user_id)
           or (b.blocker_id = p.user_id and b.blocked_id = (select auth.uid()))
      )
  )
);
drop policy if exists "members read messages" on public.messages;
create policy "members read messages" on public.messages
for select to authenticated
using (
  private.is_conversation_member(conversation_id)
  and not exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = (select auth.uid()) and b.blocked_id = messages.sender_id)
       or (b.blocker_id = messages.sender_id and b.blocked_id = (select auth.uid()))
  )
);
drop policy if exists "members send messages as themselves" on public.messages;
create policy "members send messages as themselves" on public.messages
for insert to authenticated
with check (
  sender_id = (select auth.uid())
  and private.is_conversation_member(conversation_id)
  and (
    (select count(*) from public.conversation_members cm where cm.conversation_id = messages.conversation_id) <> 2
    or not exists (
      select 1
      from public.conversation_members cm
      join public.user_blocks b
        on (b.blocker_id = (select auth.uid()) and b.blocked_id = cm.user_id)
        or (b.blocker_id = cm.user_id and b.blocked_id = (select auth.uid()))
      where cm.conversation_id = messages.conversation_id
        and cm.user_id <> (select auth.uid())
    )
  )
);
