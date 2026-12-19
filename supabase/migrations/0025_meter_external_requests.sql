begin;

-- Serialize the backfill with any request still using the old accounting.
lock table public.api_usage in share row exclusive mode;

create table folio_private.api_account_usage (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  calls bigint not null check (calls >= 0),
  primary key (owner_id, day)
);

alter table folio_private.api_account_usage enable row level security;
revoke all on folio_private.api_account_usage from public, anon, authenticated;

insert into folio_private.api_account_usage (owner_id, day, calls)
select t.owner_id, u.day, sum(u.calls)
from public.api_usage u join public.api_tokens t on t.id = u.token_id
where u.day = current_date
group by t.owner_id, u.day;

create function folio_private.api_actor(p_required_scope text)
returns table (owner_id uuid, token_id uuid, scope text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text;
  v_row public.api_tokens%rowtype;
begin
  if p_required_scope is null or p_required_scope not in ('read', 'write') then
    raise exception 'scope must be read or write' using errcode = '22023';
  end if;

  begin
    v_token := nullif(pg_catalog.current_setting('request.headers', true), '')::jsonb
      ->> 'x-folio-token';
  exception when invalid_text_representation then
    v_token := null;
  end;
  if v_token is null or pg_catalog.btrim(v_token) = '' then
    raise exception 'invalid token' using errcode = '42501';
  end if;

  select * into v_row
  from public.api_tokens t
  where t.token_hash = pg_catalog.encode(
    extensions.digest(pg_catalog.btrim(v_token), 'sha256'), 'hex'
  );
  if not found or v_row.revoked_at is not null or v_row.expires_at <= pg_catalog.now()
     or (p_required_scope = 'write' and v_row.scope <> 'write') then
    raise exception 'invalid token' using errcode = '42501';
  end if;
  return query select v_row.owner_id, v_row.id, v_row.scope;
end;
$$;

revoke all on function folio_private.api_actor(text) from public, anon, authenticated;

create or replace function public.api_authenticate(p_required_scope text)
returns table (owner_id uuid, token_id uuid, scope text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor record;
  daily_limit constant integer := 5000;
begin
  select * into strict actor from folio_private.api_actor(p_required_scope);

  -- A REST caller must not opt out of metering with a transaction preference.
  if coalesce(pg_catalog.current_setting('request.method', true), '') <> ''
     and (pg_catalog.current_setting('request.headers', true)::jsonb ->> 'prefer')
       ~* '(^|,)[[:space:]]*tx[[:space:]]*=[[:space:]]*rollback[[:space:]]*(,|$)' then
    raise exception 'rollback preference is not allowed for tool requests' using errcode = '22023';
  end if;

  insert into folio_private.api_account_usage as u (owner_id, day, calls)
  values (actor.owner_id, current_date, 1)
  on conflict on constraint api_account_usage_pkey do update set calls = u.calls + 1
  where u.calls < daily_limit;
  if not found then
    raise exception 'daily call limit reached' using errcode = '53400';
  end if;

  insert into public.api_usage as u (token_id, day, calls)
  values (actor.token_id, current_date, 1)
  on conflict on constraint api_usage_pkey do update set calls = u.calls + 1
  where u.calls < daily_limit;
  if not found then
    raise exception 'daily call limit reached' using errcode = '53400';
  end if;

  update public.api_tokens t
  set last_used_at = pg_catalog.clock_timestamp()
  where t.id = actor.token_id and t.revoked_at is null and t.expires_at > pg_catalog.clock_timestamp();
  if not found then
    raise exception 'invalid token' using errcode = '42501';
  end if;

  return query select actor.owner_id, actor.token_id, actor.scope;
end;
$$;

-- PostgREST commits a successful SQL statement even when its HTTP status is
-- overridden. Tool errors roll back the tool subtransaction, preserving the
-- metering that the enclosing request commits.
create function folio_private.external_tool_error(p_code text, p_message text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  http_status text := case p_code
    when '42501' then '403'
    when 'P0002' then '404'
    when '23505' then '409'
    when '40001' then '409'
    when '55000' then '409'
    when '22023' then '400'
    when '23514' then '400'
    when '53400' then '429'
    else '500'
  end;
begin
  perform pg_catalog.set_config('response.status', http_status, true);
  return pg_catalog.jsonb_build_object(
    'code', p_code, 'message', case when http_status = '500' then 'Tool request failed' else p_message end
  );
end;
$$;

revoke all on function folio_private.external_tool_error(text, text) from public, anon, authenticated;

-- Wrap the fixed public RPC set without copying the tool implementations or
-- changing their parameter names, defaults, or successful response shapes.
do $migration$
declare
  target regprocedure;
  tool record;
  original_body text;
  hosted_body text;
  positional_args text;
  identity text;
begin
  foreach target in array array[
    'public.api_search_notes(text,uuid,text,boolean,integer)'::regprocedure,
    'public.api_get_note(uuid)'::regprocedure,
    'public.api_list_notes(uuid,text,boolean,integer,integer)'::regprocedure,
    'public.api_list_notebooks()'::regprocedure,
    'public.api_list_tags()'::regprocedure,
    'public.api_get_vault_overview()'::regprocedure,
    'public.api_create_note(text,text,uuid,text[])'::regprocedure,
    'public.api_update_note(uuid,integer,text,text)'::regprocedure,
    'public.api_move_notes(uuid[],uuid)'::regprocedure,
    'public.api_add_tags(uuid[],text[])'::regprocedure,
    'public.api_remove_tags(uuid[],text[])'::regprocedure,
    'public.api_create_notebook(text,uuid)'::regprocedure,
    'public.api_rename_notebook(uuid,text)'::regprocedure
  ] loop
    select p.proname as name, p.pronargs as argc,
           pg_catalog.pg_get_function_arguments(p.oid) as declaration,
           pg_catalog.pg_get_function_identity_arguments(p.oid) as signature
    into strict tool from pg_catalog.pg_proc p where p.oid = target::oid;

    identity := pg_catalog.format('%I(%s)', tool.name, tool.signature);
    execute pg_catalog.format('alter function public.%s set schema folio_private', identity);
    execute pg_catalog.format(
      'revoke all on function folio_private.%s from public, anon, authenticated', identity
    );

    original_body := pg_catalog.pg_get_functiondef(target::oid);
    hosted_body := pg_catalog.replace(original_body, 'public.api_authenticate(', 'folio_private.api_actor(');
    if hosted_body = original_body then
      raise exception 'Token authentication missing from %', tool.name;
    end if;
    execute hosted_body;

    select coalesce(pg_catalog.string_agg('$' || n, ', ' order by n), '')
    into positional_args from pg_catalog.generate_series(1, tool.argc) n;

    execute pg_catalog.format($wrapper$
      create function public.%1$I(%2$s)
      returns jsonb language plpgsql security definer set search_path = ''
      as $rpc$
      begin
        begin
          perform public.api_authenticate('read');
        exception when sqlstate '53400' then
          if coalesce(pg_catalog.current_setting('request.method', true), '') = '' then
            raise;
          end if;
          return folio_private.external_tool_error(sqlstate, sqlerrm);
        end;

        begin
          return folio_private.%1$I(%3$s);
        exception when others then
          if coalesce(pg_catalog.current_setting('request.method', true), '') = '' then
            raise;
          end if;
          return folio_private.external_tool_error(sqlstate, sqlerrm);
        end;
      end;
      $rpc$;
    $wrapper$, tool.name, tool.declaration, positional_args);

    execute pg_catalog.format('revoke all on function public.%s from public, authenticated', identity);
    execute pg_catalog.format('grant execute on function public.%s to anon', identity);
  end loop;
end;
$migration$;

create or replace function public.create_api_token(
  p_name text,
  p_scope text,
  p_expires_at timestamptz default now() + interval '90 days'
)
returns table (
  id uuid,
  token text,
  prefix text,
  scope text,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := (select auth.uid());
  v_name text := pg_catalog.btrim(coalesce(p_name, ''));
  v_token text;
  v_hash text;
  v_prefix text;
  v_id uuid;
begin
  if v_owner is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  if pg_catalog.char_length(v_name) < 1
     or pg_catalog.char_length(v_name) > 80 then
    raise exception 'name must be between 1 and 80 characters'
      using errcode = '22023';
  end if;

  if p_scope is null or p_scope not in ('read', 'write') then
    raise exception 'scope must be read or write' using errcode = '22023';
  end if;

  if p_expires_at is null
     or p_expires_at <= pg_catalog.now()
     or p_expires_at > pg_catalog.now() + interval '365 days' then
    raise exception 'expiry must be in the next 365 days'
      using errcode = '22023';
  end if;

  -- Serialize issuance so concurrent requests cannot exceed the active-token cap.
  perform 1 from public.profiles p where p.id = v_owner for no key update;
  if (select count(*) from public.api_tokens t
      where t.owner_id = v_owner and t.revoked_at is null and t.expires_at > pg_catalog.now()) >= 20 then
    raise exception 'active token limit reached (20)' using errcode = '53400';
  end if;

  v_token := 'folio_pat_' ||
    pg_catalog.encode(extensions.gen_random_bytes(32), 'hex');
  v_hash := pg_catalog.encode(extensions.digest(v_token, 'sha256'), 'hex');
  v_prefix := pg_catalog.left(v_token, 16);

  insert into public.api_tokens
    (owner_id, name, token_hash, prefix, scope, expires_at)
  values
    (v_owner, v_name, v_hash, v_prefix, p_scope, p_expires_at)
  returning public.api_tokens.id into v_id;

  return query
  select v_id, v_token, v_prefix, p_scope, p_expires_at;
end;
$$;

commit;
