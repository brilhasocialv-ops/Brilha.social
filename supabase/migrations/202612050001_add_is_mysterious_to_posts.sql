alter table public.posts
  add column if not exists is_mysterious boolean not null default false;

update public.posts
set is_mysterious = true,
    caption = substring(caption from length('[[BRILHA_MISTERIO]]') + 1)
where caption like '[[BRILHA_MISTERIO]]%';
