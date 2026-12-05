-- READ-ONLY Phase 6 schema and authorization inspection.
-- Run in the Supabase SQL Editor. This script contains SELECT statements only.
-- It does not read customer/order rows or admin account values.
-- There is no dynamic SQL or caller-supplied input in this script. Each query
-- uses a fixed allowlist CTE for its filters; do not concatenate untrusted
-- values into SQL. The Supabase SQL Editor does not bind $1-style parameters
-- for standalone pasted statements.

-- Public table columns for the order, admin, service, and proposed review tables.
with inspection_parameters as (
  select
    'public'::text as public_schema,
    array['orders', 'admins', 'services', 'order_page_classifications']::text[] as public_tables
)
select
  table_name,
  ordinal_position,
  column_name,
  data_type,
  udt_name,
  is_nullable,
  column_default
from information_schema.columns as column_info
cross join inspection_parameters
where column_info.table_schema = inspection_parameters.public_schema
  and column_info.table_name = any(inspection_parameters.public_tables)
order by table_name, ordinal_position;

-- Primary keys and constraints on orders/admins, plus foreign keys referencing orders.
with inspection_parameters as (
  select
    array[
      to_regclass('public.orders')::oid,
      to_regclass('public.admins')::oid,
      to_regclass('public.order_page_classifications')::oid
    ]::oid[] as target_relations,
    to_regclass('public.orders')::oid as orders_relation
)
select
  constraint_ns.nspname as schema_name,
  relation.relname as table_name,
  constraint_row.conname as constraint_name,
  constraint_row.contype as constraint_type,
  pg_get_constraintdef(constraint_row.oid, true) as definition
from pg_constraint as constraint_row
join pg_class as relation
  on relation.oid = constraint_row.conrelid
join pg_namespace as constraint_ns
  on constraint_ns.oid = relation.relnamespace
cross join inspection_parameters
where constraint_row.conrelid = any(inspection_parameters.target_relations)
  or (
    constraint_row.contype = 'f'
    and constraint_row.confrelid = inspection_parameters.orders_relation
  )
order by schema_name, table_name, constraint_name;

-- RLS enablement and force-RLS status on relevant public tables.
with inspection_parameters as (
  select
    'public'::text as public_schema,
    array['orders', 'admins', 'services', 'order_page_classifications']::text[] as public_tables,
    to_regclass('public.orders')::oid as orders_relation
)
select
  table_schema.nspname as schema_name,
  table_row.relname as table_name,
  table_row.relrowsecurity as rls_enabled,
  table_row.relforcerowsecurity as force_rls,
  pg_get_userbyid(table_row.relowner) as table_owner
from pg_class as table_row
join pg_namespace as table_schema
  on table_schema.oid = table_row.relnamespace
cross join inspection_parameters
where table_schema.nspname = inspection_parameters.public_schema
  and table_row.relkind in ('r', 'p')
  and (
    table_row.relname = any(inspection_parameters.public_tables)
    or exists (
      select 1
      from pg_constraint as foreign_key
      where foreign_key.contype = 'f'
        and foreign_key.confrelid = inspection_parameters.orders_relation
        and foreign_key.conrelid = table_row.oid
    )
  )
order by table_row.relname;

-- Policies affecting orders/admins and order-related public tables, plus Storage.
-- Review USING and WITH CHECK expressions to identify the actual admin predicate.
with inspection_parameters as (
  select
    'public'::text as public_schema,
    array['orders', 'admins', 'services', 'order_page_classifications']::text[] as public_tables,
    to_regclass('public.orders')::oid as orders_relation,
    'storage'::text as storage_schema,
    array['objects', 'buckets']::text[] as storage_tables
)
select
  schemaname as schema_name,
  tablename as table_name,
  policyname,
  permissive,
  roles,
  cmd,
  qual as using_expression,
  with_check as with_check_expression
from pg_policies
cross join inspection_parameters
where (
    schemaname = inspection_parameters.public_schema
    and (
      tablename = any(inspection_parameters.public_tables)
      or tablename in (
        select relation.relname
        from pg_constraint as foreign_key
        join pg_class as relation
          on relation.oid = foreign_key.conrelid
        join pg_namespace as relation_schema
          on relation_schema.oid = relation.relnamespace
        where foreign_key.contype = 'f'
          and foreign_key.confrelid = inspection_parameters.orders_relation
          and relation_schema.nspname = inspection_parameters.public_schema
      )
    )
  )
  or (
    schemaname = inspection_parameters.storage_schema
    and tablename = any(inspection_parameters.storage_tables)
  )
order by schema_name, table_name, policyname;

-- Private bucket configuration; does not expose object names or file contents.
with inspection_parameters as (
  select 'order-files'::text as storage_bucket_id
)
select
  id as bucket_id,
  name,
  public as is_public,
  file_size_limit,
  allowed_mime_types
from storage.buckets
cross join inspection_parameters
where id = inspection_parameters.storage_bucket_id;

-- Relevant table grants for Supabase application roles.
with inspection_parameters as (
  select
    'public'::text as public_schema,
    array['orders', 'admins', 'services', 'order_page_classifications']::text[] as public_tables,
    'storage'::text as storage_schema,
    array['objects', 'buckets']::text[] as storage_tables,
    array['anon', 'authenticated', 'service_role']::text[] as application_roles
)
select
  table_schema,
  table_name,
  grantee,
  privilege_type,
  is_grantable
from information_schema.role_table_grants as table_grant
cross join inspection_parameters
where table_grant.grantee = any(inspection_parameters.application_roles)
  and (
    (
      table_grant.table_schema = inspection_parameters.public_schema
      and table_grant.table_name = any(inspection_parameters.public_tables)
    )
    or (
      table_grant.table_schema = inspection_parameters.storage_schema
      and table_grant.table_name = any(inspection_parameters.storage_tables)
    )
  )
order by table_schema, table_name, grantee, privilege_type;

-- Security-definer functions and likely admin/order authorization helpers.
-- Only metadata/boolean indicators are returned, never function source text.
with inspection_parameters as (
  select
    'public'::text as public_schema,
    array['%admin%', '%order%']::text[] as function_name_patterns
)
select
  function_ns.nspname as schema_name,
  function_row.proname as function_name,
  pg_get_function_identity_arguments(function_row.oid) as arguments,
  function_row.prosecdef as security_definer,
  coalesce(array_to_string(function_row.proconfig, ', '), '') as function_settings,
  position('auth.uid' in lower(function_row.prosrc)) > 0 as references_auth_uid,
  position('admins' in lower(function_row.prosrc)) > 0 as references_admins_table
from pg_proc as function_row
join pg_namespace as function_ns
  on function_ns.oid = function_row.pronamespace
cross join inspection_parameters
where function_ns.nspname = inspection_parameters.public_schema
  and (
    function_row.proname ilike any(inspection_parameters.function_name_patterns)
    or position('auth.uid' in lower(function_row.prosrc)) > 0
    or position('admins' in lower(function_row.prosrc)) > 0
  )
order by function_row.proname, arguments;
