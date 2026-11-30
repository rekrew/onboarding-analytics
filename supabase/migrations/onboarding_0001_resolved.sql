-- Onboarding dashboard: deals someone marked resolved, so they drop off a
-- review list (e.g. the Fix-now inbound list). Run once in the Supabase SQL
-- Editor of the project shared with the marketing dashboard. Relies on
-- public.can_see_tab() from the marketing dashboard's 0002_expenses.sql.
--
-- Readable and editable by admins and anyone with the Onboarding Trials tab.

create table if not exists public.onboarding_resolved (
  list        text not null default 'inbound-field',
  deal_id     text not null check (deal_id ~ '^[0-9]+$'),
  note        text not null default '' check (length(note) <= 500),
  resolved_by uuid references public.profiles (id) on delete set null default auth.uid(),
  resolved_by_email text,
  resolved_at timestamptz not null default now(),
  primary key (list, deal_id)
);

alter table public.onboarding_resolved enable row level security;

grant select, insert, update, delete on public.onboarding_resolved to authenticated;
revoke all on public.onboarding_resolved from anon;

create policy "Onboarding Trials tab reads resolved" on public.onboarding_resolved for select to authenticated
  using (public.can_see_tab('onboarding-trials'));
create policy "Onboarding Trials tab resolves" on public.onboarding_resolved for insert to authenticated
  with check (public.can_see_tab('onboarding-trials'));
create policy "Onboarding Trials tab edits resolved" on public.onboarding_resolved for update to authenticated
  using (public.can_see_tab('onboarding-trials'));
create policy "Onboarding Trials tab unresolves" on public.onboarding_resolved for delete to authenticated
  using (public.can_see_tab('onboarding-trials'));
