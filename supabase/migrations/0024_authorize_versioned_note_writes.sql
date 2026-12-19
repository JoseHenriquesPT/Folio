begin;

-- Check the actor before taking a lock on another account's note. Only the
-- owner can receive a separate response for a trashed note.
create function folio_private.lock_editable_note(p_note_id uuid)
returns public.notes
language plpgsql
security definer
set search_path = ''
as $$
declare
  stored public.notes;
begin
  if public.owns_note(p_note_id) and exists (
    select 1 from public.notes n where n.id = p_note_id and n.deleted_at is not null
  ) then
    raise exception 'trashed notes cannot be saved' using errcode = '55000';
  end if;

  if not public.can_edit_note(p_note_id) then
    raise exception 'note is unavailable for editing' using errcode = '42501';
  end if;

  select n.* into stored
  from public.notes n
  where n.id = p_note_id and n.deleted_at is null
  for update;

  -- The note or its share may have changed while waiting for the row lock.
  if not found or not public.can_edit_note(p_note_id) then
    raise exception 'note is unavailable for editing' using errcode = '42501';
  end if;
  return stored;
end;
$$;

revoke all on function folio_private.lock_editable_note(uuid) from public, anon, authenticated;

create or replace function public.save_note(
  target_note_id uuid, expected_version integer, new_title text, new_body_html text
)
returns public.notes
language plpgsql
security definer
set search_path = ''
as $$
declare
  stored public.notes;
begin
  if expected_version is null or expected_version < 1 then
    raise exception 'a positive expected version is required' using errcode = '22023';
  end if;

  stored := folio_private.lock_editable_note(target_note_id);
  if stored.version <> expected_version then
    raise exception 'version conflict' using errcode = '40001';
  end if;

  update public.notes
     set title = coalesce(new_title, ''),
         body_html = coalesce(new_body_html, ''),
         version = stored.version + 1,
         last_edited_by = auth.uid()
   where id = target_note_id
   returning * into stored;
  return stored;
end;
$$;

create or replace function public.api_update_note(
  p_note_id uuid,
  p_expected_version integer,
  p_title text default null,
  p_body_html text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_token uuid;
  v_before public.notes%rowtype;
  v_after public.notes%rowtype;
  v_before_snapshot jsonb;
begin
  select a.owner_id, a.token_id into v_actor, v_token
  from public.api_authenticate('write') a;
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.jsonb_build_object(
      'sub', v_actor, 'role', 'authenticated'
    )::text,
    true
  );

  if p_title is null and p_body_html is null then
    raise exception 'title or body_html is required' using errcode = '22023';
  end if;
  if p_title is not null and pg_catalog.char_length(p_title) > 500 then
    raise exception 'title must be 500 characters or fewer'
      using errcode = '22023';
  end if;
  if p_body_html is not null and pg_catalog.char_length(p_body_html) > 1000000 then
    raise exception 'body is too large' using errcode = '22023';
  end if;

  if p_expected_version is null or p_expected_version < 1 then
    raise exception 'a positive expected version is required' using errcode = '22023';
  end if;
  v_before := folio_private.lock_editable_note(p_note_id);

  v_before_snapshot := pg_catalog.jsonb_build_object(
    'title', v_before.title,
    'body_html', v_before.body_html,
    'version', v_before.version
  );

  select * into v_after
  from public.save_note(
    p_note_id,
    p_expected_version,
    coalesce(p_title, v_before.title),
    coalesce(p_body_html, v_before.body_html)
  );

  perform public.api_record_audit(
    v_actor, v_token, 'update_note', array[p_note_id],
    pg_catalog.jsonb_build_object(
      'title', v_after.title,
      'version_from', v_before.version,
      'version_to', v_after.version
    ),
    v_before_snapshot
  );

  return pg_catalog.jsonb_build_object(
    'id', v_after.id,
    'title', v_after.title,
    'version', v_after.version,
    'updated_at', v_after.updated_at
  );
end;
$$;

create or replace function public.undo_api_update(p_audit_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_audit public.api_audit%rowtype;
  v_current public.notes%rowtype;
  v_after public.notes%rowtype;
  v_before_title text;
  v_before_body text;
  v_current_snapshot jsonb;
begin
  if (select auth.uid()) is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select * into v_audit
  from public.api_audit a
  where a.id = p_audit_id
    and a.owner_id = (select auth.uid())
    and a.tool = 'update_note'
    and a.status = 'ok'
    and a.before_snapshot is not null
    and pg_catalog.cardinality(a.note_ids) = 1;

  if not found then
    raise exception 'change not found or not undoable' using errcode = 'P0002';
  end if;

  v_current := folio_private.lock_editable_note(v_audit.note_ids[1]);
  if v_audit.summary ->> 'version_to' is null
     or v_current.version <> (v_audit.summary ->> 'version_to')::integer then
    raise exception 'the note changed since the external update'
      using errcode = '40001';
  end if;

  v_before_title := v_audit.before_snapshot ->> 'title';
  v_before_body := v_audit.before_snapshot ->> 'body_html';
  if v_before_title is null or v_before_body is null then
    raise exception 'the audit snapshot is incomplete' using errcode = 'P0002';
  end if;

  v_current_snapshot := pg_catalog.jsonb_build_object(
    'title', v_current.title,
    'body_html', v_current.body_html,
    'version', v_current.version
  );

  select * into v_after
  from public.save_note(
    v_current.id,
    v_current.version,
    v_before_title,
    v_before_body
  );

  perform public.api_record_audit(
    (select auth.uid()),
    v_audit.token_id,
    'undo_update',
    v_audit.note_ids,
    pg_catalog.jsonb_build_object(
      'undone_audit_id', v_audit.id,
      'title', v_after.title,
      'version_from', v_current.version,
      'version_to', v_after.version
    ),
    v_current_snapshot
  );

  return pg_catalog.jsonb_build_object(
    'id', v_after.id,
    'title', v_after.title,
    'version', v_after.version,
    'undone_audit_id', v_audit.id
  );
end;
$$;

commit;
