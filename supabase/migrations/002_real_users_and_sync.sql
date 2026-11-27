-- Real accounts, offline-first sync and safe friend requests.
-- Apply after 001_initial_schema.sql.

-- 1. Profiles. A profile (and with it the handle) exists only once the email is confirmed, so
--    sign-ups that are never confirmed cannot hold handles. With confirmation off, Supabase sets
--    email_confirmed_at on insert and the profile is created straight away.
create or replace function public.ensure_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_base text;
  v_handle text;
  v_try int := 0;
begin
  if new.email_confirmed_at is null or exists (select 1 from public.profiles where id = new.id) then
    return new;
  end if;
  v_base := left(regexp_replace(lower(coalesce(new.raw_user_meta_data ->> 'handle', '')), '[^a-z0-9_]', '', 'g'), 20);
  if char_length(v_base) < 2 then
    v_base := 'user';
  end if;
  -- Someone confirmed the same handle first: add a number rather than fail the confirmation.
  -- The insert itself is retried, so two people confirming the same handle at once both succeed.
  loop
    v_handle := case when v_try = 0 then v_base else v_base || '_' || v_try end;
    begin
      insert into public.profiles (id, handle, display_name, monogram_color)
      values (
        new.id,
        v_handle,
        left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), v_handle), 60),
        coalesce(substring(new.raw_user_meta_data ->> 'monogram_color' from '^#[0-9A-Fa-f]{6}$'), '#D6F84A')
      );
      return new;
    exception when unique_violation then
      if exists (select 1 from public.profiles where id = new.id) then
        return new;
      end if;
      v_try := v_try + 1;
      if v_try > 1000 then
        raise;
      end if;
    end;
  end loop;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
drop trigger if exists on_auth_user_confirmed on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.ensure_profile();
create trigger on_auth_user_confirmed
  after update of email_confirmed_at on auth.users
  for each row execute function public.ensure_profile();

-- Confirmed accounts made before this migration get their profile now.
update auth.users set email_confirmed_at = email_confirmed_at
where email_confirmed_at is not null
  and not exists (select 1 from public.profiles p where p.id = auth.users.id);

create or replace function public.handle_available(p_handle text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_handle ~ '^[a-z0-9_]{2,24}$'
    and not exists (select 1 from public.profiles where handle = p_handle);
$$;

grant execute on function public.handle_available(text) to anon, authenticated;

-- Profiles: only signed-in users can look people up.
drop policy if exists "Profiles are readable by authenticated and invited users" on public.profiles;
drop policy if exists "Signed-in users can read profiles" on public.profiles;
create policy "Signed-in users can read profiles"
  on public.profiles for select
  to authenticated
  using (true);

-- Profiles are made by ensure_profile only; players may still edit their own.
drop policy if exists "Users can insert their own profile" on public.profiles;

-- 2. Server clock, so devices stamp picks with the same time source.
create or replace function public.server_now()
returns timestamptz
language sql
stable
as $$ select now() $$;

grant execute on function public.server_now() to anon, authenticated;

-- 3. Stances: soft deletes plus newest-wins on the (server-aligned) time the pick was made.
alter table public.stances alter column choice drop not null;
alter table public.stances add column if not exists deleted boolean not null default false;
alter table public.stances add column if not exists client_updated_at timestamptz not null default now();
alter table public.stances drop constraint if exists stance_choice_shape;
alter table public.stances add constraint stance_choice_shape
  check ((deleted and choice is null) or (not deleted and choice is not null and char_length(choice) between 1 and 120));

-- Writes go through push_stances so every device follows the same conflict rule.
drop policy if exists "Users insert their own stances" on public.stances;
drop policy if exists "Users update their own stances" on public.stances;
drop policy if exists "Users delete their own stances" on public.stances;

drop function if exists public.push_stances(jsonb);
create or replace function public.push_stances(p_rows jsonb, p_user uuid default null)
returns table (question_id text, choice text, deleted boolean, client_updated_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  -- A tab still holding another account's picks must not write them into this account.
  if p_user is not null and p_user <> v_uid then
    raise exception 'signed in as a different account' using errcode = '28000';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'bad batch' using errcode = '22023';
  end if;

  -- Malformed rows are skipped, not fatal, so one bad row never blocks the rest.
  insert into public.stances as s (user_id, question_id, choice, deleted, client_updated_at, updated_at)
  select v_uid,
         r.question_id,
         case when coalesce(r.deleted, false) then null else r.choice end,
         coalesce(r.deleted, false),
         least(r.client_updated_at, now()),
         now()
  from jsonb_to_recordset(p_rows) as r(question_id text, choice text, deleted boolean, client_updated_at timestamptz)
  where r.question_id ~ '^(Q[0-9]{3}|C[0-9A-Z]{4,32})$'
    and r.client_updated_at is not null
    and (coalesce(r.deleted, false) or char_length(r.choice) between 1 and 120)
  on conflict (user_id, question_id) do update
    set choice = excluded.choice,
        deleted = excluded.deleted,
        client_updated_at = excluded.client_updated_at,
        updated_at = now()
    where s.client_updated_at < excluded.client_updated_at;

  return query
    select s.question_id, s.choice, s.deleted, s.client_updated_at
    from public.stances s
    where s.user_id = v_uid
      and s.question_id in (select x ->> 'question_id' from jsonb_array_elements(p_rows) x);
end;
$$;

grant execute on function public.push_stances(jsonb, uuid) to authenticated;

-- 4. Friendships: one row per pair, only the person asked can accept, and ends are soft
--    ('declined', 'removed') so both people get a filtered realtime update.
drop policy if exists "Users can request friendships" on public.friendships;
drop policy if exists "Participants can update friendship status" on public.friendships;
drop policy if exists "Participants can remove friendships" on public.friendships;

alter table public.friendships drop constraint if exists friendships_status_check;
alter table public.friendships add constraint friendships_status_check
  check (status in ('pending', 'accepted', 'declined', 'removed'));

create unique index if not exists friendships_one_row_per_pair
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));

