create or replace function public.register_story_view(p_story_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  insert into public.story_views (story_id, viewer_id)
  select s.id, auth.uid()
  from public.stories s
  where s.id = p_story_id
    and s.user_id <> auth.uid()
    and s.expires_at > now()
  on conflict (story_id, viewer_id) do nothing;

  return true;
end;
$$;

create or replace function public.get_story_viewers(p_story_id uuid)
returns table (
  viewer_id uuid,
  viewed_at timestamptz,
  username text,
  display_name text,
  avatar_url text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    sv.viewer_id,
    sv.viewed_at,
    p.username,
    p.display_name,
    p.avatar_url
  from public.story_views sv
  join public.stories s on s.id = sv.story_id
  left join public.profiles p on p.id = sv.viewer_id
  where sv.story_id = p_story_id
    and s.user_id = auth.uid()
  order by sv.viewed_at desc;
$$;

revoke all on function public.register_story_view(uuid) from public, anon;
revoke all on function public.get_story_viewers(uuid) from public, anon;
grant execute on function public.register_story_view(uuid) to authenticated;
grant execute on function public.get_story_viewers(uuid) to authenticated;