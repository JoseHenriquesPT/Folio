begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id, email, aud, role, raw_app_meta_data)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'owner@realtime.test', 'authenticated', 'authenticated', '{"provider":"email"}'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'recipient@realtime.test', 'authenticated', 'authenticated', '{"provider":"email"}'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'unrelated@realtime.test', 'authenticated', 'authenticated', '{"provider":"email"}');

insert into public.notebooks (id, owner_id, name) values
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Shared');
insert into public.notes (id, owner_id, notebook_id, title, body_html) values
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   'dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'Removed note', '<p>Private content</p>'),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   'dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'Moved note', '<p>Private content</p>');
insert into public.notebook_shares (notebook_id, shared_with, permission, created_by)
values ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        'read', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
insert into public.note_shares (note_id, shared_with, permission, created_by)
values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        'read', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

select is((select count(*) from pg_publication_tables
  where pubname = 'supabase_realtime' and schemaname = 'public'
    and tablename in ('notes','note_shares','notebook_shares')),
  0::bigint, 'private tables are removed from the unfiltered delete stream');

delete from public.notes where id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1';
select results_eq($q$
  select topic from realtime.messages where event = 'note' and private
    and payload ->> 'eventType' = 'DELETE'
    and payload -> 'old' ->> 'id' = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1'
    order by topic
$q$, $q$
  values ('folio:notes:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::text),
         ('folio:notes:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
         ('folio:workspace:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
         ('folio:workspace:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
$q$, 'hard deletion is sent only to its owner and prior inherited recipient');
select is((select count(*) from realtime.messages where event = 'note'
  and payload -> 'old' ->> 'id' = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1'
  and payload -> 'old' = '{"id":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1"}'),
  4::bigint, 'delete events contain the identifier needed for invalidation');

delete from public.note_shares where note_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2';
select is((select count(*) from realtime.messages where event = 'note_share'
  and payload ->> 'eventType' = 'DELETE'
  and payload -> 'old' ->> 'note_id' = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2'
  and topic like 'folio:%:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  2::bigint, 'revoking a direct share notifies the affected recipient');

update public.notes set notebook_id = null where id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2';
select is((select count(*) from realtime.messages where event = 'note'
  and payload ->> 'eventType' = 'DELETE'
  and payload -> 'old' ->> 'id' = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2'
  and topic like 'folio:%:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  2::bigint, 'moving out of a shared subtree invalidates the old recipient');

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","role":"authenticated"}';
set local "realtime.topic" = 'folio:workspace:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
select ok((select count(*) > 0 from realtime.messages where event = 'note'),
  'the affected recipient can receive broadcasts on their own topic');
select throws_ok($q$ insert into realtime.messages (topic, extension, event, private, payload)
  values ('folio:workspace:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','broadcast','note',true,'{}')
$q$, '42501', null, 'the recipient cannot publish trusted database events');

set local "request.jwt.claims" = '{"sub":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","role":"authenticated"}';
select is((select count(*) from realtime.messages where topic =
  'folio:workspace:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 0::bigint,
  'another account cannot receive broadcasts on the recipient topic');
reset role;

select * from finish();
rollback;
