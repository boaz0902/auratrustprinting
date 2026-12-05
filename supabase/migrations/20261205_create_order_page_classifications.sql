begin;

create table public.order_page_classifications (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null
    references public.orders(id)
    on delete cascade,
  storage_path text not null,
  page_number integer not null,
  auto_classification text not null,
  corrected_classification text,
  reviewed_by uuid
    references auth.users(id)
    on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint order_page_classifications_page_number_check
    check (page_number > 0),
  constraint order_page_classifications_auto_classification_check
    check (auto_classification in (
      'FULL-PAGE COLOR',
      'HALF-PAGE COLOR',
      'BLACK & WHITE',
      'NEEDS REVIEW'
    )),
  constraint order_page_classifications_corrected_classification_check
    check (
      corrected_classification is null
      or corrected_classification in (
        'FULL-PAGE COLOR',
        'HALF-PAGE COLOR',
        'BLACK & WHITE',
        'NEEDS REVIEW'
      )
    ),
  constraint order_page_classifications_order_file_page_key
    unique (order_id, storage_path, page_number)
);

alter table public.order_page_classifications enable row level security;

-- Table privileges permit authenticated requests; RLS policies below restrict
-- every row operation to users accepted by the existing admin predicate.
revoke all privileges on table public.order_page_classifications from public, anon;
grant select, insert, update, delete
  on table public.order_page_classifications
  to authenticated;

create policy order_page_classifications_admin_select
  on public.order_page_classifications
  for select
  to authenticated
  using ((select public.is_admin()));

create policy order_page_classifications_admin_insert
  on public.order_page_classifications
  for insert
  to authenticated
  with check ((select public.is_admin()));

create policy order_page_classifications_admin_update
  on public.order_page_classifications
  for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy order_page_classifications_admin_delete
  on public.order_page_classifications
  for delete
  to authenticated
  using ((select public.is_admin()));

commit;
