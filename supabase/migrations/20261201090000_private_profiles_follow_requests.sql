-- Brilha: private profiles, approved follows and private media
alter table public.profiles add column if not exists is_private boolean not null default false;

create or replace function public.can_view_profile(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    auth.uid() = p_profile_id
    or not coalesce((select p.is_private from public.profiles p where p.id = p_profile_id), false)
    or exists (
      select 1 from public.follows f
      where f.follower_id = auth.uid()
        and f.following_id = p_profile_id
    );
$$;
revoke all on function public.can_view_profile(uuid) from public;
grant execute on function public.can_view_profile(uuid) to authenticated;

-- Safe directory card: private accounts expose only their public-facing identity.
create or replace view public.public_profile_cards
with (security_barrier = true, security_invoker = false)
as
select id, username, display_name, avatar_url, is_private
from public.profiles;
grant select on public.public_profile_cards to authenticated;

create table if not exists public.follow_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  target_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','rejected')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint follow_requests_not_self check (requester_id <> target_id)
);
create unique index if not exists follow_requests_one_pending
  on public.follow_requests(requester_id,target_id) where status='pending';
create index if not exists follow_requests_target_pending
  on public.follow_requests(target_id,created_at desc) where status='pending';
alter table public.follow_requests enable row level security;
drop policy if exists "participants read follow requests" on public.follow_requests;
create policy "participants read follow requests" on public.follow_requests
for select to authenticated
using (requester_id = auth.uid() or target_id = auth.uid());
drop policy if exists "requester creates follow request" on public.follow_requests;
create policy "requester creates follow request" on public.follow_requests
for insert to authenticated
with check (
  requester_id = auth.uid()
  and status = 'pending'
  and exists (select 1 from public.public_profile_cards p where p.id = target_id and p.is_private = true)
);
drop policy if exists "participants cancel pending request" on public.follow_requests;
create policy "participants cancel pending request" on public.follow_requests
for delete to authenticated
using ((requester_id = auth.uid() or target_id = auth.uid()) and status = 'pending');

create or replace function public.respond_to_follow_request(p_request_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  req public.follow_requests%rowtype;
begin
  select * into req from public.follow_requests
  where id = p_request_id and target_id = auth.uid() and status = 'pending'
  for update;
  if not found then
    raise exception 'Solicitação não encontrada ou já respondida.';
  end if;
  update public.follow_requests
     set status = case when p_accept then 'accepted' else 'rejected' end,
         responded_at = now()
   where id = p_request_id;
  if p_accept then
    insert into public.follows(follower_id,following_id)
    values(req.requester_id,req.target_id)
    on conflict do nothing;
  end if;
end;
$$;
revoke all on function public.respond_to_follow_request(uuid,boolean) from public;
grant execute on function public.respond_to_follow_request(uuid,boolean) to authenticated;

-- Profiles: public profiles remain visible; private profiles are visible only to owner/approved followers.
drop policy if exists "profiles publicly readable for username lookup" on public.profiles;
drop policy if exists "profiles readable by authenticated users" on public.profiles;
drop policy if exists "profiles visible according to privacy" on public.profiles;
create policy "profiles visible according to privacy" on public.profiles
for select to authenticated using (public.can_view_profile(id));

-- Prevent direct follows of private profiles; approval RPC is the only path that creates those edges.
drop policy if exists "users follow as themselves" on public.follows;
create policy "users follow public profiles as themselves" on public.follows
for insert to authenticated
with check (
  follower_id = auth.uid()
  and exists (select 1 from public.profiles p where p.id = following_id and p.is_private = false)
);

-- Interactions must belong to a post the actor is allowed to see.
drop policy if exists "users create own comments" on public.comments;
create policy "users comment on visible posts" on public.comments
for insert to authenticated
with check (
  user_id = auth.uid()
  and exists (select 1 from public.posts p where p.id = post_id and public.can_view_profile(p.user_id))
);
drop policy if exists "users like as themselves" on public.likes;
create policy "users like visible posts" on public.likes
for insert to authenticated
with check (
  user_id = auth.uid()
  and exists (select 1 from public.posts p where p.id = post_id and public.can_view_profile(p.user_id))
);
drop policy if exists "Users can write shouts on other profiles" on public.profile_shouts;
create policy "Users can write shouts on visible profiles" on public.profile_shouts
for insert to authenticated
with check (
  author_id = auth.uid()
  and profile_id <> auth.uid()
  and public.can_view_profile(profile_id)
);

-- Content tables are protected at the database layer, not merely hidden in the UI.
drop policy if exists "posts readable by authenticated users" on public.posts;
drop policy if exists "posts visible according to profile privacy" on public.posts;
create policy "posts visible according to profile privacy" on public.posts
for select to authenticated using (public.can_view_profile(user_id));

drop policy if exists "stories readable by authenticated users" on public.stories;
drop policy if exists "stories visible according to profile privacy" on public.stories;
create policy "stories visible according to profile privacy" on public.stories
for select to authenticated using (expires_at > now() and public.can_view_profile(user_id));

drop policy if exists "Authenticated users can read profile shouts" on public.profile_shouts;
drop policy if exists "profile shouts visible according to profile privacy" on public.profile_shouts;
create policy "profile shouts visible according to profile privacy" on public.profile_shouts
for select to authenticated using (public.can_view_profile(profile_id));

drop policy if exists "Spotify shares are visible to authenticated users" on public.spotify_shares;
drop policy if exists "Spotify shares visible according to profile privacy" on public.spotify_shares;
create policy "Spotify shares visible according to profile privacy" on public.spotify_shares
for select to authenticated using (public.can_view_profile(user_id));

drop policy if exists "comments readable by authenticated users" on public.comments;
drop policy if exists "comments visible with parent post" on public.comments;
create policy "comments visible with parent post" on public.comments
for select to authenticated using (
  exists (select 1 from public.posts p where p.id = post_id and public.can_view_profile(p.user_id))
);

drop policy if exists "likes readable by authenticated users" on public.likes;
drop policy if exists "likes visible with parent post" on public.likes;
create policy "likes visible with parent post" on public.likes
for select to authenticated using (
  exists (select 1 from public.posts p where p.id = post_id and public.can_view_profile(p.user_id))
);

-- Keep public follow relationships discoverable only when both profiles are visible.
drop policy if exists "follows readable by authenticated users" on public.follows;
drop policy if exists "follows visible to connected profiles" on public.follows;
create policy "follows visible to connected profiles" on public.follows
for select to authenticated using (
  follower_id = auth.uid()
  or following_id = auth.uid()
  or (public.can_view_profile(follower_id) and public.can_view_profile(following_id))
);

-- Make post/story media private; profile avatars remain public.
update storage.buckets set public = false where id = 'brilha-media';
drop policy if exists "public read Brilha images" on storage.objects;
drop policy if exists "public read Brilha avatars" on storage.objects;
create policy "public read Brilha avatars" on storage.objects
for select to authenticated using (bucket_id = 'brilha-avatars');

create or replace function public.can_view_brila_media_object(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, storage
as $$
declare
  owner_folder text;
begin
  owner_folder := (storage.foldername(object_name))[1];
  if owner_folder is null then return false; end if;
  return public.can_view_profile(owner_folder::uuid);
exception when others then
  return false;
end;
$$;
revoke all on function public.can_view_brila_media_object(text) from public;
grant execute on function public.can_view_brila_media_object(text) to authenticated;

drop policy if exists "approved users read Brilha media" on storage.objects;
create policy "approved users read Brilha media" on storage.objects
for select to authenticated using (
  bucket_id = 'brilha-media'
  and public.can_view_brila_media_object(name)
);
