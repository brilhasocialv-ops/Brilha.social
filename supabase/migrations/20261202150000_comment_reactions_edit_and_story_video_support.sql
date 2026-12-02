alter table public.comments enable row level security;
create policy "users update own comments" on public.comments
for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create table if not exists public.comment_reactions (
  id uuid primary key default gen_random_uuid(),
  comment_id uuid not null references public.comments(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (emoji in ('❤️','😂','😮','😢','🔥','👏')),
  created_at timestamptz not null default now(),
  unique (comment_id, user_id)
);
create index if not exists comment_reactions_comment_idx on public.comment_reactions(comment_id);
alter table public.comment_reactions enable row level security;
create policy "comment reactions readable by authenticated users" on public.comment_reactions
for select to authenticated using (true);
create policy "users add own comment reactions" on public.comment_reactions
for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "users change own comment reactions" on public.comment_reactions
for update to authenticated using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);
create policy "users remove own comment reactions" on public.comment_reactions
for delete to authenticated using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.comment_reactions to authenticated;

update storage.buckets
set file_size_limit = 104857600,
    allowed_mime_types = array[
      'image/jpeg','image/png','image/webp',
      'audio/mpeg','audio/mp3','audio/mp4','audio/x-m4a','audio/aac','audio/wav','audio/x-wav','audio/ogg','audio/webm','audio/3gpp',
      'video/mp4','video/webm','video/quicktime','video/x-m4v','video/3gpp'
    ]
where id = 'brilha-media';