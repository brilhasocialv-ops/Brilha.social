create table if not exists public.story_comments (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists story_comments_story_created_idx on public.story_comments(story_id, created_at);
alter table public.story_comments enable row level security;
create policy "story comments readable by authenticated users" on public.story_comments for select to authenticated using (true);
create policy "users create own story comments" on public.story_comments for insert to authenticated with check (auth.uid() = user_id);
create policy "users delete own story comments" on public.story_comments for delete to authenticated using (auth.uid() = user_id);
