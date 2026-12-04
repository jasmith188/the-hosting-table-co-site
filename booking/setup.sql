begin;

create table if not exists public.hosting_booking_state (
  id integer primary key check (id = 1),
  revision bigint not null default 0,
  state jsonb not null default '{"active":false,"records":[]}'::jsonb
);

alter table public.hosting_booking_state enable row level security;
revoke all on public.hosting_booking_state from public, anon, authenticated;
grant select, update on public.hosting_booking_state to service_role;

insert into public.hosting_booking_state (id) values (1) on conflict (id) do nothing;

commit;
