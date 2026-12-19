-- An attachment row reserves space for its uploader before Storage can
-- accept the object. Preserve existing rows and objects during rollout.
begin;

lock table public.attachments in share row exclusive mode;

create schema folio_private;
revoke all on schema folio_private from public, anon, authenticated;
grant usage on schema folio_private to authenticated;

create table folio_private.attachment_quota (
  uploader_id uuid primary key,
  reserved_bytes bigint not null check (reserved_bytes >= 0),
  reserved_files bigint not null check (reserved_files >= 0)
);

alter table folio_private.attachment_quota enable row level security;
revoke all on folio_private.attachment_quota from public, anon, authenticated;

insert into folio_private.attachment_quota
  (uploader_id, reserved_bytes, reserved_files)
select owner_id, sum(size_bytes), count(*)
from public.attachments
group by owner_id;

create function folio_private.attachment_mime(value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.lower(pg_catalog.btrim(pg_catalog.split_part(value, ';', 1)));
$$;

revoke all on function folio_private.attachment_mime(text) from public;

create function folio_private.guard_attachment_reservation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.size_bytes < 1 then
      raise exception 'An attachment must contain at least one byte.' using errcode = '23514';
    end if;
    if new.storage_path !~ ('^' || new.note_id::text || '/[A-Za-z0-9][A-Za-z0-9._-]*$') then
      raise exception 'Invalid attachment path.' using errcode = '23514';
    end if;
    if folio_private.attachment_mime(new.mime_type) in
      ('', 'text/html', 'application/xhtml+xml', 'image/svg+xml') then
      raise exception 'This attachment type is not allowed.' using errcode = '23514';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if (new.id, new.note_id, new.owner_id, new.storage_path, new.size_bytes, new.mime_type)
       is distinct from
       (old.id, old.note_id, old.owner_id, old.storage_path, old.size_bytes, old.mime_type) then
      raise exception 'An attachment reservation cannot be changed.' using errcode = '23514';
    end if;
    return new;
  end if;

  if exists (
    select 1 from storage.objects o
    where o.bucket_id = 'note-attachments' and o.name = old.storage_path
  ) then
    raise exception 'Remove the stored file before deleting the attachment.'
      using errcode = '23503';
  end if;
  return old;
end;
$$;

revoke all on function folio_private.guard_attachment_reservation() from public;

create trigger attachment_reservation_guard
before insert or update or delete on public.attachments
for each row execute function folio_private.guard_attachment_reservation();

create function folio_private.account_attachment_reservation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    update folio_private.attachment_quota
    set reserved_bytes = reserved_bytes - old.size_bytes,
        reserved_files = reserved_files - 1
    where uploader_id = old.owner_id;
    return null;
  end if;

  -- The upsert serializes concurrent reservations for each uploader. Charge
  -- collaborator uploads to the collaborator, including abandoned reservations.
  insert into folio_private.attachment_quota as q
    (uploader_id, reserved_bytes, reserved_files)
  values (new.owner_id, new.size_bytes, 1)
  on conflict (uploader_id) do update
  set reserved_bytes = q.reserved_bytes + excluded.reserved_bytes,
      reserved_files = q.reserved_files + 1
  where q.reserved_bytes + excluded.reserved_bytes <= 268435456
    and q.reserved_files < 2000;

  if not found then
    raise exception 'Your attachment quota is full (256 MiB or 2,000 files).'
      using errcode = '23514';
  end if;
  return null;
end;
$$;

revoke all on function folio_private.account_attachment_reservation() from public;

create trigger attachment_reservation_quota
after insert or delete on public.attachments
for each row execute function folio_private.account_attachment_reservation();

create function folio_private.can_start_attachment_upload(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.attachments a
    where a.storage_path = object_name
      and a.owner_id = (select auth.uid())
      and public.can_edit_note(a.note_id)
  );
$$;

revoke all on function folio_private.can_start_attachment_upload(text) from public;
grant execute on function folio_private.can_start_attachment_upload(text) to authenticated;

alter policy note_attachments_upload on storage.objects
with check (
  bucket_id = 'note-attachments'
  and folio_private.can_start_attachment_upload(name)
);

create function folio_private.validate_stored_attachment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  reservation public.attachments%rowtype;
  actual_size text := new.metadata ->> 'size';
  actual_mime text := folio_private.attachment_mime(new.metadata ->> 'mimetype');
begin
  if new.bucket_id <> 'note-attachments' then
    return null;
  end if;
  if tg_op = 'UPDATE' then
    if (new.bucket_id, new.name, new.owner_id, new.version, new.metadata)
       is not distinct from
       (old.bucket_id, old.name, old.owner_id, old.version, old.metadata) then
      return null;
    end if;
    raise exception 'Stored attachments cannot be overwritten.' using errcode = '42501';
  end if;

  -- Storage tests policy with a rolled-back insert before it writes the
  -- bytes. This deferred check runs on commit with Storage's actual metadata,
  -- even when the final write uses the Storage service role.
  select * into reservation
  from public.attachments a
  where a.storage_path = new.name and a.owner_id::text = new.owner_id
  for share;

  if not found or not exists (
    select 1 from public.notes n
    where n.id = reservation.note_id
      and n.deleted_at is null
      and (
        n.owner_id = reservation.owner_id
        or exists (
          select 1 from public.note_shares s
          where s.note_id = n.id and s.shared_with = reservation.owner_id
            and s.permission = 'edit'
        )
        or exists (
          select 1 from public.notebook_shares s
          where s.shared_with = reservation.owner_id and s.permission = 'edit'
            and s.notebook_id in (select * from public.notebook_ancestor_ids(n.notebook_id))
        )
      )
  ) then
    raise exception 'An active attachment reservation is required.' using errcode = '42501';
  end if;

  if actual_size is distinct from reservation.size_bytes::text then
    raise exception 'Stored size does not match the reserved size.' using errcode = '23514';
  end if;
  if actual_mime is distinct from folio_private.attachment_mime(reservation.mime_type)
     or actual_mime in ('', 'text/html', 'application/xhtml+xml', 'image/svg+xml') then
    raise exception 'Stored attachment type is not allowed or does not match.'
      using errcode = '23514';
  end if;
  return null;
end;
$$;

revoke all on function folio_private.validate_stored_attachment() from public;

create constraint trigger stored_attachment_matches_reservation
after insert or update on storage.objects
deferrable initially deferred
for each row execute function folio_private.validate_stored_attachment();

-- Cancel only an unused reservation owned by the caller, including after
-- edit access is lost. The reservation guard also serializes with completion.
create function public.cancel_attachment_upload(p_attachment_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.attachments a
  where a.id = p_attachment_id and a.owner_id = (select auth.uid())
    and not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'note-attachments' and o.name = a.storage_path
    );
$$;

revoke all on function public.cancel_attachment_upload(uuid) from public, anon;
grant execute on function public.cancel_attachment_upload(uuid) to authenticated;

commit;
