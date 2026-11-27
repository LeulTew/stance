-- "I wanna know where u stand?" - Supabase Schema & Row-Level Security
-- Run via Supabase SQL Editor or `supabase db push`

create extension if not exists "pgcrypto";

-- 1. User profiles (sign-up-first social identity)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  handle text unique not null check (handle ~ '^[a-z0-9_]{2,24}$'),
  display_name text not null check (char_length(display_name) between 1 and 60),
  monogram_color text not null default '#D9381E',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "Profiles are readable by authenticated and invited users"
  on public.profiles for select
  using (true);

create policy "Users can insert their own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

create policy "Users can update their own profile"
  on public.profiles for update
  using (auth.uid() = id);

-- 2. Bidirectional friendships & pending requests
create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  addressee_id uuid not null references public.profiles (id) on delete cascade,
  status text not null check (status in ('pending', 'accepted', 'declined')) default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint no_self_friendship check (requester_id <> addressee_id),
  constraint unique_friend_pair unique (requester_id, addressee_id)
);

alter table public.friendships enable row level security;

create policy "Users see friendships they belong to"
  on public.friendships for select
  using (auth.uid() = requester_id or auth.uid() = addressee_id);

create policy "Users can request friendships"
  on public.friendships for insert
  with check (auth.uid() = requester_id);

create policy "Participants can update friendship status"
  on public.friendships for update
  using (auth.uid() = requester_id or auth.uid() = addressee_id);

create policy "Participants can remove friendships"
  on public.friendships for delete
  using (auth.uid() = requester_id or auth.uid() = addressee_id);

-- 3. Custom questions created by users
create table if not exists public.custom_questions (
  id text primary key,
  creator_id uuid not null references public.profiles (id) on delete cascade,
  category text not null,
  audience_tags text[] not null default array['Friends / GC'],
  heat_level text not null check (heat_level in ('Chill', 'Debate', 'War Zone')),
  question text not null check (char_length(question) between 4 and 180),
  options jsonb not null,
  allow_both boolean not null default false,
  allow_neither boolean not null default false,
  visual_asset_concept text not null default 'Custom stamp',
  visual_badge_id text not null default 'stamp-lightning',
  custom_image_url text,
  visibility text not null check (visibility in ('friends', 'link_only')) default 'friends',
  created_at timestamptz not null default now()
);

alter table public.custom_questions enable row level security;

create policy "Custom questions visible to creator, friends, or link viewers"
  on public.custom_questions for select
  using (
    visibility = 'link_only'
    or auth.uid() = creator_id
    or exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and ((f.requester_id = auth.uid() and f.addressee_id = creator_id)
          or (f.addressee_id = auth.uid() and f.requester_id = creator_id))
    )
  );

create policy "Users create their own custom questions"
  on public.custom_questions for insert
  with check (auth.uid() = creator_id);

create policy "Users update their own custom questions"
  on public.custom_questions for update
  using (auth.uid() = creator_id);

create policy "Users delete their own custom questions"
  on public.custom_questions for delete
  using (auth.uid() = creator_id);

-- 4. User stances (bank + custom question answers)
create table if not exists public.stances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  question_id text not null,
  choice text not null,
  updated_at timestamptz not null default now(),
  constraint unique_user_question_stance unique (user_id, question_id)
);

alter table public.stances enable row level security;

create policy "Users can view their own and accepted friends stances"
  on public.stances for select
  using (
    auth.uid() = user_id
    or exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and ((f.requester_id = auth.uid() and f.addressee_id = user_id)
          or (f.addressee_id = auth.uid() and f.requester_id = user_id))
    )
  );

create policy "Users insert their own stances"
  on public.stances for insert
  with check (auth.uid() = user_id);

create policy "Users update their own stances"
  on public.stances for update
  using (auth.uid() = user_id);

create policy "Users delete their own stances"
  on public.stances for delete
  using (auth.uid() = user_id);

create index if not exists idx_stances_user_id on public.stances (user_id);
create index if not exists idx_stances_question_id on public.stances (question_id);
create index if not exists idx_friendships_pair on public.friendships (requester_id, addressee_id);
