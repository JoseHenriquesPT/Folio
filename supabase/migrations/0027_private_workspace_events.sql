begin;

-- A client can receive its own topics and cannot send these database events.
-- The restrictive policies also protect Folio topics if another policy is
-- later added to realtime.messages.
create policy folio_receive_workspace_events on realtime.messages
for select to authenticated
using (
  extension = 'broadcast' and topic = (select realtime.topic()) and topic in (
    'folio:workspace:' || (select auth.uid())::text,
    'folio:notes:' || (select auth.uid())::text
  )
);

create policy folio_workspace_topics_are_private on realtime.messages
as restrictive for select to authenticated, anon
using (
  topic not like 'folio:%'
  or (topic = (select realtime.topic()) and topic in (
    'folio:workspace:' || (select auth.uid())::text,
    'folio:notes:' || (select auth.uid())::text
  ))
);

create policy folio_workspace_events_are_server_only on realtime.messages
as restrictive for insert to authenticated, anon
with check (topic not like 'folio:%');

create function folio_private.send_workspace_event(
  recipient uuid, event text, payload jsonb
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform realtime.send(payload, event, 'folio:workspace:' || recipient::text, true);
  perform realtime.send(payload, event, 'folio:notes:' || recipient::text, true);
end;
$$;

create function folio_private.note_event_recipients(note public.notes)
returns setof uuid
language sql
stable
set search_path = ''
as $$
  select note.owner_id where note.owner_id is not null
  union
  select shared_with from public.note_shares
  where note_id = note.id and note.deleted_at is null
  union
  select shared_with from public.notebook_shares
  where note.deleted_at is null
    and notebook_id in (select * from public.notebook_ancestor_ids(note.notebook_id));
$$;

create function folio_private.broadcast_note_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_note public.notes;
  new_note public.notes;
  target record;
  payload jsonb;
begin
  if tg_op <> 'INSERT' then old_note := old; end if;
  if tg_op <> 'DELETE' then new_note := new; end if;

  for target in
    with recipients_before as (
      select * from folio_private.note_event_recipients(old_note) as actor
    ), recipients_after as (
      select * from folio_private.note_event_recipients(new_note) as actor
    )
    select coalesce(b.actor, a.actor) as actor, a.actor is not null as still_visible
    from recipients_before b full join recipients_after a using (actor)
  loop
    if target.still_visible then
      payload := pg_catalog.jsonb_build_object(
        'eventType', tg_op, 'old', '{}'::jsonb,
        'new', pg_catalog.jsonb_build_object(
          'id', new_note.id, 'version', new_note.version, 'last_edited_by', new_note.last_edited_by
        )
      );
    else
      payload := pg_catalog.jsonb_build_object(
        'eventType', 'DELETE', 'old', pg_catalog.jsonb_build_object('id', old_note.id),
        'new', '{}'::jsonb
      );
    end if;
    perform folio_private.send_workspace_event(target.actor, 'note', payload);
  end loop;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

-- At delete time the share rows still exist, so the owner and prior
-- recipients can be notified without publishing private deletions globally.
create trigger folio_note_deleted
before delete on public.notes
for each row execute function folio_private.broadcast_note_change();
create trigger folio_note_changed
after insert or update on public.notes
for each row execute function folio_private.broadcast_note_change();

create function folio_private.send_share_change(
  owner uuid, recipient uuid, target_id uuid, event text, action text
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  fields jsonb := pg_catalog.jsonb_build_object('note_id', target_id, 'shared_with', recipient);
  payload jsonb := pg_catalog.jsonb_build_object(
    'eventType', action,
    'old', case when action = 'DELETE' then fields else '{}'::jsonb end,
    'new', case when action = 'DELETE' then '{}'::jsonb else fields end
  );
begin
  perform folio_private.send_workspace_event(owner, event, payload);
  if owner <> recipient then
    perform folio_private.send_workspace_event(recipient, event, payload);
  end if;
end;
$$;

create function folio_private.broadcast_share_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  event text;
  old_target uuid;
  new_target uuid;
begin
  if tg_table_name = 'note_shares' then
    event := 'note_share';
    if tg_op <> 'INSERT' then old_target := old.note_id; end if;
    if tg_op <> 'DELETE' then new_target := new.note_id; end if;
  else
    event := 'notebook_share';
    -- A notebook share change prompts an access check and needs no note ID.
  end if;

  if tg_op = 'DELETE' or (
    tg_op = 'UPDATE' and (old.created_by, old.shared_with, old_target)
      is distinct from (new.created_by, new.shared_with, new_target)
  ) then
    perform folio_private.send_share_change(old.created_by, old.shared_with, old_target, event, 'DELETE');
  end if;
  if tg_op <> 'DELETE' then
    perform folio_private.send_share_change(new.created_by, new.shared_with, new_target, event, tg_op);
  end if;
  return null;
end;
$$;

create trigger folio_note_share_changed
after insert or update or delete on public.note_shares
for each row execute function folio_private.broadcast_share_change();
create trigger folio_notebook_share_changed
after insert or update or delete on public.notebook_shares
for each row execute function folio_private.broadcast_share_change();

-- Moving a subtree can revoke or grant access without updating its notes.
create function folio_private.broadcast_notebook_move()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  recipient uuid;
begin
  for recipient in
    select s.shared_with from public.notebook_shares s
    where s.notebook_id in (
      select * from public.notebook_ancestor_ids(old.parent_id)
      union select * from public.notebook_ancestor_ids(new.parent_id)
    )
    group by s.shared_with
  loop
    perform folio_private.send_workspace_event(recipient, 'notebook_share', '{}'::jsonb);
  end loop;
  return null;
end;
$$;

create trigger folio_notebook_moved
after update of parent_id on public.notebooks
for each row when (old.parent_id is distinct from new.parent_id)
execute function folio_private.broadcast_notebook_move();

revoke all on function folio_private.send_workspace_event(uuid, text, jsonb),
  folio_private.note_event_recipients(public.notes), folio_private.broadcast_note_change(),
  folio_private.send_share_change(uuid, uuid, uuid, text, text),
  folio_private.broadcast_share_change(), folio_private.broadcast_notebook_move()
from public, anon, authenticated;

-- The old publication cannot apply RLS to DELETE. Removing the tables also
-- closes that path for clients which still use the old subscription.
do $$
declare
  table_name text;
begin
  foreach table_name in array array['notes', 'note_shares', 'notebook_shares'] loop
    if exists (
      select 1 from pg_catalog.pg_publication_tables p
      where p.pubname = 'supabase_realtime' and p.schemaname = 'public'
        and p.tablename = table_name
    ) then
      execute pg_catalog.format('alter publication supabase_realtime drop table public.%I', table_name);
    end if;
  end loop;
end;
$$;

commit;
