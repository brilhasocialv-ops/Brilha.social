-- Persist the creator-selected Spotify player position for each Story.
alter table public.stories
  add column if not exists music_position_x double precision not null default 50,
  add column if not exists music_position_y double precision not null default 16;

alter table public.stories
  add constraint stories_music_position_x_range
    check (music_position_x >= 0 and music_position_x <= 100),
  add constraint stories_music_position_y_range
    check (music_position_y >= 0 and music_position_y <= 100);
