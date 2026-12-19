begin;

-- Storage uses SELECT for both reading and issuing bearer URLs. Limit the
-- attachment bucket to the authenticated operations Folio actually uses.
alter policy note_attachments_read on storage.objects
using (
  bucket_id = 'note-attachments'
  and storage.allow_any_operation(array[
    'object.get_authenticated', 'object.get_authenticated_info',
    'object.head_authenticated_info', 'object.list', 'object.list_v2',
    'object.upload', 'object.delete', 'object.delete_many'
  ])
  and public.can_read_note(public.storage_note_id(name))
);

alter policy note_attachments_upload on storage.objects
with check (
  bucket_id = 'note-attachments'
  and storage.allow_only_operation('object.upload')
  and folio_private.can_start_attachment_upload(name)
);

commit;
