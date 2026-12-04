-- Video Feed App: database schema
--
-- Run this once in the Supabase SQL editor (Dashboard > SQL Editor > New query).
-- It is safe to re-run: every statement is idempotent.
--
-- Users live in Supabase Auth (auth.users). Every row in these tables carries
-- user_id, and row-level security limits each user to their own rows.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.collections (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (char_length(trim(name)) between 1 and 80),
  description text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create unique index if not exists collections_user_name_idx
  on public.collections (user_id, lower(name));

create table if not exists public.videos (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  url               text not null,                 -- what was pasted (cleaned)
  canonical_url     text not null,                 -- stable form used to spot duplicates
  provider          text not null default 'other', -- youtube, vimeo, tiktok, file, other, ...
  provider_video_id text,                          -- provider's own id when known
  title             text,
  thumbnail_url     text,
  author_name       text,
  author_url        text,
  duration_seconds  integer check (duration_seconds is null or duration_seconds >= 0),
  embed_url         text,                          -- iframe src (embed_kind = iframe) or media file (embed_kind = video)
  embed_html        text,                          -- raw oEmbed html, for script-based embeds (embed_kind = html)
  embed_kind        text check (embed_kind is null or embed_kind in ('iframe', 'video', 'html')),
  embeddable        boolean not null default false,
  site_name         text,
  description       text,
  notes             text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (user_id, canonical_url)
);

create index if not exists videos_user_created_idx
  on public.videos (user_id, created_at desc);

create table if not exists public.tags (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (char_length(trim(name)) between 1 and 40),
  created_at timestamptz not null default now()
);

create unique index if not exists tags_user_name_idx
  on public.tags (user_id, lower(name));

create table if not exists public.video_tags (
  video_id uuid not null references public.videos (id) on delete cascade,
  tag_id   uuid not null references public.tags (id) on delete cascade,
  user_id  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  primary key (video_id, tag_id)
);

create index if not exists video_tags_tag_idx on public.video_tags (tag_id);

create table if not exists public.collection_videos (
  collection_id uuid not null references public.collections (id) on delete cascade,
  video_id      uuid not null references public.videos (id) on delete cascade,
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  position      integer not null,               -- filled by trigger when omitted
  added_at      timestamptz not null default now(),
  primary key (collection_id, video_id)
);

create index if not exists collection_videos_video_idx on public.collection_videos (video_id);

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

drop trigger if exists collections_set_updated_at on public.collections;
create trigger collections_set_updated_at
  before update on public.collections
  for each row execute function public.set_updated_at();

drop trigger if exists videos_set_updated_at on public.videos;
create trigger videos_set_updated_at
  before update on public.videos
  for each row execute function public.set_updated_at();

-- Append new collection entries at the end when no position is given.
create or replace function public.set_collection_video_position()
returns trigger
language plpgsql
as $$
begin
  if new.position is null then
    select coalesce(max(position), 0) + 1
      into new.position
      from public.collection_videos
     where collection_id = new.collection_id;
  end if;
  return new;
end;
$$;

drop trigger if exists collection_videos_set_position on public.collection_videos;
create trigger collection_videos_set_position
  before insert on public.collection_videos
  for each row execute function public.set_collection_video_position();

-- ---------------------------------------------------------------------------
-- Feed view: one row per video with its collection and tag ids as arrays.
-- security_invoker means the caller's row-level security applies.
-- ---------------------------------------------------------------------------

create or replace view public.video_feed
with (security_invoker = true)
as
select
  v.*,
  coalesce(array_agg(distinct cv.collection_id) filter (where cv.collection_id is not null), '{}'::uuid[]) as collection_ids,
  coalesce(array_agg(distinct vt.tag_id)        filter (where vt.tag_id is not null),        '{}'::uuid[]) as tag_ids
from public.videos v
left join public.collection_videos cv on cv.video_id = v.id
left join public.video_tags vt on vt.video_id = v.id
group by v.id;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.collections       enable row level security;
alter table public.videos            enable row level security;
alter table public.tags              enable row level security;
alter table public.video_tags        enable row level security;
alter table public.collection_videos enable row level security;

-- One policy per action per table, all keyed on user_id.

drop policy if exists "collections: own rows" on public.collections;
create policy "collections: own rows" on public.collections
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "videos: own rows" on public.videos;
create policy "videos: own rows" on public.videos
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "tags: own rows" on public.tags;
create policy "tags: own rows" on public.tags
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "video_tags: own rows" on public.video_tags;
create policy "video_tags: own rows" on public.video_tags
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "collection_videos: own rows" on public.collection_videos;
create policy "collection_videos: own rows" on public.collection_videos
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- Grants (Supabase's API roles)
-- ---------------------------------------------------------------------------

grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.collections, public.videos, public.tags, public.video_tags, public.collection_videos
  to authenticated;
grant select on public.video_feed to authenticated;

-- Signed-out visitors get nothing.
revoke all on public.collections, public.videos, public.tags, public.video_tags, public.collection_videos, public.video_feed from anon;
