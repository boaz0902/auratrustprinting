begin;

update storage.buckets
set file_size_limit = 52428800
where id = 'order-files';

create table public.walkin_uploads (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null,
  uploader_id uuid not null references auth.users(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null,
  file_type text not null,
  file_size bigint not null,
  created_at timestamptz not null default now(),
  constraint walkin_uploads_file_name_check
    check (
      length(file_name) between 1 and 255
      and file_name ~* '\.(pdf|docx|doc|pptx|ppt|xlsx|xls|csv|txt|odt|rtf|png|jpg|jpeg|webp|gif|heic|bmp|svg|tiff|psd|ai|cdr|eps|zip)$'
    ),
  constraint walkin_uploads_file_type_check
    check (length(file_type) between 1 and 127),
  constraint walkin_uploads_file_size_check
    check (file_size between 1 and 52428800),
  constraint walkin_uploads_storage_path_check
    check (storage_path like uploader_id::text || '/' || batch_id::text || '/%')
);

create index walkin_uploads_created_at_idx
  on public.walkin_uploads (created_at desc);

alter table public.walkin_uploads enable row level security;
revoke all privileges on table public.walkin_uploads from public, anon, authenticated;
grant select, insert on table public.walkin_uploads to authenticated;

create policy walkin_uploads_owner_insert
  on public.walkin_uploads
  for insert
  to authenticated
  with check (auth.uid() = uploader_id);

create policy walkin_uploads_admin_select
  on public.walkin_uploads
  for select
  to authenticated
  using ((select public.is_admin()));

create or replace function public.validate_walkin_upload()
returns trigger
language plpgsql
security definer
set search_path = public, storage, pg_temp
as $$
declare
  stored_size bigint;
  batch_file_count integer;
  batch_total_size bigint;
begin
  perform pg_advisory_xact_lock(hashtext(new.uploader_id::text), hashtext(new.batch_id::text));

  select count(*), coalesce(sum(file_size), 0)
  into batch_file_count, batch_total_size
  from public.walkin_uploads
  where uploader_id = new.uploader_id
    and batch_id = new.batch_id;
  if batch_file_count >= 10 or batch_total_size + new.file_size > 209715200 then
    raise exception 'A walk-in upload batch may contain at most 10 files and 200 MB.';
  end if;

  select case
    when coalesce(metadata->>'size', '') ~ '^[0-9]+$' then (metadata->>'size')::bigint
    else null
  end
  into stored_size
  from storage.objects
  where bucket_id = 'order-files'
    and name = new.storage_path;

  if stored_size is null or stored_size <> new.file_size or stored_size > 52428800 then
    raise exception 'The walk-in upload file could not be verified.';
  end if;
  return new;
end;
$$;

revoke all on function public.validate_walkin_upload() from public, anon, authenticated;

create trigger walkin_uploads_validate_file
before insert on public.walkin_uploads
for each row execute function public.validate_walkin_upload();

commit;
