create table if not exists public.app_state (
    key text primary key,
    data jsonb not null,
    updated_at timestamptz not null default now()
);

alter table public.app_state enable row level security;

revoke all on table public.app_state from anon;
grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.app_state
    to authenticated;

drop policy if exists "allow public read app state" on public.app_state;
drop policy if exists "allow public write app state" on public.app_state;
drop policy if exists "allow authenticated read app state" on public.app_state;
drop policy if exists "allow authenticated write app state" on public.app_state;

create policy "allow authenticated read app state"
    on public.app_state
    for select
    to authenticated
    using (auth.uid() is not null);

create policy "allow authenticated write app state"
    on public.app_state
    for all
    to authenticated
    using (auth.uid() is not null)
    with check (auth.uid() is not null);

create or replace function public.save_app_state(p_key text, p_data jsonb)
returns void
language sql
security invoker
as $$
    insert into public.app_state (key, data, updated_at)
    values (p_key, p_data, now())
    on conflict (key)
    do update set
        data = excluded.data,
        updated_at = excluded.updated_at;
$$;

grant execute on function public.save_app_state(text, jsonb)
    to authenticated;
revoke execute on function public.save_app_state(text, jsonb)
    from public, anon;
