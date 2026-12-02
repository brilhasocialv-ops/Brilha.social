create table if not exists public.message_reactions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  emoji text not null check (emoji in ('❤️','😂','😍','😮','😭','🔥','👏','🥰','👍','🎉','🤔','✨')),
  created_at timestamptz not null default now(),
  unique (message_id,user_id)
);
alter table public.message_reactions enable row level security;
drop policy if exists "conversation members read message reactions" on public.message_reactions;
create policy "conversation members read message reactions" on public.message_reactions
for select to authenticated using (
  exists (select 1 from public.messages m where m.id=message_id and private.is_conversation_member(m.conversation_id))
);
drop policy if exists "members add own message reactions" on public.message_reactions;
create policy "members add own message reactions" on public.message_reactions
for insert to authenticated with check (
  user_id=(select auth.uid()) and exists (
    select 1 from public.messages m where m.id=message_id and private.is_conversation_member(m.conversation_id)
  )
);
drop policy if exists "members remove own message reactions" on public.message_reactions;
create policy "members remove own message reactions" on public.message_reactions
for delete to authenticated using (user_id=(select auth.uid()));
drop policy if exists "senders edit own messages" on public.messages;
create policy "senders edit own messages" on public.messages
for update to authenticated using (sender_id=(select auth.uid()))
with check (sender_id=(select auth.uid()) and private.is_conversation_member(conversation_id));
