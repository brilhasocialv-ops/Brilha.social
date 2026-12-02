create or replace function public.notify_followers_on_new_post()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (
    recipient_id,
    actor_id,
    post_id,
    notification_type,
    body
  )
  select f.follower_id, new.user_id, new.id, 'new_post', 'publicou uma nova publicação'
  from public.follows f
  where f.following_id = new.user_id
    and f.follower_id <> new.user_id;
  return new;
end;
$$;

drop trigger if exists posts_notify_followers on public.posts;
create trigger posts_notify_followers
after insert on public.posts
for each row
execute function public.notify_followers_on_new_post();
