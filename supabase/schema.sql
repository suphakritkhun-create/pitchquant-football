-- PITCHQUANT schema. Run in the Supabase SQL editor (or `supabase db push`).
create table if not exists public.prediction_records (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data        jsonb not null,               -- full PredictionRecord (input, analysis, score, bets)
  is_demo     boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists prediction_records_user_updated on public.prediction_records (user_id, updated_at desc);

alter table public.prediction_records enable row level security;

-- Each user can only see and change their own rows.
create policy "own rows select" on public.prediction_records for select using (user_id = auth.uid());
create policy "own rows insert" on public.prediction_records for insert with check (user_id = auth.uid());
create policy "own rows update" on public.prediction_records for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows delete" on public.prediction_records for delete using (user_id = auth.uid());
