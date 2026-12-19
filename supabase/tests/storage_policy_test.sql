-- Private attachment bucket, path parsing, and storage RLS.
begin;
create extension if not exists pgtap with schema extensions;

select plan(41);

insert into auth.users
  (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
   created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'owner@test.local', 'x', now(), now(), now(),
   '{"provider":"email","providers":["email"]}', '{"full_name":"Owner"}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'editor@test.local', 'x', now(), now(), now(),
   '{"provider":"email","providers":["email"]}', '{"full_name":"Editor"}'),
  ('33333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'reader@test.local', 'x', now(), now(), now(),
   '{"provider":"email","providers":["email"]}', '{"full_name":"Reader"}'),
  ('44444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'stranger@test.local', 'x', now(), now(), now(),
   '{"provider":"email","providers":["email"]}', '{"full_name":"Stranger"}');

insert into public.notes (id, owner_id, title, body_html) values
  ('cccccccc-0000-4000-8000-000000000001', '11111111-1111-1111-1111-111111111111',
   'With attachment', '<p>See file</p>');

insert into public.note_shares (note_id, shared_with, permission, created_by) values
  ('cccccccc-0000-4000-8000-000000000001', '22222222-2222-2222-2222-222222222222', 'edit',
   '11111111-1111-1111-1111-111111111111'),
  ('cccccccc-0000-4000-8000-000000000001', '33333333-3333-3333-3333-333333333333', 'read',
   '11111111-1111-1111-1111-111111111111');

-- The storage extension blocks direct deletes unless this test-only GUC is
-- set; RLS still applies to everything below.
select set_config('storage.allow_delete_query', 'true', true);
select set_config('storage.operation', 'storage.object.upload', true);

select ok(exists(select 1 from storage.buckets where id = 'note-attachments'),
  'the note-attachments bucket exists');
select is((select public from storage.buckets where id = 'note-attachments'),
  false, 'the note-attachments bucket is private');
select is((select file_size_limit from storage.buckets where id = 'note-attachments'),
  20971520::bigint, 'the bucket enforces the 20 MB limit');

select is(public.storage_note_id(
    'cccccccc-0000-4000-8000-000000000001/eeeeeeee-0000-4000-8000-000000000001.png'),
  'cccccccc-0000-4000-8000-000000000001'::uuid,
  'storage_note_id extracts the note id from a path');
select is(public.storage_note_id('not-a-note/file.png'), null,
  'storage_note_id rejects a path without a note uuid');

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-1111-1111-111111111111","email":"owner@test.local"}';
select is(public.can_read_note('cccccccc-0000-4000-8000-000000000001'), true,
  'owner can read their note');
select is(public.owns_note('cccccccc-0000-4000-8000-000000000001'), true,
  'owner owns their note');
reset role;

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"33333333-3333-3333-3333-333333333333","email":"reader@test.local"}';
select is(public.can_read_note('cccccccc-0000-4000-8000-000000000001'), true,
  'reader can read the shared note');
select is(public.can_edit_note('cccccccc-0000-4000-8000-000000000001'), false,
  'reader cannot edit the shared note');
reset role;

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"22222222-2222-2222-2222-222222222222","email":"editor@test.local"}';
select is(public.can_edit_note('cccccccc-0000-4000-8000-000000000001'), true,
  'editor can edit the shared note');
select is(public.owns_note('cccccccc-0000-4000-8000-000000000001'), false,
  'editor does not own the shared note');
reset role;

select ok(exists(select 1 from pg_catalog.pg_policies
                 where schemaname = 'storage' and tablename = 'objects'
                   and policyname = 'note_attachments_read'),
  'storage read policy exists');
select ok(exists(select 1 from pg_catalog.pg_policies
                 where schemaname = 'storage' and tablename = 'objects'
                   and policyname = 'note_attachments_upload'),
  'storage upload policy exists');
