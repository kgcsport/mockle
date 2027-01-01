begin;
create table public.mockle_puzzles (
  code text primary key default replace(gen_random_uuid()::text, '-', ''),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  puzzle jsonb not null check (jsonb_typeof(puzzle) = 'object' and octet_length(puzzle::text) <= 16384),
  published boolean not null default false,
  created_at timestamptz not null default now()
);
create index mockle_owner on public.mockle_puzzles(owner_id, created_at desc);
alter table public.mockle_puzzles enable row level security;
revoke all on public.mockle_puzzles from public, anon, authenticated;
grant select (code,puzzle) on public.mockle_puzzles to anon;
grant select, insert (puzzle,published), update (puzzle,published) on public.mockle_puzzles to authenticated;

-- PostgREST supplies the request headers. A missing code matches no rows.
create policy play_by_link on public.mockle_puzzles for select to anon
  using (published and code = (select current_setting('request.headers', true)::jsonb ->> 'x-mockle-code'));
create policy manage_own on public.mockle_puzzles for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()) and (select auth.jwt()->>'email') <> '');
commit;
