begin;

alter table public.orders
  add column if not exists delivery_address text,
  add column if not exists delivery_barangay text,
  add column if not exists delivery_landmark text;

create index if not exists orders_customer_created_idx
  on public.orders (customer_id, created_at desc);

drop function if exists public.create_quote_order(
  uuid, uuid, text, text, text, text, text, date, text, numeric, timestamptz, jsonb
);

create or replace function public.create_quote_order(
  p_id uuid,
  p_customer_id uuid,
  p_customer_name text,
  p_mobile text,
  p_contact_method text,
  p_contact_handle text,
  p_pickup_or_delivery text,
  p_delivery_address text,
  p_delivery_barangay text,
  p_delivery_landmark text,
  p_preferred_pickup_date date,
  p_customer_notes text,
  p_estimated_total numeric,
  p_terms_accepted_at timestamptz,
  p_website text,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, storage, pg_temp
as $$
declare
  current_year integer := extract(year from timezone('UTC', now()))::integer;
  next_value bigint;
  next_reference text;
  result_order public.orders%rowtype;
  existing_order public.orders%rowtype;
  selected_service public.services%rowtype;
  selected_variant jsonb;
  item jsonb;
  selection jsonb;
  item_count integer;
  declared_size bigint;
  actual_file_count integer;
  actual_total_size bigint;
  selection_price numeric;
  expected_line_total numeric;
  calculated_total numeric := 0;
  has_selections boolean := false;
  has_incomplete_selection boolean := false;
begin
  if auth.uid() is null or auth.uid() <> p_customer_id then
    raise exception 'A valid customer session is required.';
  end if;
  if coalesce(p_website, '') <> '' then
    raise exception 'The request could not be accepted.';
  end if;
  if p_id is null or p_customer_name is null or length(trim(p_customer_name)) not between 2 and 120 then
    raise exception 'Enter a valid customer name.';
  end if;
  if p_mobile is null or p_mobile !~ '^09[0-9]{9}$' then
    raise exception 'Enter a valid Philippine mobile number.';
  end if;
  if p_contact_method is not null and p_contact_method not in ('Messenger', 'Viber', 'WhatsApp', 'SMS', 'Email') then
    raise exception 'Choose a valid contact method.';
  end if;
  if p_pickup_or_delivery is null or p_pickup_or_delivery not in ('Pickup', 'Delivery') then
    raise exception 'Choose pickup or delivery.';
  end if;
  if length(coalesce(p_contact_handle, '')) > 160
     or length(coalesce(p_customer_notes, '')) > 1000
     or (p_estimated_total is not null and p_estimated_total < 0) then
    raise exception 'Some quote details exceed the allowed limits.';
  end if;
  if p_pickup_or_delivery = 'Delivery' then
    if p_preferred_pickup_date is not null then
      raise exception 'A pickup date is only valid for pickup orders.';
    end if;
    if length(trim(coalesce(p_delivery_address, ''))) not between 5 and 300
       or length(trim(coalesce(p_delivery_barangay, ''))) not between 2 and 120
       or length(trim(coalesce(p_delivery_landmark, ''))) not between 2 and 200 then
      raise exception 'Enter a complete delivery address, barangay, and landmark.';
    end if;
  elsif coalesce(p_delivery_address, '') <> ''
     or coalesce(p_delivery_barangay, '') <> ''
     or coalesce(p_delivery_landmark, '') <> '' then
    raise exception 'Delivery address details are only valid for delivery orders.';
  elsif p_preferred_pickup_date < timezone('Asia/Manila', now())::date then
    raise exception 'Choose a pickup date that is today or later.';
  end if;
  if p_terms_accepted_at is null or p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Consent and uploaded files are required.';
  end if;

  item_count := jsonb_array_length(p_items);
  if item_count < 1 or item_count > 10 then
    raise exception 'The request must include between 1 and 10 files.';
  end if;
  if (
    select count(distinct entry.item->>'storagePath')
    from jsonb_array_elements(p_items) as entry(item)
  ) <> item_count then
    raise exception 'Each uploaded file must have a unique storage reference.';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_items) as entry(item)
    where coalesce(entry.item->>'storagePath', '') not like p_customer_id::text || '/' || p_id::text || '/%'
       or case
            when coalesce(entry.item->>'size', '') ~ '^[0-9]+$'
                 and length(entry.item->>'size') <= 8
              then (entry.item->>'size')::bigint not between 1 and 52428800
            else true
          end
       or coalesce(entry.item->>'fileName', '') !~* '\.(pdf|docx|doc|pptx|ppt|xlsx|xls|csv|txt|odt|rtf|png|jpg|jpeg|webp|gif|heic|bmp|svg|tiff|psd|ai|cdr|eps|zip)$'
       or length(entry.item->>'fileName') > 255
       or coalesce(jsonb_typeof(entry.item->'selections'), '') <> 'array'
       or jsonb_array_length(coalesce(entry.item->'selections', '[]'::jsonb)) > 50
       or length(coalesce(entry.item->>'notes', '')) > 500
  ) then
    raise exception 'One or more uploaded file details are invalid.';
  end if;
  select coalesce(sum((entry.item->>'size')::bigint), 0)
  into declared_size
  from jsonb_array_elements(p_items) as entry(item);
  if declared_size > 209715200 then
    raise exception 'The request exceeds the 200 MB total upload limit.';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_items) as entry(item)
    where not exists (
      select 1 from storage.objects as stored
      where stored.bucket_id = 'order-files'
        and stored.name = entry.item->>'storagePath'
    )
  ) then
    raise exception 'One or more uploaded files could not be verified.';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_items) as entry(item)
    join storage.objects as stored
      on stored.name = entry.item->>'storagePath'
     and stored.bucket_id = 'order-files'
    where coalesce(stored.metadata->>'size', '') !~ '^[0-9]+$'
       or case
            when coalesce(stored.metadata->>'size', '') ~ '^[0-9]+$'
              then (stored.metadata->>'size')::bigint <> (entry.item->>'size')::bigint
                or (stored.metadata->>'size')::bigint > 52428800
            else false
          end
  ) then
    raise exception 'One or more uploaded file sizes could not be verified.';
  end if;
  select count(distinct stored.name), coalesce(sum((stored.metadata->>'size')::bigint), 0)
  into actual_file_count, actual_total_size
  from jsonb_array_elements(p_items) as entry(item)
  join storage.objects as stored
    on stored.name = entry.item->>'storagePath'
   and stored.bucket_id = 'order-files';
  if actual_file_count <> item_count or actual_total_size > 209715200 then
    raise exception 'The uploaded file count or total size does not match the request limits.';
  end if;

  for item in select value from jsonb_array_elements(p_items)
  loop
    for selection in select value from jsonb_array_elements(item->'selections')
    loop
      has_selections := true;
      if coalesce(selection->>'serviceId', '') = ''
         or length(coalesce(selection->>'optionLabel', '')) not between 1 and 160 then
        raise exception 'One or more service selections are invalid.';
      end if;
      if coalesce(selection->>'quantity', '') !~ '^[0-9]+$'
         or length(selection->>'quantity') > 3 then
        raise exception 'One or more service quantities are invalid.';
      end if;
      if (selection->>'quantity')::bigint not between 1 and 500 then
        raise exception 'One or more service quantities are invalid.';
      end if;
      if selection->>'pages' is not null then
        if selection->>'pages' !~ '^[0-9]+$'
           or length(selection->>'pages') > 5 then
          raise exception 'One or more page counts are invalid.';
        end if;
        if (selection->>'pages')::bigint not between 1 and 10000 then
          raise exception 'One or more page counts are invalid.';
        end if;
      end if;

      select * into selected_service
      from public.services as service
      where service.id::text = selection->>'serviceId'
        and service.visible is true;
      if not found or selected_service.name is distinct from selection->>'serviceName' then
        raise exception 'A selected service is no longer available.';
      end if;

      if jsonb_typeof(selected_service.variants) = 'array'
         and jsonb_array_length(selected_service.variants) > 0 then
        select variant_row.entry || jsonb_build_object('price', variant_row.entry->'price')
        into selected_variant
        from jsonb_array_elements(selected_service.variants) as variant_row(entry)
        where variant_row.entry->>'label' = selection->>'optionLabel'
        limit 1;
        if selected_variant is null then
          raise exception 'A selected service option is no longer available.';
        end if;
      else
        selected_variant := jsonb_build_object(
          'label', coalesce(selected_service.unit, 'Standard'),
          'price', selected_service.price
        );
        if selection->>'optionLabel' is distinct from coalesce(selected_service.unit, 'Standard') then
          raise exception 'A selected service option is invalid.';
        end if;
      end if;
      if selection->'unitPrice' is distinct from selected_variant->'price' then
        raise exception 'A selected service price is out of date.';
      end if;

      selection_price := null;
      if selected_variant->'price' <> 'null'::jsonb then
        selection_price := (selected_variant->>'price')::numeric;
      end if;
      expected_line_total := null;
      if selection_price is not null then
        if selected_service.unit ilike '%page%' then
          if selection->>'pages' is not null then
            expected_line_total := selection_price
              * (selection->>'quantity')::bigint
              * (selection->>'pages')::bigint;
          end if;
        else
          expected_line_total := selection_price * (selection->>'quantity')::bigint;
        end if;
      end if;
      if expected_line_total is null then
        if selection->'estimatedTotal' is distinct from 'null'::jsonb then
          raise exception 'An incomplete service estimate is invalid.';
        end if;
        has_incomplete_selection := true;
      else
        if jsonb_typeof(selection->'estimatedTotal') is distinct from 'number' then
          raise exception 'A service estimate is invalid.';
        end if;
        if round((selection->>'estimatedTotal')::numeric, 2) <> round(expected_line_total, 2) then
          raise exception 'A service estimate does not match the selected options.';
        end if;
        calculated_total := calculated_total + round(expected_line_total, 2);
      end if;
    end loop;
  end loop;
  if has_selections and not has_incomplete_selection then
    if p_estimated_total is null or round(p_estimated_total, 2) <> round(calculated_total, 2) then
      raise exception 'The order estimate does not match the selected services.';
    end if;
  elsif p_estimated_total is not null then
    raise exception 'An incomplete service estimate cannot be submitted as final.';
  end if;

  perform pg_advisory_xact_lock(74021, hashtext(p_customer_id::text));
  select * into existing_order from public.orders where id = p_id;
  if found then
    if existing_order.customer_id <> p_customer_id then
      raise exception 'This request reference is already in use.';
    end if;
    return jsonb_build_object('id', existing_order.id, 'order_number', existing_order.order_number, 'status', existing_order.status);
  end if;

  if (
    select count(*)
    from public.orders
    where customer_id = p_customer_id
      and created_at > now() - interval '15 minutes'
  ) >= 5 then
    raise exception 'Too many requests were submitted recently. Please wait a little while and try again.';
  end if;

  insert into public.order_reference_counters as counter (year, last_value)
  values (current_year, 1)
  on conflict (year) do update
  set last_value = counter.last_value + 1
  returning last_value into next_value;
  next_reference := format('AT-%s-%s', current_year, lpad(next_value::text, 4, '0'));

  insert into public.orders (
    id, order_number, customer_id, customer_name, mobile, contact_method,
    contact_handle, pickup_or_delivery, delivery_address, delivery_barangay,
    delivery_landmark, preferred_pickup_date, customer_notes, items,
    estimated_total, final_total, internal_note, gcash_ref, receipt_path,
    status, terms_accepted_at, consent_accepted_at, created_at, status_changed_at
  ) values (
    p_id, next_reference, p_customer_id, trim(p_customer_name), p_mobile,
    p_contact_method, nullif(trim(p_contact_handle), ''), p_pickup_or_delivery,
    nullif(trim(p_delivery_address), ''), nullif(trim(p_delivery_barangay), ''),
    nullif(trim(p_delivery_landmark), ''), p_preferred_pickup_date,
    nullif(trim(p_customer_notes), ''), p_items, p_estimated_total, null,
    null, null, null, 'New', p_terms_accepted_at, p_terms_accepted_at, now(), now()
  )
  on conflict (id) do nothing
  returning * into result_order;

  if result_order.id is null then
    select * into existing_order from public.orders where id = p_id;
    if existing_order.id is null or existing_order.customer_id <> p_customer_id then
      raise exception 'The quote request could not be saved.';
    end if;
    result_order := existing_order;
  end if;

  return jsonb_build_object(
    'id', result_order.id,
    'order_number', result_order.order_number,
    'status', result_order.status
  );
end;
$$;

revoke all on function public.create_quote_order(
  uuid, uuid, text, text, text, text, text, text, text, text, date, text, numeric, timestamptz, text, jsonb
) from public;
grant execute on function public.create_quote_order(
  uuid, uuid, text, text, text, text, text, text, text, text, date, text, numeric, timestamptz, text, jsonb
) to anon, authenticated;

commit;