select ok(exists(select 1 from pg_catalog.pg_policies
                 where schemaname = 'storage' and tablename = 'objects'
                   and policyname = 'note_attachments_delete'),
  'storage delete policy exists');

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"33333333-3333-3333-3333-333333333333","email":"reader@test.local"}';
select throws_ok(
  $q$ insert into storage.objects (bucket_id, name)
      values ('note-attachments',
              'cccccccc-0000-4000-8000-000000000001/eeeeeeee-0000-4000-8000-000000000010.png') $q$,
  '42501', null, 'reader cannot upload to a shared note');
reset role;

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"22222222-2222-2222-2222-222222222222","email":"editor@test.local"}';
select throws_ok(
  $q$ insert into storage.objects (bucket_id, name) values
    ('note-attachments', 'cccccccc-0000-4000-8000-000000000001/unreserved.png') $q$,
  '42501', null, 'edit access alone cannot authorize an upload');
insert into public.attachments
  (id, note_id, storage_path, file_name, mime_type, size_bytes)
values (
  'eeeeeeee-0000-4000-8000-000000000011', 'cccccccc-0000-4000-8000-000000000001',
  'cccccccc-0000-4000-8000-000000000001/eeeeeeee-0000-4000-8000-000000000011.png',
  'photo.png', 'image/png', 12
);
select set_config('storage.operation', 'storage.object.sign_upload_url', true);
select throws_ok(
  $q$ insert into storage.objects (bucket_id, name) values
    ('note-attachments', 'cccccccc-0000-4000-8000-000000000001/eeeeeeee-0000-4000-8000-000000000011.png') $q$,
  '42501', null, 'a reservation cannot be used to mint a signed upload URL');
select set_config('storage.operation', 'storage.object.upload', true);
set constraints storage.stored_attachment_matches_reservation immediate;
select throws_ok(
  $q$ insert into storage.objects (bucket_id, name, owner_id, metadata)
      select 'note-attachments', storage_path, owner_id::text,
             '{"size":13,"mimetype":"image/png"}'::jsonb
      from public.attachments where id = 'eeeeeeee-0000-4000-8000-000000000011' $q$,
  '23514', 'Stored size does not match the reserved size.', 'actual bytes must fit the reservation');
select throws_ok(
  $q$ insert into storage.objects (bucket_id, name, owner_id, metadata)
      select 'note-attachments', storage_path, owner_id::text,
             '{"size":12,"mimetype":"Text/HTML; charset=utf-8"}'::jsonb
      from public.attachments where id = 'eeeeeeee-0000-4000-8000-000000000011' $q$,
  '23514', 'Stored attachment type is not allowed or does not match.', 'actual media type is checked');
select throws_ok(
  $q$ insert into storage.objects (bucket_id, name, owner_id, metadata)
      select 'note-attachments', storage_path, '11111111-1111-1111-1111-111111111111',
             '{"size":12,"mimetype":"image/png"}'::jsonb
      from public.attachments where id = 'eeeeeeee-0000-4000-8000-000000000011' $q$,
  '42501', 'An active attachment reservation is required.', 'finalization binds the uploader');
select lives_ok(
  $q$ insert into storage.objects (bucket_id, name, owner_id, metadata)
      select 'note-attachments', storage_path, owner_id::text,
             '{"size":12,"mimetype":"image/png"}'::jsonb
      from public.attachments where id = 'eeeeeeee-0000-4000-8000-000000000011' $q$,
  'editor can upload to a shared note with a matching reservation');
select lives_ok(
  $q$ select public.cancel_attachment_upload('eeeeeeee-0000-4000-8000-000000000011') $q$,
  'cancel is safe after Storage already committed');
select is((select count(*) from public.attachments
  where id = 'eeeeeeee-0000-4000-8000-000000000011'), 1::bigint,
  'cancellation cannot remove committed metadata');

