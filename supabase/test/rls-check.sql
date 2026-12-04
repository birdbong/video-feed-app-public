-- Exercises the schema as two different users and checks that RLS keeps them apart.
-- Run after local-stub.sql and schema.sql. Raises an exception if a check fails.

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'a@example.com'),
  ('22222222-2222-2222-2222-222222222222', 'b@example.com');

-- ---- User A creates data
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', false);

insert into public.collections (name) values ('DJ sets'), ('Lighting');
insert into public.tags (name) values ('techno'), ('tutorial');

insert into public.videos (url, canonical_url, provider, provider_video_id, title, embeddable)
values ('https://youtu.be/abc', 'https://www.youtube.com/watch?v=abc', 'youtube', 'abc', 'First video', true),
       ('https://vimeo.com/123', 'https://vimeo.com/123', 'vimeo', '123', 'Second video', true);

-- Video 1 in both collections, video 2 in one; positions filled by trigger
insert into public.collection_videos (collection_id, video_id)
select c.id, v.id from public.collections c, public.videos v
where c.name = 'DJ sets' and v.title in ('First video', 'Second video');
insert into public.collection_videos (collection_id, video_id)
select c.id, v.id from public.collections c, public.videos v
where c.name = 'Lighting' and v.title = 'First video';

insert into public.video_tags (video_id, tag_id)
select v.id, t.id from public.videos v, public.tags t where v.title = 'First video' and t.name = 'techno';

do $$
declare
  n int;
  p int[];
begin
  select count(*) into n from public.video_feed;
  if n <> 2 then raise exception 'expected 2 feed rows for user A, got %', n; end if;

  select cardinality(collection_ids) into n from public.video_feed where title = 'First video';
  if n <> 2 then raise exception 'expected First video in 2 collections, got %', n; end if;

  select cardinality(tag_ids) into n from public.video_feed where title = 'First video';
  if n <> 1 then raise exception 'expected First video to have 1 tag, got %', n; end if;

  select array_agg(position order by position) into p from public.collection_videos cv
  join public.collections c on c.id = cv.collection_id where c.name = 'DJ sets';
  if p <> array[1,2] then raise exception 'expected positions 1,2 got %', p; end if;

  -- filter by collection + tag, the way the app does it
  select count(*) into n from public.video_feed
  where collection_ids @> array[(select id from public.collections where name = 'DJ sets')]
    and tag_ids @> array[(select id from public.tags where name = 'techno')];
  if n <> 1 then raise exception 'expected 1 row for collection+tag filter, got %', n; end if;
end $$;

-- Duplicate canonical URL for same user must fail
do $$
begin
  insert into public.videos (url, canonical_url) values ('x', 'https://www.youtube.com/watch?v=abc');
  raise exception 'duplicate canonical_url was allowed';
exception when unique_violation then
  null;
end $$;

-- Tag names are unique case-insensitively
do $$
begin
  insert into public.tags (name) values ('Techno');
  raise exception 'case-variant duplicate tag was allowed';
exception when unique_violation then
  null;
end $$;

-- updated_at trigger
do $$
declare
  before_ts timestamptz;
  after_ts timestamptz;
begin
  select updated_at into before_ts from public.videos where title = 'First video';
  perform pg_sleep(0.01);
  update public.videos set title = 'First video (edited)' where title = 'First video';
  select updated_at into after_ts from public.videos where title = 'First video (edited)';
  if after_ts <= before_ts then raise exception 'updated_at did not advance'; end if;
end $$;

-- ---- User B sees nothing of A's, and cannot write rows as A
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', false);

do $$
declare n int;
begin
  select count(*) into n from public.videos;          if n <> 0 then raise exception 'B can see A videos'; end if;
  select count(*) into n from public.video_feed;      if n <> 0 then raise exception 'B can see A feed'; end if;
  select count(*) into n from public.collections;     if n <> 0 then raise exception 'B can see A collections'; end if;
  select count(*) into n from public.tags;            if n <> 0 then raise exception 'B can see A tags'; end if;
  select count(*) into n from public.collection_videos; if n <> 0 then raise exception 'B can see A collection_videos'; end if;
  select count(*) into n from public.video_tags;      if n <> 0 then raise exception 'B can see A video_tags'; end if;
end $$;

do $$
begin
  insert into public.videos (user_id, url, canonical_url)
  values ('11111111-1111-1111-1111-111111111111', 'x', 'y');
  raise exception 'B inserted a row owned by A';
exception when insufficient_privilege then
  null;
end $$;

-- B can insert their own and A's duplicate canonical URL is fine for B
insert into public.videos (url, canonical_url) values ('https://youtu.be/abc', 'https://www.youtube.com/watch?v=abc');

do $$
declare n int;
begin
  select count(*) into n from public.video_feed; if n <> 1 then raise exception 'B should see exactly 1 feed row, got %', n; end if;
end $$;

-- ---- anon sees nothing at all
reset role;
set role anon;
do $$
begin
  perform count(*) from public.videos;
  raise exception 'anon could read videos';
exception when insufficient_privilege then
  null;
end $$;
reset role;

select 'ALL RLS CHECKS PASSED' as result;