create or replace function public.request_friend(p_handle text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_peer uuid;
  v_row public.friendships;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  select id into v_peer from public.profiles where handle = lower(trim(both '@' from coalesce(p_handle, '')));
  if v_peer is null then
    return 'not_found';
  end if;
  if v_peer = v_uid then
    return 'self';
  end if;

  for attempt in 1..2 loop
    select * into v_row from public.friendships
    where least(requester_id, addressee_id) = least(v_uid, v_peer)
      and greatest(requester_id, addressee_id) = greatest(v_uid, v_peer)
    for update;

    if v_row.id is null then
      begin
        insert into public.friendships (requester_id, addressee_id, status) values (v_uid, v_peer, 'pending');
        return 'requested';
      exception when unique_violation then
        -- They asked at the same moment; read their row and continue below.
        continue;
      end;
    end if;

    if v_row.status = 'accepted' then
      return 'already_friends';
    end if;
    if v_row.status = 'pending' and v_row.requester_id = v_peer then
      -- They already asked us: asking back accepts.
      update public.friendships set status = 'accepted', updated_at = now() where id = v_row.id;
      return 'accepted';
    end if;
    if v_row.status = 'pending' then
      return 'requested';
    end if;
    -- Someone who was declined cannot ask the same person again for a week. They are told the
    -- request went out, so a decline is never announced.
    if v_row.status = 'declined' and v_row.requester_id = v_uid and v_row.updated_at > now() - interval '7 days' then
      return 'requested';
    end if;
    -- Declined or removed before: start a fresh request from us.
    update public.friendships
      set requester_id = v_uid, addressee_id = v_peer, status = 'pending', updated_at = now()
      where id = v_row.id;
    return 'requested';
  end loop;
  raise exception 'friend request conflict' using errcode = '40001';
end;
$$;

create or replace function public.respond_friend(p_peer uuid, p_accept boolean)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_count int;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  update public.friendships
    set status = case when p_accept then 'accepted' else 'declined' end, updated_at = now()
    where requester_id = p_peer and addressee_id = v_uid and status = 'pending';
  get diagnostics v_count = row_count;
  return case when v_count = 0 then 'gone' when p_accept then 'accepted' else 'declined' end;
end;
$$;

create or replace function public.remove_friend(p_peer uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  update public.friendships
    set status = 'removed', updated_at = now()
    where least(requester_id, addressee_id) = least(auth.uid(), p_peer)
      and greatest(requester_id, addressee_id) = greatest(auth.uid(), p_peer)
      and status in ('pending', 'accepted');
  return 'removed';
end;
$$;

grant execute on function public.request_friend(text) to authenticated;
grant execute on function public.respond_friend(uuid, boolean) to authenticated;
grant execute on function public.remove_friend(uuid) to authenticated;

-- 5. Custom questions: same limits as the app, and idempotent creates from offline devices.
alter table public.custom_questions add column if not exists updated_at timestamptz not null default now();

create or replace function public.valid_options(p jsonb)
returns boolean
language sql
immutable
as $$
  select jsonb_typeof(p) = 'array'
    and jsonb_array_length(p) between 2 and 4
    and not exists (
      select 1 from jsonb_array_elements(p) e
      where jsonb_typeof(e) <> 'string' or char_length(e #>> '{}') not between 1 and 120
    );
$$;

alter table public.custom_questions drop constraint if exists custom_questions_options_shape;
alter table public.custom_questions add constraint custom_questions_options_shape
  check (public.valid_options(options) and id ~ '^C[0-9A-Z]{4,32}$') not valid;

-- 6. Realtime: clients subscribe with filters to their own circle (see subscribeToChanges).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.stances;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.friendships;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.custom_questions;
    exception when duplicate_object then null;
    end;
  end if;
end;
$$;

create index if not exists idx_custom_questions_creator on public.custom_questions (creator_id);
create index if not exists idx_friendships_addressee on public.friendships (addressee_id);