select throws_ok(
  $q$ insert into public.attachments (note_id, storage_path, file_name, mime_type, size_bytes)
      values ('cccccccc-0000-4000-8000-000000000001',
              'cccccccc-0000-4000-8000-000000000001/page.html',
              'page.html', 'Text/HTML; charset=utf-8', 12) $q$,
  '23514', 'This attachment type is not allowed.', 'active media cannot be reserved');
select throws_ok(
  $q$ insert into public.attachments (note_id, storage_path, file_name, mime_type, size_bytes)
      values ('cccccccc-0000-4000-8000-000000000001',
              'cccccccc-0000-4000-8000-000000000001/empty.bin',
              'empty.bin', 'application/octet-stream', 0) $q$,
  '23514', 'An attachment must contain at least one byte.', 'empty attachments cannot be reserved');

insert into public.attachments (note_id, storage_path, file_name, mime_type, size_bytes)
select 'cccccccc-0000-4000-8000-000000000001',
       'cccccccc-0000-4000-8000-000000000001/quota-' || slot || '.bin',
       'quota.bin', 'application/octet-stream', 20971520
from generate_series(1, 12) slot;
insert into public.attachments (id, note_id, storage_path, file_name, mime_type, size_bytes)
values ('eeeeeeee-0000-4000-8000-000000000012', 'cccccccc-0000-4000-8000-000000000001',
        'cccccccc-0000-4000-8000-000000000001/quota-last.bin',
        'quota.bin', 'application/octet-stream', 16777204);
select throws_ok(
  $q$ insert into public.attachments (note_id, storage_path, file_name, mime_type, size_bytes)
      values ('cccccccc-0000-4000-8000-000000000001',
              'cccccccc-0000-4000-8000-000000000001/over-quota.bin',
              'over-quota.bin', 'application/octet-stream', 1) $q$,
  '23514', 'Your attachment quota is full (256 MiB or 2,000 files).',
  'reservations cannot exceed the byte quota even before uploading');

reset role;
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-1111-1111-111111111111","email":"owner@test.local"}';
select lives_ok(
  $q$ insert into public.attachments (note_id, storage_path, file_name, mime_type, size_bytes)
      values ('cccccccc-0000-4000-8000-000000000001',
              'cccccccc-0000-4000-8000-000000000001/owner-quota.bin',
              'owner.bin', 'application/octet-stream', 1) $q$,
  'one uploader hitting quota cannot reserve another uploader’s allocation');
select public.cancel_attachment_upload('eeeeeeee-0000-4000-8000-000000000012');
select is((select count(*) from public.attachments
  where id = 'eeeeeeee-0000-4000-8000-000000000012'), 1::bigint,
  'the cancellation RPC cannot cancel another uploader’s reservation');
select throws_ok(
  $q$ delete from public.attachments where id = 'eeeeeeee-0000-4000-8000-000000000011' $q$,
  '23503', 'Remove the stored file before deleting the attachment.',
  'the owner cannot create an orphan by removing metadata first');
select throws_ok(
  $q$ update public.attachments set size_bytes = 1
      where id = 'eeeeeeee-0000-4000-8000-000000000011' $q$,
  '23514', 'An attachment reservation cannot be changed.',
  'the owner cannot edit reserved bytes to free quota');

reset role;
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"33333333-3333-3333-3333-333333333333","email":"reader@test.local"}';
select set_config('storage.operation', 'storage.object.get_authenticated', true);
select is(
  (select count(*) from storage.objects
    where name = 'cccccccc-0000-4000-8000-000000000001/eeeeeeee-0000-4000-8000-000000000011.png'),
  1::bigint, 'reader can read the uploaded object');
select set_config('storage.operation', 'storage.object.sign', true);
select is((select count(*) from storage.objects where bucket_id = 'note-attachments'),
  0::bigint, 'a reader cannot mint a signed attachment URL');
