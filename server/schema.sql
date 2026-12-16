create table if not exists public.profiles (
    id uuid primary key references auth.users (id) on delete cascade,
    name text not null check (char_length(name) between 2 and 100),
    school text not null check (char_length(school) between 2 and 150),
    level text not null check (level in ('Junior Secondary', 'Senior Secondary')),
    grade text not null check (grade in ('JSS 1', 'JSS 2', 'JSS 3', 'SS 1', 'SS 2', 'SS 3')),
    created_at timestamptz not null default now(),
    constraint profile_grade_matches_level check (
        (level = 'Junior Secondary' and grade in ('JSS 1', 'JSS 2', 'JSS 3'))
        or
        (level = 'Senior Secondary' and grade in ('SS 1', 'SS 2', 'SS 3'))
    )
);

create table if not exists public.user_roles (
    user_id uuid primary key references auth.users (id) on delete cascade,
    role text not null check (role = 'admin'),
    created_at timestamptz not null default now()
);

create table if not exists public.community_messages (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles (id) on delete cascade,
    level text not null check (level in ('Junior Secondary', 'Senior Secondary')),
    text text not null check (char_length(trim(text)) between 1 and 500),
    created_at timestamptz not null default now()
);

create index if not exists community_messages_level_created_idx
    on public.community_messages (level, created_at desc);

alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.community_messages enable row level security;

revoke all on public.user_roles from anon, authenticated;
grant select, insert, update, delete on public.user_roles to service_role;
grant select on public.profiles to authenticated;
grant select, insert on public.community_messages to authenticated;

drop policy if exists "Signed-in members can read profiles" on public.profiles;
create policy "Signed-in members can read profiles"
    on public.profiles for select
    to authenticated
    using (true);

drop policy if exists "Signed-in members can read community messages" on public.community_messages;
create policy "Signed-in members can read community messages"
    on public.community_messages for select
    to authenticated
    using (true);

drop policy if exists "Members can post only in their school-level channel" on public.community_messages;
create policy "Members can post only in their school-level channel"
    on public.community_messages for insert
    to authenticated
    with check (
        user_id = (select auth.uid())
        and exists (
            select 1
            from public.profiles
            where profiles.id = (select auth.uid())
              and profiles.level = community_messages.level
        )
    );

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    profile_name text := nullif(trim(new.raw_user_meta_data ->> 'name'), '');
    profile_school text := nullif(trim(new.raw_user_meta_data ->> 'school'), '');
    profile_level text := new.raw_user_meta_data ->> 'level';
    profile_grade text := new.raw_user_meta_data ->> 'grade';
begin
    if profile_name is null
       and profile_school is null
       and profile_level is null
       and profile_grade is null then
        return new;
    end if;

    if profile_name is null or char_length(profile_name) < 2 or char_length(profile_name) > 100 then
        raise exception 'A valid participant name is required';
    end if;

    if profile_school is null or char_length(profile_school) < 2 or char_length(profile_school) > 150 then
        raise exception 'A valid school name is required';
    end if;

    if not (
        (profile_level = 'Junior Secondary' and profile_grade in ('JSS 1', 'JSS 2', 'JSS 3'))
        or
        (profile_level = 'Senior Secondary' and profile_grade in ('SS 1', 'SS 2', 'SS 3'))
    ) then
        raise exception 'A valid school level and grade are required';
    end if;

    insert into public.profiles (id, name, school, level, grade)
    values (new.id, profile_name, profile_school, profile_level, profile_grade);

    return new;
end;
$$;

drop trigger if exists create_profile_after_signup on auth.users;
create trigger create_profile_after_signup
    after insert on auth.users
    for each row execute procedure public.create_profile_for_new_user();
