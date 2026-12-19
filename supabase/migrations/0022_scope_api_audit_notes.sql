-- Audit rows are historical, but live note fields require current access.
create or replace function public.list_api_audit(p_limit integer default 50)
returns table (
  id bigint,
  tool text,
  status text,
  note_ids uuid[],
  note_titles text[],
  summary jsonb,
  token_name text,
  token_prefix text,
  created_at timestamptz,
  can_undo boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  if (select auth.uid()) is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  return query
  select
    a.id,
    a.tool,
    a.status,
    a.note_ids,
    coalesce(
      (
        select pg_catalog.array_agg(n.title order by n.title)
        from public.notes n
        where n.id = any (a.note_ids)
          and public.can_read_note(n.id)
      ),
      '{}'
    ) as note_titles,
    a.summary,
    t.name as token_name,
    t.prefix as token_prefix,
    a.created_at,
    (
      a.tool = 'update_note'
      and a.before_snapshot is not null
      and pg_catalog.cardinality(a.note_ids) = 1
      and exists (
        select 1
        from public.notes n
        where n.id = a.note_ids[1]
          and public.can_edit_note(n.id)
          and n.version = (a.summary ->> 'version_to')::integer
      )
    ) as can_undo
  from public.api_audit a
  left join public.api_tokens t on t.id = a.token_id
  where a.owner_id = (select auth.uid())
  order by a.created_at desc, a.id desc
  limit v_limit;
end;
$$;