select set_config('storage.operation', 'storage.object.sign_many', true);
select is((select count(*) from storage.objects where bucket_id = 'note-attachments'),
  0::bigint, 'a reader cannot mint signed URLs in bulk');
select set_config('storage.operation', 'storage.object.delete_many', true);
reset role;

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"44444444-4444-4444-4444-444444444444","email":"stranger@test.local"}';
select is(
  (select count(*) from storage.objects
    where name = 'cccccccc-0000-4000-8000-000000000001/eeeeeeee-0000-4000-8000-000000000011.png'),
  0::bigint, 'stranger cannot read the uploaded object');
reset role;

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"22222222-2222-2222-2222-222222222222","email":"editor@test.local"}';
select results_eq(
  $q$ with d as (
        delete from storage.objects
         where name = 'cccccccc-0000-4000-8000-000000000001/eeeeeeee-0000-4000-8000-000000000011.png'
         returning 1)
      select count(*)::bigint from d $q$,
  $q$ select 0::bigint $q$,
  'editor cannot delete the uploaded object');
reset role;

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"33333333-3333-3333-3333-333333333333","email":"reader@test.local"}';
select results_eq(
  $q$ with d as (
        delete from storage.objects
         where name = 'cccccccc-0000-4000-8000-000000000001/eeeeeeee-0000-4000-8000-000000000011.png'
         returning 1)
      select count(*)::bigint from d $q$,
  $q$ select 0::bigint $q$,
  'reader cannot delete the uploaded object');
reset role;

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-1111-1111-111111111111","email":"owner@test.local"}';
select results_eq(
  $q$ with d as (
        delete from storage.objects
         where name = 'cccccccc-0000-4000-8000-000000000001/eeeeeeee-0000-4000-8000-000000000011.png'
         returning 1)
      select count(*)::bigint from d $q$,
  $q$ select 1::bigint $q$,
  'owner can delete the uploaded object');
reset role;

update public.note_shares set permission = 'read'
where note_id = 'cccccccc-0000-4000-8000-000000000001'
  and shared_with = '22222222-2222-2222-2222-222222222222';
select throws_ok(
  $q$ insert into storage.objects (bucket_id, name, owner_id, metadata)
      values ('note-attachments', 'cccccccc-0000-4000-8000-000000000001/quota-last.bin',
              '22222222-2222-2222-2222-222222222222',
              '{"size":16777204,"mimetype":"application/octet-stream"}') $q$,
  '42501', 'An active attachment reservation is required.',
  'finalization rechecks a downgraded share even under a privileged Storage write');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"22222222-2222-2222-2222-222222222222","email":"editor@test.local"}';
select lives_ok(
  $q$ select public.cancel_attachment_upload('eeeeeeee-0000-4000-8000-000000000012') $q$,
  'the uploader can cancel after losing edit access');
reset role;
select is((select reserved_bytes from folio_private.attachment_quota
  where uploader_id = '22222222-2222-2222-2222-222222222222'), 251658252::bigint,
  'cancellation releases the reserved bytes');

-- Fill a separate uploader's count quota with small reservations.
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-1111-1111-111111111111","email":"owner@test.local"}';
insert into public.attachments (note_id, storage_path, file_name, mime_type, size_bytes)
select 'cccccccc-0000-4000-8000-000000000001',
       'cccccccc-0000-4000-8000-000000000001/count-' || slot || '.bin',
       'small.bin', 'application/octet-stream', 1
from generate_series(1, 1999) slot;
select throws_ok(
  $q$ insert into public.attachments (note_id, storage_path, file_name, mime_type, size_bytes)
      values ('cccccccc-0000-4000-8000-000000000001',
              'cccccccc-0000-4000-8000-000000000001/over-count.bin',
              'over-count.bin', 'application/octet-stream', 1) $q$,
  '23514', 'Your attachment quota is full (256 MiB or 2,000 files).',
  'a large number of tiny files cannot exceed the object-count limit');
reset role;

select * from finish();
rollback;
