begin;

create or replace function public.validate_quote_order_original_files()
returns trigger
language plpgsql
security definer
set search_path = public, storage, pg_temp
as $$
declare
  item jsonb;
  original_path text;
  primary_path text;
  stored_size bigint;
  referenced_total bigint := 0;
begin
  for item in
    select value
    from jsonb_array_elements(coalesce(new.items, '[]'::jsonb))
  loop
    primary_path := item->>'storagePath';
    original_path := nullif(item->>'originalStoragePath', '');
    if original_path is null then
      continue;
    end if;

    if new.customer_id is null
       or new.id is null
       or original_path = primary_path
       or original_path not like new.customer_id::text || '/' || new.id::text || '/%' then
      raise exception 'One or more original file references are invalid.';
    end if;

    select case
      when coalesce(metadata->>'size', '') ~ '^[0-9]+$' then (metadata->>'size')::bigint
      else null
    end
    into stored_size
    from storage.objects
    where bucket_id = 'order-files'
      and name = original_path;

    if stored_size is null or stored_size < 1 or stored_size > 41943040 then
      raise exception 'One or more original files could not be verified.';
    end if;
    referenced_total := referenced_total + stored_size;
  end loop;

  select referenced_total + coalesce(sum((metadata->>'size')::bigint), 0)
  into referenced_total
  from storage.objects
  where bucket_id = 'order-files'
    and name in (
      select entries.item->>'storagePath'
      from jsonb_array_elements(coalesce(new.items, '[]'::jsonb)) as entries(item)
    );

  if referenced_total > 41943040 then
    raise exception 'The request exceeds the 40 MB total upload limit.';
  end if;
  return new;
end;
$$;

revoke all on function public.validate_quote_order_original_files() from public, anon, authenticated;

drop trigger if exists orders_validate_quote_order_original_files on public.orders;
create trigger orders_validate_quote_order_original_files
before insert on public.orders
for each row execute function public.validate_quote_order_original_files();

create or replace function public.track_order_details(p_order_number text, p_mobile text)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'order_number', o.order_number,
    'status', o.status,
    'final_total', o.final_total,
    'estimated_total', o.estimated_total,
    'customer_notes', o.customer_notes,
    'items', coalesce((
      select jsonb_agg(item - 'storagePath' - 'originalStoragePath')
      from jsonb_array_elements(
        case when jsonb_typeof(o.items) = 'array' then o.items else '[]'::jsonb end
      ) as item
    ), '[]'::jsonb)
  )
  from public.orders as o
  where o.order_number = trim(p_order_number)
    and regexp_replace(o.mobile, '\D', '', 'g') = regexp_replace(trim(p_mobile), '\D', '', 'g')
  limit 1;
$$;

update storage.buckets
set file_size_limit = 41943040
where id = 'order-files';

commit;
