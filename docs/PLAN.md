# Folio — Execution plan

Status: Phases 0-6 complete. Phase 7 (polish and launch) is deployed; the phone/PWA evidence, two-account production smoke test, exports and load test remain open. Phase 8 (external access via MCP) is complete: 8.0 (ADR and docs), 8.1 (token foundation), 8.2 (read interface), 8.3 (write interface) and 8.4 (audit viewer/undo, docs, caps) are done; the optional 8.5 remains. Product requirements live in `docs/SPEC.md`; working rules live in `AGENTS.md`.

---

## 1. How this plan is used

- Phases run in order. Do not start a later phase until the previous definition of done is met.
- Every behaviour starts with a failing test: Vitest for TypeScript logic, pgTAP for database access.
- A phase is complete only when its tests pass, `npm run typecheck` and `npm run build` pass, and this file's status is updated.
- The spec is the source of truth for scope. If implementation reveals a gap, update the spec and this plan before coding past it.
- Keep the repository deployable from Phase 1 onward; never leave `main` in a state that cannot build.

---

## 2. Status

| Phase | Status | Gate |
| --- | --- | --- |
| 0 — Definition and docs | Done | This document, spec, agent guide |
| 1 — Scaffold and auth | Implemented — magic link verified; Google pending credentials | App runs, auth works, PWA shell builds |
| 2 — Database and access control | Done — 140 pgTAP assertions green; typed data layer tested | `npx supabase test db` green for the access matrix |
| 3 — Notes experience | Done — workspace, editor, search, browser checks, 5,000-note performance measured | Personal workflow usable end-to-end |
| 4 — Sharing and realtime | Done — share dialog, badges, realtime refresh, conflict banners; two-account run passed | Two accounts share/read/edit correctly |
| 5 — Attachments | Done — inline images, file cards, owner/editor/reader roles, two-account run passed | Images inline, files download, roles enforced |
| 6 — Import and export | Done — real 145-note JEX imported with timestamps and attachments; vault zip and JSON backup verified outside Folio | Real Joplin vault imported; full export verified |
| 7 — Polish and launch | In progress — deployed; polish backlog, security hardening, the 2026-11-04 save-failure fix, and image annotation (2026-11-12) done; mobile/PWA evidence owed | SPEC v1 definition of done |
| 8 — External access (MCP) | Done locally — tokens, read/write interface, audit/undo; deploy next; 8.5 optional | Scoped token API + local MCP server; account isolation and write safety proven |

---

## 3. Phase 0 — Definition and docs (done)

Deliverables:

- `README.md`, `AGENTS.md`, `docs/SPEC.md`, `docs/PLAN.md`.
- Decisions captured: separate app, per-note read/edit sharing, WYSIWYG, PWA, Joplin Markdown import, Supabase + Vercel.
- Open items listed in `AGENTS.md` and `SPEC.md`.

Exit criteria: the definition is written and the separate project folder exists. **Met.** Owner review of this definition is the gate for starting Phase 1.

---

## 4. Phase 1 — Scaffold and auth

### Tasks

1. Create the Vite + React 18 + TypeScript app in this repository, strict TS.
2. Add scripts: `dev`, `build` (`tsc -b && vite build`), `test` (Vitest), `typecheck`, `preview`, `deploy` (`vercel --prod`).
3. Add ESLint only if it does not slow the phase; formatting is not a gate.
4. Create the folder structure:
   ```text
   src/
     auth/
     components/
     pages/
     db/
     lib/
     styles/
   supabase/
     migrations/
     tests/
   scripts/
   ```
5. Add `.env.example` with `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`; fail clearly when missing. Never commit real values.
6. Build the app shell: CSS tokens, light/dark/system theme, responsive layout skeleton, error boundary, toast host.
7. Supabase client and auth gate: Google OAuth + magic link, session persistence, sign-out, profile bootstrap. Use the local Supabase Inbucket for magic-link testing.
8. Router skeleton for `/`, `/note/:id`, `/shared`, `/archived`, `/trash`, `/settings`. Empty states only.
9. PWA: manifest, placeholder icons, service worker via `vite-plugin-pwa`, offline shell, install metadata. Cache the app shell only; never cache authenticated API responses with the service worker.
10. Create the initial Supabase config (`config.toml`) for local development.

### Tests first

- Unit: environment validation, route/auth state helpers, theme resolution.
- Smoke: app renders signed-out state; sign-in gate does not leak the app shell.
- Build: `npm run typecheck`, `npm run build`, `npm run test`.

### Definition of done

- `npm run dev` renders the signed-out screen against local Supabase.
- Google and magic-link sign-in both work locally; session survives reload; sign-out works.
- Unknown routes render a friendly not-found state.
- PWA manifest is valid and installable in a desktop browser (mobile install verified again in Phase 7).
- No service-role key exists in the frontend bundle.

### Outcome (2026-10-26)

Delivered:

- Vite 7 + React 18 + TypeScript app, Vitest + Testing Library, local Supabase config, and the `.npmrc` workaround for npm 10.9 peer resolution.
- Supabase PKCE auth gate, Google button, magic-link form, friendly config/error screens, responsive app shell, routes, theme selector, and PWA manifest/icons/service worker.
- Tests for environment validation, theme resolution, user display helpers, auth gate transitions, provider discovery, magic-link/Google calls, and the error boundary (37 tests).

Verified:

- `npm run test`, `npm run typecheck`, and `npm run build` pass.
- A real magic-link email was read from Mailpit, opened in headless Chrome, and signed the app in; the session survived a browser restart.
- Light/dark/system themes and the 390px layout render without horizontal overflow.
- The production bundle contains the publishable key but not the secret or service-role key.

Deviations and blockers:

- Google OAuth cannot be verified until a Google client ID/secret is configured. The button is wired and only appears when the Supabase project reports Google as enabled, so there is no dead provider button; the rest of the Phase 1 gate is met.
- The toast host moves to Phase 3; profile bootstrap moves to Phase 2 because the profiles table does not exist yet.
- PWA manifest, icons, and service worker are generated; a real device install check is deferred to Phase 7.
- `npm install` on npm 10.9.2 hits an `edgesOut` peer bug with Vitest 4 optional browser providers; `.npmrc` sets `legacy-peer-deps` as the project workaround.
- `npx supabase start` reports no seed file. Add `supabase/seed.sql` in Phase 2.

Next: configure Google or accept magic-link-only, then start Phase 2.

---

## 5. Phase 2 — Database and access control

### Migrations (numeric, forward-only)

1. `0001_profiles.sql` — profiles table, auth.users trigger, public identity view, RLS.
2. `0002_notebooks_tags.sql` — notebooks, tags, note_tags, indexes, RLS.
3. `0003_notes.sql` — notes, derived text/search trigger, indexes, owner-only RLS.
4. `0004_shares.sql` — note_shares, `can_read_note`, `can_edit_note`, `find_profile_by_email`, `save_note`, share triggers, RLS.
5. `0005_attachments.sql` — attachments table, storage bucket, storage policies, RLS.
6. `0006_realtime.sql` — publication setup for notes and note_shares.

### Tests first (pgTAP, `supabase/tests/`)

- `access_matrix_test.sql`: owner/editor/reader/stranger across notes, notebooks, tags, shares, attachments. Include direct update attempts on owner-only columns and direct inserts into note_shares.
- `save_note_test.sql`: version conflict, editor can save content, reader cannot, trashed note cannot be saved, `last_edited_by`/version/updated_at update correctly.
- `share_lookup_test.sql`: self-share rejected, duplicate share updates, revoke removes access, email lookup exact-match only.
- `search_test.sql`: title/body hits, trashed exclusion, trigram fallback behavior.
- Storage policy tests: path parsing, reader cannot upload, editor can upload, owner-only delete. Add a local integration test with the Supabase client if pgTAP cannot exercise storage fully.

### Data layer

- `src/db/supabase.ts` with typed client.
- Generated or handwritten types for tables, views, RPCs.
- One module per domain: `notes.ts`, `notebooks.ts`, `tags.ts`, `shares.ts`, `attachments.ts`, `profiles.ts`.
- Unit tests with a fake client, following the ExpenseTracker pattern; the fake must fail loudly on unexpected calls.

### Definition of done

- `npx supabase start`, `npx supabase db reset`, and `npx supabase test db` all pass locally.
- The full access matrix is proven for all four roles.
- The typed data layer has unit tests and no `any` leakage at its boundaries.
- No migration references production URLs, real accounts, or destructive operations.

### Outcome (2026-10-27)

Delivered:

- Six forward-only migrations: `profiles`; nested notebooks and tags; notes with derived plain text, FTS and trigram indexes; note shares, `can_read_note`/`can_edit_note` and the version-checked `save_note` RPC; attachment metadata and the private `note-attachments` bucket; realtime publication entries.
- RLS on every user-data table. Profiles are own-row only, with a `public_profiles` view exposing ids and display names for share UI, plus an exact-email lookup RPC. Editor/reader access flows only through shares; notes, notebooks, tags, note-tag links, shares, and attachment records stay owner-controlled.
- `save_note` returns explicit SQLSTATEs the client can distinguish: `40001` conflict, `42501` forbidden, `55000` trashed, `P0002` missing.
- 140 pgTAP assertions covering owner/editor/reader/stranger access, profile updates and email privacy, direct owner-only column attempts, share upsert/revoke/self-share, search, and storage RLS.
- Typed client in `src/db/supabase.ts`, handwritten `src/db/database.types.ts`, six domain modules (`profiles`, `notebooks`, `tags`, `notes`, `shares`, `attachments`) and 106 Vitest tests driven by a fake client that throws on unqueued calls.

Verified:

- `npx supabase start`, `npx supabase db reset`, and `npx supabase test db` all pass locally (140 assertions).
- `npm test` (106), `npm run typecheck`, and `npm run build` pass.
- No `any` exists in application or test code.

Deviations and notes:

- `note_tags` is created in `0003_notes.sql` because it references `notes`; the plan had placed it in `0002`.
- `owner_id` and `created_by` default to `auth.uid()` in the database so the client never supplies identity fields itself.
- Search uses Postgres FTS for terms of three or more characters and a sanitized `ilike` fallback for shorter terms; the trigram indexes support the fallback.
- Tag and "shared with me" list filters were initially resolved client-side; Phase 3 replaced them with the server-side `note_summaries` view.
- Storage policies are proven with pgTAP (bucket privacy, path parsing, role policies, RLS). The full upload/download flow through the Storage API is Phase 5.

Next: Phase 3 (completed below).

---

## 6. Phase 3 — Notes experience

### Tasks

1. TipTap editor with free extensions: headings, lists (including task lists), blockquote, code block, link, image, table, horizontal rule, placeholder.
2. Sanitize HTML with DOMPurify before save and before read-only rendering.
3. Markdown input rules and a compact formatting toolbar (desktop and mobile).
4. Autosave hook: 800 ms debounce, saving/saved/error states, retry, local draft recovery, `save_note` version conflicts.
5. Notes list: card grid and compact list, pagination/infinite scroll, sorting, pinned first, badges.
6. Notebook tree with nesting; create/rename/move/delete; delete moves notes to Unfiled.
7. Tags: create/rename/delete, attach/detach, counts.
8. Views: All, Pinned, notebook, tag, Archived, Trash; restore and permanent delete.
9. Search: server-side FTS query builder, trigram fallback for short/partial queries, filters, command palette, keyboard navigation.
10. Empty states, loading skeletons, error toasts, confirmations for destructive actions.
11. Keyboard shortcuts: Cmd/Ctrl+K, Cmd/Ctrl+N, Cmd/Ctrl+S, Esc.

### Tests first

- Autosave state machine: debounce, queued save, failure retry, conflict, draft recovery.
- Search query builder: terms, quotes, filters, short-query fallback.
- Notebook deletion moves notes to Unfiled (data-layer test).
- Pagination/cursor behavior and sort stability.
- Editor HTML round-trip fixtures: headings, lists, tables, code, links, images.
- Plain-text extraction and snippet generation.

### Definition of done

- Owner can run the full personal workflow locally without sharing or attachments.
- 5,000 seeded notes render paginated lists and search within the target latency.
- No note content is lost across reload, conflict, or failed save in tests.
- Trash, archive, and notebook deletion behave as specified.

### Outcome (2026-10-27)

Delivered:

- Three-pane workspace: sidebar, note list, and editor; a mobile drawer replaces the sidebar below 860px. List cards and compact rows show title, snippet, tags, badges, and relative time.
- TipTap editor with headings, bold/italic/strike/code, links with Markdown input rules, bullet/numbered/task lists, blockquote, code block, horizontal rule, tables, images, and a placeholder. DOMPurify sanitizes before save and read-only rendering.
- 800 ms autosave with saving/saved/error states, retry, local draft recovery keyed by user and note, version conflicts, "reload theirs"/"keep mine", and an offline banner that retries on reconnect.
- Notebook tree with nesting and management dialog; tag management and attach/detach with counts; notebook deletion moves notes to Unfiled (proven in pgTAP).
- Views for All, Pinned, Unfiled, notebook, tag, Shared with me, Archived, and Trash, with pin/archive/trash/restore/permanent delete and confirmations.
- Server-side list filtering via new `note_summaries` and `tag_summaries` views: tags, attachment/share counts, and tag filters arrive in one paginated query. A forward-only `0008_notes_read_policy.sql` adds the direct owner branch to the notes select policy so owner inserts and saves can use `RETURNING`. Search uses FTS plus the short-term fallback; the command palette supports keyboard navigation.
- Settings display-name editing; toasts; loading skeletons; empty states; keyboard shortcuts for search, new note, save, and Escape.
- Local seed utility `scripts/seed-notes.mjs` (5,000 notes, notebooks, and tags) with a localhost-only guard. The seeded vault is available locally as `seed@folio.local`.

Verified:

- `npm test` — 178 Vitest tests; `npm run typecheck` and `npm run build` pass.
- `npx supabase test db` — 158 pgTAP assertions, including profile updates, insert-with-RETURNING under RLS, note summaries, and notebook deletion moving notes to Unfiled.
- Browser acceptance run: magic link sign-in, note creation, reload persistence, list rendering, command palette, simulated version conflict and "keep mine", draft recovery, notebook/tag create and assign/attach, trash/restore, and mobile 390px list/editor/drawer with no horizontal overflow and no unexpected console errors.
- 5,000-note local performance: first page 11 ms, infinite scroll 50 ms, search 227 ms end-to-end (200 ms debounce; DB FTS query ~4 ms), first note open 305 ms including the lazy editor chunk, warm note open 57 ms. Database-only checks: first list page 6 ms, page 100 136 ms, tag filter 76 ms, FTS 4 ms.
- Production build is split: main bundle ~87 KB gzip; the editor loads on demand (ProseMirror ~79 KB, TipTap ~115 KB, editor shell ~18 KB gzip).

Deviations and notes:

- The share dialog and realtime refresh are Phase 4. The editor already respects existing `read`/`edit` share rows and shows a read-only banner when appropriate.
- Attachment upload/download UI is Phase 5. The editor can hold image nodes for later import, but there is no upload flow yet.
- Last-edited-by display names and "shared by" labels are deferred to Phase 4's sharing UI.
- `note_summaries` computes tags, attachment counts, and share counts per returned row. Page 100 is 136 ms at 5,000 notes; revisit if the vault grows well past that.
- The `?` shortcuts-help overlay is deferred to Phase 7 polish.
- The seed script is local-only and refuses non-local URLs; it is not part of the app bundle.
- `NoteEditor.tsx` is about 800 lines. If Phase 4's share controls push it past roughly 1,000, split the header, banners, and tag picker into their own components first.

Next: Phase 4.

---

## 7. Phase 4 — Sharing and realtime

### Tasks

1. Share dialog: exact email lookup, read/edit selection, recipient list, permission change, revoke.
2. Badges on cards and in the editor; "Shared with me" view; "shared by" label.
3. Read-only mode: editing controls hidden/disabled; server still enforces.
4. Realtime: subscribe to note changes and share changes; refresh clean open notes; banner for dirty notes.
5. Conflict banner wired to `save_note` conflicts with "reload theirs" and "keep mine".
6. Share-aware cache invalidation for lists and the open note.

### Tests first

- Share state reducer: add/update/revoke, permission badges, read-only detection.
- Conflict banner decisions: clean vs dirty vs saving.
- Realtime event handling: ignored self-events, remote update while clean, remote update while dirty.
- pgTAP remains the security gate; UI tests must not claim to prove permissions.
- Manual two-browser, two-account acceptance run.

### Definition of done

- Owner shares a note; partner sees it live and can read it.
- Editor permission allows title/body saves; reader permission cannot save through UI or API.
- Revoking removes access immediately in the recipient's UI and on the server.
- Dirty open notes never silently accept remote content.

### Outcome (2026-10-28)

- `ShareDialog.tsx`: exact-email lookup through `find_profile_by_email`, read/edit selection, recipient list with permission changes and revoke. Owners only; the list reloads when a share event arrives.
- `0009_share_summaries.sql` adds `owner_display_name` and `my_share_permission` to `note_summaries`, so cards and the editor can label shared notes without extra round trips.
- Badges: owners see "Shared" or "Shared · n"; recipients see "Shared by {owner}" plus "Read only" or "Can edit", on cards and in the editor.
- Realtime: `useNoteRealtime` holds one channel per open note (`notes` + `note_shares`); `useWorkspaceRealtime` refreshes lists. Clean open notes reload in place; dirty or saving notes get a banner instead. `decideNoteChange`, `decideShareChange`, and `shouldRefreshList` in `src/lib/realtime.ts` are pure and unit-tested.
- Revocation detail: Realtime only sends the primary key on `DELETE`, so the recipient re-reads their own share row (`check-access`) rather than trusting the payload. A missing row flips the editor to "Access removed" and refreshes the list. Found during the two-account run; covered by a unit test.
- The conflict banner covers both `save_note` conflicts and remote changes while dirty, with "Reload theirs" and "Keep mine". Keeping mine re-bases on the server version and saves the local draft.
- `NoteEditor.tsx` reached 1,044 lines on the first pass, so the meta row moved to `NoteMetaRow.tsx` and share state to `useNoteSharing`; the editor is ~940 lines.
- Tests: 224 Vitest tests across 29 files; 164 pgTAP assertions across 6 files; typecheck and production build green.
- Two-account acceptance (owner on `127.0.0.1:5173`, partner on `localhost:5173`): share read-only and it appears live; upgrade to edit unlocks the partner editor live; partner saves and the owner's clean note refreshes; owner edits while the partner is dirty and both resolution buttons work; revoke shows "Access removed" and empties the shared list; both consoles clean.
- Limit: realtime only reaches tabs that are connected; a reconnected tab catches up on its next fetch.

---

## 8. Phase 5 — Attachments

### Tasks

1. Upload paths: file picker, drag-and-drop, paste image.
2. Private bucket integration; path builder `{note_id}/{attachment_id}.{ext}`; signed URL cache with refresh on open.
3. Inline image node keyed by attachment id; file cards with name, size, download.
4. Validation: default 20 MB per file, safe MIME handling, clear errors.
5. Editor upload permission; reader blocked; owner-only attachment deletion.
6. Cleanup on permanent note deletion; retry path and orphan reporting.
7. Settings storage usage indicator.

### Tests first

- Path builder and extension normalization.
- Size/MIME validation and error messages.
- Signed URL refresh logic and expiry handling.
- Attachment HTML node serialization and export rewriting.
- Storage policy tests for read/edit/owner/stranger.
- Manual cross-role upload/download acceptance run.

### Definition of done

- Images render inline on desktop and mobile; non-images download.
- Reader cannot upload; editor can; only owner can delete attachment records.
- Permanent deletion removes storage objects, or reports a retryable error.
- No public object URL exists anywhere in the app.

### Outcome (2026-10-28)

- `src/lib/attachments.ts` holds the rules: refs (`attachment:<uuid>`), MIME/size validation, byte formatting, signed-URL refresh timing, and HTML rewriting between refs and signed URLs. Raster images (`png`, `jpeg`, `gif`, `webp`, `avif`) render inline; SVG, HTML, and XHTML are rejected because they execute script when opened from a signed URL.
- Inline images live in `body_html` as `<img src="attachment:<uuid>">`. The editor renders them through one-hour signed URLs and `restoreHtml` rewrites them back to refs before every save, so the database never stores an expiring URL.
- Data layer: `uploadAttachment` writes the metadata row first (so the storage policy can check a real attachment) and rolls the row back if the upload fails; `createSignedUrls` signs a note's images in one request; `createDownloadUrl` asks Storage for a `Content-Disposition` attachment using the original file name.
- `useNoteAttachments` owns the list, the signing round, the refresh timer (five minutes before expiry), upload validation, and owner-only delete. `useAttachmentActions` owns the editor wiring: paste/drop, inline image insertion, download, and removal. Extracting it kept `NoteEditor.tsx` at 973 lines.
- `AttachmentArea.tsx` lists every attached file as a card under the editor canvas, with a thumbnail for images, name, size, download, and an owner-only remove. This is a deliberate deviation from "inline file node": a custom TipTap node cannot host downloads cleanly, and cards keep the canvas simple. Images still insert inline at the cursor.
- Uploads need a saved note; until the first autosave creates the note the area says "Save the note once to add files."
- Cleanup removes storage objects before the attachment row or note. A failed object delete keeps the record, shows a retryable error, and does not delete the note.
- `0010_attachment_usage.sql` adds a security-definer `attachment_usage()` RPC returning project-wide totals (no file names or note detail). Settings shows "X of Y used across N files" with a meter; the budget comes from `VITE_STORAGE_LIMIT_BYTES` (default 1 GiB) and is informational only.
- Bug found by the review pass and fixed: removing an inline image left `<img src="attachment:<uuid>">` behind, because the editor holds signed URLs and the URL map was cleared before the HTML was restored. Removal now restores refs first, then strips the node; covered by a unit test and rechecked in the browser.
- `sanitizeHtml` allows `attachment:` URIs (still strips `javascript:`) so saved notes survive a round trip.
- Tests: 281 Vitest tests across 34 files; 170 pgTAP assertions across 7 files; typecheck and production build green.
- Two-account acceptance (owner on `127.0.0.1:5173`, partner on `localhost:5173`): owner uploads an image and a text file (inline image plus cards); the stored body holds refs; a download returns 200 with `download=` disposition; read-only partner sees no upload/remove and a non-editable canvas; upgrading to edit reveals "Add files" and the partner uploads; the owner removes a file and the row and object both disappear; permanent note delete removes the note, its rows, and its objects; Settings reports the totals; consoles clean.
- Limit: signed URLs last an hour. The open note re-signs its images five minutes before expiry; a tab that stays open much longer keeps refreshing, one round per open note.

---

## 9. Phase 6 — Import and export

### Tasks

1. Single-note export: Markdown with front matter, HTML, optional zip with attachments.
2. Full-vault export: notebook folder tree, Markdown files, `attachments/<note-id>/`, `manifest.json`, `README.txt`.
3. JSON backup: full HTML bodies, notebooks, tags, metadata, attachment manifest.
4. Progress/cancel UI; batched attachment downloads; memory guardrails.
5. Joplin Markdown importer: folder → notebook tree, `.md` → note, `_resources` → attachments, link rewriting (`:/id` and relative), tags/timestamps when present.
6. Import preview and report; import root notebook; duplicate warning.
7. Sanitization of all imported HTML.

### Tests first

- Export fixtures: known vault → expected Markdown tree and manifest.
- Front matter and filename slug rules, including duplicates.
- Import fixtures: small Joplin Markdown export with images and links; assert notebooks, tags, attachments, and rewritten links.
- Sanitization test: scripts/event handlers stripped.
- Scope test: trashed notes excluded; owned archived included; shared-with-me excluded from full export.
- Large-export batching test with a synthetic attachment list.

### Definition of done

- A real Joplin Markdown export imports with notes, notebooks, attachments, and tags (or the documented fallback is implemented and recorded).
- The full export opens without Folio and contains every owned active/archived note and attachment.
- Export scope is exactly as specified; no silent omissions.
- Import report matches the report shown to the user.

### Progress (2026-10-28)

Stage 1 (pure modules) is done:

- The importer reads JEX rather than the Markdown export. JEX is a tar of Joplin's raw export (`<id>.md` items plus `resources/<id>.<ext>`), so titles, notebook parents, timestamps, and resource bytes survive exactly, with no SQLite/WASM step. `src/lib/tar.ts`, `joplin.ts`, `markdown.ts`, `frontmatter.ts`, `exportPaths.ts`, and `exportPlan.ts` cover the parse, HTML↔Markdown conversion, slugs, notebook folders, and the vault/single-note trees.
- Vault plan: owned active and archived notes, notebook folders mirror the tree, unfiled notes at the root, duplicate titles get `-2` suffixes, `manifest.json` + `README.txt`, empty notebooks listed in the manifest only. Trashed and shared-with-me notes are excluded and counted. Attachments land in `attachments/<note-id>/` and are linked relatively.

Stage 2 (data layer and hooks) is done:

- `src/db/export.ts` pages `note_summaries`, notebooks, and attachments; exposes `storagePaths`; and downloads attachment bytes through a worker pool (default 6 in flight) with progress and `AbortSignal`. The JSON backup planner returns full HTML bodies plus notebooks, tags, metadata, and the attachment manifest; share rows never appear.
- `src/db/import.ts` creates one dated root notebook (`Imported from Joplin — YYYY-MM-DD`), maps the notebook tree beneath it, restores note timestamps, pre-generates attachment ids so refs are rewritten before the note is saved, and strips a ref if its upload fails. Bad items become report entries instead of aborting the run; cancel returns a partial result.
- `0011_import_timestamps.sql` narrows `prepare_note`: INSERT keeps supplied timestamps, UPDATE still stamps `now()`. Covered by `import_timestamps_test.sql`.
- `useVaultExport` and `useJoplinImport` expose phase, counts, errors, preview/run/reset, and cancel; both pass the same signal down to the data layer.
- Tests: 400 Vitest tests across 45 files; 175 pgTAP assertions across 8 files; typecheck and build green.

Stage 3 (Settings UI) is done:

- Settings has separate Export and Import cards. Export offers the vault zip and the JSON backup with the phase named above a percentage progress bar and a Cancel button; Import opens a dialog that takes the `.jex` file, shows the preview counts, warnings, rewritten-link count, and a collapsible skipped list, then runs and reports notes/notebooks/attachments plus per-item failures.
- Both components are presentational: Settings owns `useVaultExport` and `useJoplinImport` and passes their controllers down, which keeps the component tests free of Supabase mocks. The dialog refuses to close while running (Cancel first) and a successful import refreshes the sidebar notebooks.
- A review pass pulled the shared running state into `ProgressMeter` (label, percentage, counts, cancel), the count wording into `formatCount` in `src/lib/format.ts`, and made the import report name the real dated root notebook instead of a hardcoded string.
- Tests: 412 Vitest tests across 47 files; typecheck and build green.

Stage 4 (browser acceptance with the real JEX) is done — Phase 6 complete:

- Imported `28_10_2026.jex` (964 KB) through Settings as `owner@folio.local`. Preview: 145 notes, 28 notebooks, 12 attachments, 12 links rewritten, no warnings, nothing skipped. Report: 145 notes, 29 notebooks (the dated root plus the tree), 12 attachments, no failures.
- Database check against the JEX: 145 notes, 29 notebooks with one root, 0 unfiled notes, 12 attachments totalling 515,804 bytes — byte-identical to the resource files in the archive. The notebook tree mirrors Joplin to five levels under `Imported from Joplin — 2026-10-28`.
- Timestamps: every note's `created_at`/`updated_at` matches Joplin's `created_time`/`updated_time` to the millisecond. The only differences are two titles that lost a leading/trailing space, which the database trims by design.
- The six empty note bodies are faithful: the same six notes are empty in Joplin (`People`, `Parceiros`, `Expenses`, `Senha das Finanças NIF`, `Kindness Playfullness and Respect`, `Sherish the past love the present and behold the future`).
- Inline images render in the editor through signed storage URLs (the `Contacts` image loads at 507 px wide), and the empty notes open with the placeholder and no console errors.
- Vault zip (`folio-export-2026-10-28.zip`, 831,908 bytes): 194 entries — README, manifest, 29 notebook folders, 145 Markdown files, and 12 attachments under `attachments/<note-id>/`. Relative image links resolve inside the archive, front matter carries the Joplin timestamps, and an empty note exports as front matter only.
- JSON backup (`folio-backup-2026-10-28.json`, 234,022 bytes): 145 notes with stored HTML, 29 notebooks, tags, and the attachment manifest; no share rows. Both counts match the manifest.

Next: Phase 7 (mobile/a11y polish, load test, hosted deploy).

### Restore (2026-11-12, after Phase 6)

The owner asked for restore of a Folio JSON backup and a vault zip through the same import flow. Done, tested, and accepted in the browser:

- One Import dialog now accepts `.jex`, `.zip`, and `.json`; `src/lib/importFormat.ts` picks the parser from the bytes (zip signature, JSON first byte after BOM/whitespace, tar magic) with the file extension as fallback. Unknown files get one clear message.
- Shared plan types live in `src/lib/importPlan.ts` (`ImportNote`, `ImportAttachment`, `ImportPlan`); `planFromJoplin` adapts the JEX plan, and `src/db/import.ts` `runImport` writes any plan. `runJoplinImport` is gone; its tests call the shared writer through a local helper. `src/lib/importParsing.ts` holds the guards and the notebook-path tree both Folio parsers share.
- Vault zip restore (`src/lib/folioVault.ts`): the Markdown front matter is the authored copy for title/tags/timestamps/archived, the manifest supplies notebook paths and attachment metadata, and the archive supplies the bytes. Relative image and file links are rewritten to `attachment:` refs; a link to a file missing from the archive is downgraded to its label and reported.
- JSON backup restore (`src/lib/folioBackup.ts`): stored HTML bodies with no byte re-encoding, notebook tree and timestamps restored, tags matched case-insensitively against existing tags (reuse over duplicate), malformed notes reported and skipped. Attachments are re-fetched from the same account's storage by the original `<note-id>/<attachment-id>.<ext>` path and copied under new ids; a missing file is stripped from the body and reported, never guessed.
- Everything lands under `Imported from Folio — YYYY-MM-DD` (or `Joplin`), never overwriting anything: new ids for every note and attachment, original `created_at`/`updated_at` kept (migration 0011 already allows that on INSERT), archived notes restored archived.
- Export side fix found during acceptance: file-card links used to export as dead `attachment:<id>` text. `htmlToMarkdown` now takes a `resolveLink` option (only intercepting when the resolver answers), and `exportPlan` passes the same ref→path map used for images. Exports with file links now round-trip; the export panel copy says both exports re-import.
- Gate: 764 Vitest tests across 91 files, typecheck, build. No SQL changed; pgTAP untouched.
- Browser acceptance (local Supabase, `owner@folio.local`, dev server 5175): exported a real JSON backup and vault zip, imported both through the dialog — notebook tree, timestamps, archived state, tags (4 links), rewritten inline refs, and a byte-identical attachment copy all verified in the database. A second round-trip of the vault zip reported 4 links rewritten (image + file card per copy) and the stored body kept both refs.
- Review pass resolved: shared parse guards and notebook tree for both parsers, `ImportSource` folded into `ImportFormat`, the Joplin wrapper removed from production code, flat attachment list indexed per note instead of rescanned, failure keys made unique in the dialog. Noted and left: `NoteEditor.tsx` decomposition is still owed from earlier sessions.

---

## 10. Phase 7 — Polish and launch

### Tasks

1. Mobile pass on real iOS and Android browsers: install, safe areas, keyboard, toolbar, long lists, dialogs as sheets.
2. Accessibility pass: focus order, labels, contrast, reduced motion, keyboard-only use.
3. 5,000-note seed and performance checks; optimize queries/indexes if needed.
4. Dark/light/system theme finalization and design polish.
5. Hosted Supabase project: auth providers, redirect URLs, storage limits, migrations, backups.
6. Vercel production deploy with CSP headers, cache headers, PWA icons, and environment variables.
7. Two-account smoke test on production: owner creates/shares; partner reads/edits; exports work.
8. Verify the deployed bundle contains a new marker string; confirm the PWA loads.
9. Final docs update, including the shipped behavior and any deviations.

### Definition of done

- Every item in `SPEC.md` → "v1 definition of done" is checked.
- Production smoke test passes for both users on desktop and phone.
- Rollback path is known: previous Vercel deployment for the frontend; corrective migration for the database (forward-only).
- No secrets, live URLs, or project refs in public docs.

### Progress (2026-10-28)

The database and frontend are deployed; the two-account smoke test and the polish passes are still open.

Hosting preparation:

- `docs/DEPLOY.md` is the runbook: what the owner creates, where secrets live, the local gate, database-then-frontend order, production checks, rollback, and operations notes (Supabase test-only email limits, free-plan pause, storage meter).
- `scripts/apply-migrations.ps1` applies every migration in one transaction through a `postgres:17-alpine` container, reading `SUPABASE_DB_URL` from the gitignored `supabase/.env.prod.local`, refusing paths outside `supabase/migrations`, refusing a localhost host, and never printing the password. `-Verify` prints table, policy, and bucket counts. `-DryRun` lists the files without connecting. Kept as the fallback route.
- `vercel.json` carries `framework`, `buildCommand`, and `outputDirectory` for deterministic builds, plus the security and cache headers: CSP limited to self plus `*.supabase.co` (script, style, image, connect, worker), HSTS, `nosniff`, `frame-ancestors 'none'`, `noindex`, HTML `no-cache`, hashed assets immutable, service worker and manifest `no-cache`.
- The theme bootstrap moved from an inline script to `public/theme-init.js` so the strict CSP needs no `unsafe-inline` for scripts.

Database:

- The hosted project was linked from the CLI (`supabase login`, `supabase link`, `supabase db push`) rather than through the script, so no database password entered the chat. `supabase migration list --linked` reports all eleven migrations with local equal to remote.
- `supabase db dump` cannot run here (Docker Desktop off), so the schema was checked over the REST API instead: `notes`, `notebooks`, `attachments`, and `note_shares` all answer `401` with code `42501` to the anon key, which means the tables exist and RLS denies anonymous reads. Auth settings report email enabled and Google disabled.

Frontend:

- Vercel project created from the CLI; the Git integration was connected automatically and immediately disconnected, so `npm run deploy` remains the only path to production. `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are set for Production and Preview; the anon key is public by design and the secret key was never used.
- The first production deployment is READY and both stable aliases serve the app. Verified on the live origin: 200 with `<title>Folio</title>`, the strict CSP and the other headers exactly as configured, HTML `no-cache`, hashed assets immutable, `/sw.js` and the manifest `no-cache`, a deep route rewriting to the app shell, and the bundle containing the project URL and the anon key but no `service_role`.
- A real browser load of the production sign-in screen produced no console errors and no CSP violations.
- Vercel enables SSO deployment protection by default for team projects, and it intercepted `*.vercel.app` with Vercel's own login page. It was disabled for the project so the app is reachable without a Vercel account; preview deployments are therefore reachable too, which is acceptable because they are unlinked, `noindex`, and carry no data.

Still open:

- Supabase Site URL and redirect URLs must match the production origin exactly.
- The partner needs a sign-in route that is not the built-in test sender: Google OAuth or custom SMTP.
- Two-account production smoke test, both exports, and the PWA install on a phone.
- The five-item polish backlog above (done and deployed 2026-10-29; the
  production smoke test and phone PWA evidence still use the deployed app).
- **Regression from backlog item 3:** the collapsing note header made the
  mobile body flash and shake while scrolling and lost the reading position —
  see "Regression (2026-10-29)" below. **Fixed and deployed on 2026-10-29**
  (see "Fix" inside that section). **Then superseded the same day:** the title
  rows now scroll away with the note (see "Scroll-away title rows" below), so
  the toggle and its scroll compensation are gone entirely. The phone-width,
  real-keyboard and installed-PWA checks cover both.
- Mobile and accessibility passes, and the 5,000-note load test.
- Custom domain and the final product name are undecided.

### Polish backlog (2026-10-28, from the owner's first real use on mobile)

All five items are done (2026-10-29). Outcome notes:

1. **Formatting toolbar compresses when the mobile keyboard opens.** The
   viewport meta now carries `interactive-widget=resizes-content`, and
   `.editor-header`, `.editor-meta-row`, and `.editor-toolbar` are pinned with
   `flex: 0 0 auto` (toolbar `min-height: 46px`), so only the note body shrinks
   when the keyboard appears. Phone widths still scroll the toolbar
   horizontally. `src/styles/editor.test.ts` guards all three rules plus the
   viewport meta.
2. **Inline images are too large.** `.tiptap img` is capped at
   `min(480px, 100%)`; tapping an image opens `ImageViewer` — a full-size
   lightbox where Escape, backdrop tap, image tap, and the close button all
   dismiss it, and focus moves to the dialog. `imageFromClick` in
   `src/lib/imageView.ts` only accepts images inside the note body, so
   attachment thumbnails and other UI images are unaffected.
3. **Collapsing note header.** `decideHeaderCollapse` in
   `src/lib/headerCollapse.ts` is a pure hysteresis rule (collapse below the
   fold while scrolling down, re-expand while scrolling up, never while focus
   sits inside the header); `useHeaderCollapse` drives it from the body's
   scroll events and resets per note. The collapsed state hides the header and
   meta rows; the toolbar stays pinned.
4. **Attachment bar collapsed.** `AttachmentArea` ships as a one-line
   "Attachments · n ▸" summary with `aria-expanded`/`aria-controls`; it expands
   on click, auto-expands while dragging files over it, and opens itself while
   an upload runs. Checked in both themes (tokens only, no hard-coded colors).
5. **Keystrokes vs. traffic.** `useAutosave` keeps a baseline of the last
   content known to be on the server — seeded by `reset(version,
   syncedContent)` when a note loads or refreshes, advanced on every
   successful save, dropped by any failed save. A flush whose snapshot equals
   the baseline skips the request entirely: no `save_note` and no list refetch,
   just an `unchanged` reducer event that reports "Saved" at the unchanged
   version and clears the local draft. Unknown baselines (new note, after a
   failed save) never skip, and version conflicts drop the baseline so the next
   flush always writes. Browser evidence: a reverted keystroke produced zero
   requests while the status still returned to "Saved"; a real edit produced
   exactly one `save_note`; a subsequent real edit still saved (no stuck
   state); a read-only partner opening a shared note generated no write
   attempts at all.

Two-account local run (owner on `localhost:5173`, partner on
`127.0.0.1:5173`): sharing read-only works, the partner sees the "Shared with
you by owner as read-only." banner with no formatting toolbar, and the owner's
note content round-trips byte-identically through the edit/undo cycle.

### Regression (2026-10-29, owner report): note body flashes and shakes while scrolling

Reported after the polish deploy, on the installed PWA: scrolling a note
"flashes/shakes", the scroll position is not stable, and it gets worse with the
keyboard open. Introduced by backlog item 3 (header collapse) and amplified by
item 1 (keyboard viewport) and item 4 (collapsible attachment bar). Live in
production from commit `5ddc22a`.

**Mechanism 1 — the toggle is smaller than the jump it causes (root cause).**
`decideHeaderCollapse` reacts to the *sign* of a single scroll delta: any
`delta > 0` collapses once past `HEADER_COLLAPSE_AFTER_PX = 80`, any
`delta < 0` expands. There is no distance threshold. Collapsing applies
`display: none` to `.editor-header` and `.editor-meta-row`, which are siblings
*above* `.editor-body` inside the `.editor-pane` flex column. Removing them
from layout moves the scroller's top edge up by their full height and grows it
by the same amount, while `scrollTop` is untouched — so the content under the
finger jumps up by H, and expands jump it back down by H. H is the wrapped
two-row phone header (back/title row plus the full-width action row, buttons
40 px at <= 860 px) plus the meta row: roughly 145 px on a phone and 105 px on
desktop (measure exactly first in the fix session). The trigger threshold (80
px) is therefore *smaller than the shift the trigger performs*, so touching the
boundary reverses a ~145 px content jump. Touch scrolling emits fractional,
bidirectional deltas (momentum tail, rubber-band, second finger, sub-pixel
rounding), so the sign flips several times per second and the body flashes up
and down. The header also cannot stay collapsed: one up-pixel expands it, one
down-pixel collapses it again.

**Mechanism 2 — layout-induced scroll events are read as user intent.**
`scrollTopRef` is the only memory of the previous position, so every synthetic
scroll event is scored as a gesture. Scroll anchoring (`overflow-anchor` is
never disabled) fires a compensating scroll event whenever the rows above the
scroller disappear or reappear, and that compensating delta is compared against
a stale ref. The same happens for anything else that changes the pane's inner
geometry: the keyboard resizing the layout viewport
(`interactive-widget=resizes-content`, item 1) animates over many frames and
clamps `scrollTop` on each one; the `AttachmentArea` summary opened mid-scroll
or an upload progress bar (item 4); a banner appearing (`NoteBanners`); the
caret-reveal scroll when tapping into the body. A keyboard open produces a run
of negative deltas (expand, +145 px) followed by positive ones (collapse,
-145 px): the "worse with the keyboard open" part of the report.

**Mechanism 3 — the tracker is seeded with a value that is not the container's.**
`reset()` sets `scrollTopRef.current = 0` without reading the real
`scrollTop` and without scrolling the body to the top. Switching notes while
scrolled down leaves the container at, say, 2000, so the next event reports a
phantom ±2000 delta. `src/hooks/useHeaderCollapse.test.ts` asserts this
zero-baseline behaviour, so the test currently encodes the bug.

**Blast radius.** During the flash the header holds the title input, the saved
status, and share/pin/archive/delete. Hiding and re-showing it also churns the
`role="status"` live region, and `display: none` can drop focus inside the
header — the guard reads `document.activeElement` before React applies the
class, so it is not a hard guarantee.

**Fix direction (needs owner sign-off before code).**

- A. Give the rule a deadband wider than the chrome and a travel threshold:
  collapse only above `HEADER_COLLAPSE_AFTER_PX + H` and expand only below
  `HEADER_COLLAPSE_AFTER_PX`, and require ~48 px of accumulated travel in one
  direction since the last toggle. Never toggle on a single event's sign.
- B. Make the tracker self-correcting: seed it from the real `scrollTop`
  (`reset(scrollTop)`), treat deltas larger than a plausible user step (~200 px)
  as layout-induced and re-seed on `visualViewport` resize, coalesce to one
  decision per animation frame, and ignore events for ~250 ms after a keyboard
  viewport change.
- C. Decide whether the collapse may change the scroller's height at all. Two
  options: (i) keep the rows outside the scroller in a fixed-height slot and
  only compact/fade their contents, so collapsing never moves content and can
  never emit phantom deltas — recommended for the phone; (ii) keep the space
  gain, animate the height with a CSS transition, and set
  `overflow-anchor: none` on `.editor-body` so the browser stops rewriting
  `scrollTop`.
- D. `overscroll-behavior: contain` on `.editor-body` so iOS rubber-band does
  not drag the document.
- E. If option (ii) wins, stop the phone header from wrapping to a second row
  (move pin/archive/share into an overflow menu) so H stays small.

**Failing tests to write first.**

- `src/lib/headerCollapse.test.ts`: ±1 px jitter across the boundary never
  toggles; alternating sub-threshold deltas keep the state; a 200 px downward
  scroll collapses exactly once; the shift caused by a toggle lands inside the
  deadband.
- `src/hooks/useHeaderCollapse.test.ts`: replace the zero-baseline `reset` test
  with one that seeds a real `scrollTop`; a 2000 px phantom delta after `reset`
  does not collapse; a `visualViewport` resize pauses toggling and then
  resumes; a scroll burst inside one frame yields one decision.
- `src/styles/editor.test.ts`: `.editor-body` carries `overscroll-behavior:
  contain`; the chrome slot keeps a constant height across both states (option
  i); the rows are not `display: none`.
- Browser acceptance (390x844 emulation plus a real phone): slow scroll across
  the suppressed boundary, fast fling, note switch while scrolled down,
  attachment bar opened mid-scroll, caret moved with the keyboard open — one
  toggle per deliberate direction change, reading position stable to the pixel,
  and `scrollTop` unchanged by the toggle itself.

**Acceptance evidence owed.** State-flip count per gesture recorded from the
console in both collapsed directions, with the keyboard closed and open, on the
installed PWA.

### Fix (2026-10-29): compensate the collapse, gate it behind real travel

Owner sign-off: keep the space gain (collapse still reclaims the rows), defer
the phone overflow menu (the header keeps wrapping to a two rows).

What changed:

- `src/lib/headerCollapse.ts` is a pure rule over `{ collapsed, baseline }`
  with four inputs: `scrollTop`, `delta` (movement between two events),
  `chromeHeight`, `headerHasFocus`. It collapses only when the position is past
  `expand line + chrome height + travel minimum` **and** at least 48 px of
  travel has accumulated since the last toggle; it expands on position alone
  below 80 px, so a collapsed header can never be stuck; a `|delta|` above
  200 px is layout, not a finger, and re-seeds instead of deciding; focus
  re-opens and re-seeds. `compensateScrollTop` scrolls by exactly the height
  the rows give back (`max(0, scrollTop + after - before)`).
- `useHeaderCollapse` coalesces scroll events into one decision per animation
  frame, measures the rows through the one selector the focus guard also uses,
  pauses decisions for 250 ms after a `window`/`visualViewport` resize, and — in
  a `useLayoutEffect`, before the frame is painted — pays the height change
  back on the scroller and re-seeds both trackers. `reset()` seeds from the
  container's real `scrollTop`, not from zero.
- `src/styles/editor.css`: `.editor-body` gains `overscroll-behavior: contain`
  and `overflow-anchor: none`, so the browser adds no scrolling of its own on
  top of the compensation.
- Accessibility: the save status is announced from a permanent `sr-only`
  `role="status"` region and the visible chip is `aria-hidden`, because
  `display: none` would drop it from the accessibility tree while collapsed.

Tests were written first and failed (23 red), then turned green:

- `src/lib/headerCollapse.test.ts` — 13 assertions: ±1 px jitter never toggles,
  sub-threshold movement holds the state, one toggle per deliberate push past
  the fold, the chrome height moves the fold, a jump between two events
  re-seeds, focus never hides the header, the compensated landing point sits
  inside the deadband.
- `src/hooks/useHeaderCollapse.test.ts` — 9: collapse hands the space to the
  scroller (`300 → 155` for a 145 px chrome), jitter holds, expand pays the
  height back (`70 → 215`), `reset` seeds from the real position (a 48 px move
  from 2000 collapses; measured from zero it would be swallowed), phantom jump
  ignored, viewport resize pauses then resumes, one decision per frame burst,
  focus guard, frame cancelled on unmount.
- `src/styles/editor.test.ts` — `overscroll-behavior: contain`,
  `overflow-anchor: none`, and the collapse rule still present.

Full suite: **460 tests / 52 files green**, `npm run typecheck` and
`npm run build` green.

Browser acceptance (local stack, desktop viewport — the in-app browser has no
viewport emulation):

| Check | Result |
| --- | --- |
| 22,000-char note, chrome 174 px, fold 302 px, scripted down-and-up scroll sampled every frame | max deviation of the first paragraph's screen position from "only what the script scrolled": **0.8 px**; state flips: **exactly 1 collapse + 1 expand**; at the collapse frame `scrollTop` went 320 → 186.4 (= −174, exactly the chrome) while the text did not move |
| 60 one-pixel oscillations straddling the fold | **exactly 1 flip** total, deviation ~0 — the old rule flipped on every pixel |
| Note switch while scrolled down and collapsed | header reopens, tracker seeded from the container, a 100 px nudge afterwards does **not** collapse |
| Console | no errors |

**Deployed 2026-10-29** by standing instruction ("always commit, push and
deploy"): pushed `7450d39..6e40277`, `npm run deploy` → READY and aliased, and
the served bundle was verified afterwards (new CSS asset carries
`overscroll-behavior` and `overflow-anchor`, viewport meta intact, no
`service_role` in the three JS chunks).

Still owed for this fix: the phone-width run (390×844 wrap, ~145 px chrome) and
the keyboard-open run on the installed PWA.

### Scroll-away title rows and a keyboard-aware attachment bar (2026-10-29)

Owner's ask once that fix shipped: stop toggling the
title/saved/notebook-tags block at all — let it scroll with the note, make the
formatting toolbar the only bar that stays, and take the attachment bar out of
the way while typing. Decision taken before code: the block **scrolls away with
the note** (the option that deletes the collapse machinery instead of keeping a
scroll hook), the phone header keeps wrapping to two rows (overflow menu
deferred), and the attachment bar stays at the bottom of the pane.

- Structure: `NoteBanners` moved **above** the scroller so an offline or
  conflict notice is readable at any scroll depth; the scroller
  (`.editor-body`) now holds the title row, the meta row, the sticky toolbar
  and a new `.editor-content` wrapper that carries the note's text gutters —
  the scroller itself has no padding, so nothing insets the rows that scroll
  away. `resetHeaderCollapse()` became "a different note opens at the top"
  (`bodyRef.scrollTop = 0` when that note's content is applied).
- Toolbar: `position: sticky; top: 0` inside the scroller — it slides up as the
  rows leave and never disappears; its `flex: 0 0 auto` is gone because it is
  no longer a flex row of the pane.
- Keyboard: `useKeyboardOpen` adds `keyboard-open` to the pane and
  `.editor-pane.keyboard-open .attachment-area { display: none }` takes the bar
  out of the layout (the component stays mounted, so an expanded bar comes back
  as it was). It reads both keyboard models: a loss of at least 150 px of
  layout height at unchanged width (the viewport meta asks the browser to
  resize content) or a drop of at least 150 px in the visual viewport
  (browsers that overlay instead). A width change re-seeds the measurement, so
  dragging a window shorter is never read as the keyboard.
- Deleted with the redesign: `src/lib/headerCollapse.ts`,
  `src/hooks/useHeaderCollapse.ts`, both of their tests, the `header-collapsed`
  rules and the scroll compensation. Nothing toggles above the scroller any
  more, so this class of jump cannot come back.

Review pass (2026-10-30), findings resolved: `editor.test.ts` imports the
shared `src/test/cssRule` instead of re-inlining it; the tag menu — now inside
the scroller — was making the note scroll sideways, so `clampMenuLeft` (+4
tests) slides it back inside on `<details onToggle>`; and the sign-in typing
test dropped `userEvent`'s per-key delay after the 5 s gate flaked twice while
the machine was busy (whole-suite runs went 54 s to 109 s).

Evidence (local, desktop viewport): pane children are `sr-only`, scroller and
attachment area, with header, meta row, toolbar and content all **inside** the
scroller, scroller padding 0 px, content wrapper 24 px, toolbar `position:
sticky`, attachment area the pane's last flow child (0 px from the bottom). The
first paragraph's `rect.top + scrollTop` stayed **355.4 at scrollTop 0, 600,
1400, 700 and 0** (no layout shift anywhere); the header's top went 0 → −600 →
−1400 → 0; the toolbar's top went 174 → 0 → 0 → 174 at a constant 158 px
height; forcing `keyboard-open` hid the attachment bar and removing it restored
it; an offline banner rendered above the scroller and cleared; the tag menu
opened with 0 px of horizontal overflow (111 px before the clamp); console
clean. Gate: `npm test` 549 tests / 67 files twice in a row, typecheck and
build green; no SQL changed.

Owed: the real-keyboard detection on a device (unit-tested, and the class → CSS
path forced and verified), the 390×844 run, and the installed-PWA check.

**Deployed 2026-10-30**: pushed `232a0a0..73724e5`, `npm run deploy` → READY and
aliased. Verified on the served closure (HTML chunks plus their dynamic
imports): CSS carries `.editor-content`, `position:sticky`, the `keyboard-open`
rule and `overscroll-behavior`, and no longer carries `header-collapsed`; JS
carries `keyboard-open` and the `.tag-picker-menu` clamp; viewport marker
intact; HTML `no-cache`; no `service_role` in any of the four chunks.

### Interaction batch (2026-11-03): links, view/edit, save icon, notebook drag, calmer autosave, conflict review

Owner asked for seven changes after real use: working links, view/edit modes, an
icon save status that stops the mobile header from shifting, draggable and
collapsible notebooks, less frequent saves, and an expandable conflict review.

Decisions taken before code: two deployable batches (editor first, notebooks
with one migration second); edit-mode link taps open a small "Open link" card
near the link instead of navigating (view mode opens links directly); notebook
drops split the row into before / inside / after zones; the conflict panel shows
both full versions side by side now, with a git-style diff-by-default view (and
a button to fully expand both versions) roadmapped for later; `NoteEditor.tsx`
gets decomposed before new features land.

- Autosave: `useAutosave` now waits for a 3 s quiet period with a 15 s hard cap
  during continuous typing (was ~800 ms debounce), one in-flight save, and the
  same conflict pause/retry behaviour. Verified live: 3,019 ms and 3,007 ms from
  last keystroke to request, one request per burst.
- View/edit: `useNoteMode` + `NoteHeader` — existing notes open read-only, new
  notes open in edit mode with title focus, Edit/Done sits in the header corner,
  clicking the body never enters edit mode.
- Save status: `src/lib/saveStatus.ts` + `SaveIndicator` — fixed-size 20×20
  icon chip with an `sr-only` live region; header height is identical dirty and
  saved (100.8 px measured), so nothing shifts.
- Links: `src/lib/linkPopover.ts` + `LinkPopover` — viewport-clamped card with
  Open link / dismiss, Escape and outside-click close; view mode opens the URL
  in a new tab.
- Notebooks: `NotebookTree` + `useNotebookDrag`/`useNotebookCollapse` +
  `src/lib/notebooks.ts` planning helpers; migration `0012_notebook_order.sql`
  adds the atomic `reorder_notebooks` RPC (ownership, duplicates, self-parent,
  complete-sibling-list validation; cycle detection stays on the existing
  trigger) with pgTAP in `notebook_order_test.sql` (10 assertions). Collapse
  state persists across reload. Verified live: drag-nest and drag-reorder both
  land exactly in the database, then were restored to the imported shape.
- Conflicts: `ConflictReview` shows "Your version" and "Server version" side by
  side with Keep mine / Use server version; `NoteBanners` offers "Review
  changes". Both resolutions verified live against a forced version mismatch.
- `NoteEditor.tsx` was decomposed as agreed: `useNoteEditorActions` owns
  pin/archive/notebook/trash/restore/delete and their busy flag (16 tests);
  `NoteEditor` is 974 lines, back under the review threshold.

Gates: 624 tests / 78 files, typecheck, build — green. pgTAP: 185 assertions,
`notebook_order_test.sql` fully green; the six known pollution failures
(attachment_usage 1-3, search 5/9/11 from the Phase 6 import data) are unchanged.
`supabase test db` needed `npx supabase migration up` — `supabase start` does
not apply pending migrations to an existing local database.

Roadmap (not in v1): git-style diff-by-default conflict view with an expand
button for both full versions; a keyboard/screen-reader route for notebook
reordering (today Manage notebooks offers the parent select, and drag is
pointer-only).

**Shipped 2026-11-03**: pushed `042e4e8..40f3d0a`, migration 0012 applied to
hosted first (`npx supabase db push --remote --yes`; CLI 3.0 targets the local
stack without `--remote`), then `npm run deploy` → READY and aliased. Verified
on the served bundle: the live chunks carry `reorder_notebooks`,
`notebook-ghost`, "Review changes", "Use server version",
`link-popover`/`save-indicator`/`conflict-review`; no `service_role` in any
chunk; headers, deep routes, and the sign-in screen are correct with a clean
console.

### Security hardening (2026-11-03): Supabase advisors review and fixes

Deep review driven by `npx supabase db advisors --remote` (the dashboard
Security Advisor's check set — `db lint` does not include it). Fixes in
migration `0013_security_hardening.sql` + `src/db/profiles.ts`:

- `public_profiles` was a Security Definer View (ERROR): any signed-in user
  could enumerate every account's id and display name, and a dead
  `listPublicProfiles` helper did exactly that. The view now runs
  `security_invoker = true`; `profiles_select_identity` limits rows to own ∪
  owners of notes shared with me ∪ recipients of notes I own; column grants
  (`select (id, display_name)`) make email unreadable for API roles. The
  data layer selects explicit columns (`RETURNING *` fails under column
  grants — verified live).
- Trigger functions (`handle_auth_user`, `validate_*`, `touch_updated_at`)
  revoked from `public, anon, authenticated`; `html_to_text`/`prepare_note`
  were meant to keep `authenticated` EXECUTE because the invoker-mode
  `prepare_note` trigger calls `html_to_text` as the signed-in user. That
  grant turned out to be implicit, not written — see the 2026-11-04 incident
  below and migration `0014_html_to_text_execute.sql`.
- Three unindexed FKs indexed; `display_name` capped at 120 chars with
  truncation in `handle_auth_user` so sign-up can never fail on a long name.
- Accepted with reasons (6 WARNs stay on hosted): `save_note`,
  `find_profile_by_email`, `attachment_usage` are deliberate RPCs;
  `owns_note`/`can_read_note`/`can_edit_note` must stay executable because
  RLS policies call them (revoking `owns_note` breaks `note_tags` reads —
  proven). `auth_leaked_password_protection` is a dashboard toggle (no
  passwords in this app).
- Verified sound, unchanged: `note_summaries` share columns are already
  RLS-scoped per reader; storage policies; `find_profile_by_email` as the
  exact-email lookup; sanitisation at every render path.

Gates: pgTAP 213 assertions green (28 new in `identity_scoping_test.sql`,
written red first — 21 failed before the fix), Vitest 623 / 78 files,
typecheck, build. Two-account browser run verified Settings read/rename,
recipient resolution in the Share dialog, and "Shared by …" name resolution
on cards and the editor banner against real PostgREST. Hosted: migration
0013 pushed (`db push --remote --yes`, history 0001–0013 local == remote),
frontend deployed; served bundle carries the `id, display_name` marker, no
`service_role`, CSP and SPA rewrite intact.

### Production save failure (2026-11-04): note writes denied by a hidden grant gap

Owner report: one user could not save — notes stayed "unsaved" with
recoverable drafts, and even brand-new notes would not save. Root cause was
migration `0013`'s `revoke all on function public.html_to_text(text) from
public, anon`: the keep-`authenticated`-working half of that change was never
an explicit grant. Locally it survived as a creation-time entry from the
platform's `pg_default_acl`; the hosted project has no such defaults, so
there `authenticated` was left with nothing. Since the invoker-mode
`prepare_note()` trigger calls `html_to_text` at every plain note
INSERT/UPDATE, new notes, pin/archive/move/trash/restore and the Joplin
import all died on hosted with `403 42501 permission denied for function
html_to_text`; only content saves through the SECURITY DEFINER `save_note`
RPC kept working. Failures were connection-dependent (see below), which is
why the report read as one user and a mix of symptoms.

Why pgTAP stayed green on 2026-11-03: (1) local default privileges had
granted `authenticated` EXECUTE at function creation, so the revoke did not
remove it locally; (2) PL/pgSQL caches `prepare_note`'s plan and checks
`html_to_text`'s EXECUTE privilege only when that plan is first built, so
the test fixtures' owner-side note writes warmed the cache and masked the
denial in every functional test. Only the direct
`has_function_privilege('authenticated', 'public.html_to_text(text)',
'execute')` assertion in `identity_scoping_test.sql` catches the gap, and it
does. On production the same caching made the failure intermittent: a
pooled PostgREST connection that had run `save_note` first (plan built as
the definer) accepted later plain inserts, while a cold one denied them.

Fix: migration `0014_html_to_text_execute.sql` grants EXECUTE on
`html_to_text` to `authenticated` explicitly (still revoked from `anon`).
`supabase/tests/note_write_test.sql` is a new cold-path guard: its first
note write is role-switched, in its own session, so no fixture can warm the
plan and hide a missing grant again. Convention going forward: migrations
write grants explicitly (revoke from `public, anon`, grant to
`authenticated`) and never rely on a database's default ACLs.

Gates: pgTAP 217 assertions green (4 new, written red first — they failed
with the exact production error before migration 0014), green again on a
clean `db reset` rebuild. Hosted: `db push --remote --yes` (history 0001–
0014 local == remote), privilege re-checked, and a rolled-back note insert
as the owner succeeded with plain text derived (probe row discarded).
Browser: new note created and saved against the fixed local stack
(`POST /rest/v1/notes` 201). No frontend change, so no frontend deploy.

### Image annotation (2026-11-12): draw on an expanded image

Owner ask: annotate images inside notes from the full-screen viewer. Decisions
agreed before code: **save a new copy**, never overwrite — the output is named
`photo (annotated).png` (or `.jpg` for JPEG sources), the inline image is
rewritten to the copy, and the clean original stays in the note's file list.
Drawing is offered whenever the note is editable (view or edit mode) and never
for read-only shares or trashed notes. The toolbar has five pen colors, three
stroke widths, Undo, Clear, Cancel and Save.

Implementation (frontend only, no SQL, no migration):

- `src/lib/imageAnnotate.ts` — output naming and MIME (JPEG stays JPEG at
  quality 0.92, everything else becomes PNG), pen width scaled by the image's
  long edge and clamped 2–40 px, pointer→image coordinate mapping, SVG stroke
  rendering, and canvas compositing into an `ImageAnnotation` file.
- `src/db/attachments.ts` gains `downloadAttachmentObject`; the source is
  downloaded as a Blob through `storage.download`, so the canvas is never
  tainted and private objects work. `src/hooks/useNoteAttachments.ts` exposes
  `idForSrc`/`loadBlob`; `src/lib/attachments.ts` gains `attachmentIdForSrc`
  (`nextAttachmentSrc` now delegates to it).
- `src/hooks/useAttachmentActions.ts` `annotate(source, file)` uploads the copy
  and rewrites every inline image using the source attachment.
  `src/hooks/useImageViewer.ts` owns the viewer state and captures the
  attachment lookup when the viewer opens.
- `src/components/ImageDraw.tsx` is the drawing surface (SVG overlay while
  drawing, canvas only on save). `src/components/ImageViewer.tsx` shows the
  Draw pill, loads the source, and makes Escape leave drawing before closing.
  `src/styles/overlays.css` carries the viewer pill and drawing toolbar,
  including phone rules. `NoteEditor.tsx` uses `useImageViewer`, keeping the
  already-large file at 1,064 lines (+4 net).

Behaviour and edge cases: strokes live in the image's own pixel coordinates, so
the saved bitmap matches what was drawn at any display size; the 20 MB
attachment limit is checked before upload; a read-only share never sees the
menu. `NoteEditor.tsx` remains flagged for decomposition on its next change.

Gates: **713 Vitest tests / 86 files** (was 665; 48 new, written red first),
typecheck and build green. No pgTAP run — no SQL changed, local DB clean.

Browser acceptance (local Supabase, owner + partner accounts, dev servers 5173
and 5174): uploaded a 900×600 PNG and opened the viewer → Draw pill; drawing
mode showed five colors and three sizes; Blue + Thick drew `#2f6fed` at 14 px;
Undo removed the last stroke, Clear removed all and disabled Save; Escape left
drawing first and closed the viewer on the second press; Save produced
`test-photo (annotated).png` (23,892 bytes), the original stayed in the file
list, the inline image moved to the new ref, autosave reached "Saved", and
`save_note` stored the new `attachment:` ref. The downloaded output was 900×600
with the red stroke's bounding box at x 220–480, y 176–370. A partner with
**read** permission saw only Close, **edit** permission showed Draw, and a
trashed note showed no Draw until Restore. Local test data was deleted
afterwards.

Owed: phone-width drawing toolbar, real-device touch drawing, installed-PWA
check, and the JPEG-source browser round-trip (unit-covered only). No
keyboard-only drawing path by design.

Shipped 2026-11-12 on owner approval: `17f5e4e` (feature) and `0e6292f`
(docs), pushed to `main`, `npm run deploy` → production READY and aliased. The
served bundle carries the draw UI markers (`Save drawing`, `(annotated)`,
`image-draw`, `image-viewer-menu`) in the `NoteEditor` chunk and the matching
CSS; no `service_role` in any asset; the SPA rewrite, `no-cache` headers and
CSP are intact. Still owed after deploy: the phone-width drawing toolbar,
real-device touch drawing, installed-PWA check and the JPEG-source browser
round-trip.

### Notebook sharing (2026-11-12)

Owner ask: "can I share full notebooks with other email accounts?" Sharing had
been per note only (guardrail 1), so this was a feature decision as well as an
implementation. Decisions agreed before code: **whole subtree** (recursive),
**read or edit** with content-only editing for recipients (create/move/delete
notes, tags, pin/archive/trash, attachment records and re-sharing stay
owner-only), and shared notebooks appear **in the recipient's notebook tree**
at the root of the shared subtree, badged "Shared" with the owner's name.
Guardrail 1 is now "per-note or per-notebook sharing"; workspace-wide sharing
remains out of scope.

Database (`0015_notebook_shares.sql`): `notebook_shares` mirrors
`note_shares` with a validation trigger, RLS (recipients read their own rows;
owner-only writes) and realtime publication. `notebook_ancestor_ids` is the
internal recursive walk (EXECUTE revoked from every API role);
`my_note_share_permission` returns the strongest of the direct and
ancestor-notebook grants (a deliberate RPC used by the client and
`note_summaries`); `notebook_share_count`, `owns_notebook` and
`can_read_notebook` support badges and the notebooks read policy.
`can_read_note`/`can_edit_note` are rewritten on top of the permission
function, so `save_note`, attachments, storage policies and search all inherit
notebook access without further changes. `profiles_select_identity` now also
resolves notebook-share relationships for display names. Grants are explicit
per the 0014 convention; pgTAP pins which helpers API roles may execute.

Frontend: `src/db/notebookShares.ts`; `src/lib/notebookShares.ts`
(`notebookBadges`); generic `ShareDialog` (`kind: "note" | "notebook"` with
small adapters — the note call sites pass `kind="note"`); `getSharePermission`
via the new RPC; `useNoteSharing` owns `sharePermission`/`refreshSharePermission`
(NoteEditor drops its own copy and ends at 969 lines, clearing the flagged
1,000-line threshold); `WorkspaceProvider` loads share rows and owner names
alongside notebooks; `NotebookTree` badges and read-only rows;
`NotebookDialog` per-row Share plus owned-only parents; note pickers
(`MoveNoteDialog`, the editor meta row) filter via `ownedNotebooks`; drag plans
refuse foreign-owner targets; `NoteCard` shows "In shared notebook" to owners
and "Shared by X · permission" to recipients. Realtime carries
`notebook_shares` on both the workspace and note channels.

Gates: **812 Vitest tests / 96 files** (48 new, written red first), typecheck,
build, and **281 pgTAP assertions** (64 new in `notebook_shares_test.sql`) —
green. Browser acceptance with two local accounts: share (read) → recipient
sees only the subtree, read-only editor; upgrade to edit → recipient's save
lands (`version` 2, `last_edited_by`); revoke → access disappears live with the
access-lost toast. Seeded data deleted afterwards.

Shipped 2026-11-12 on owner approval: `dfbeeca` (code) and `d52da12` (docs),
pushed to `main`; migration `0015` applied to hosted first (dry run showed
exactly that file, `migration list --remote` 0001–0015 local == remote), then
`npm run deploy` → production READY and aliased `folio-ten-mauve.vercel.app`.
The served asset closure carries `Share notebook`, `In shared notebook`,
`notebook_shares`, `my_note_share_permission` and the `notebook-badge` CSS;
no `service_role` in any asset; deep route, `no-cache`, CSP and the viewport
marker are intact. Owed: phone-width checks, a production two-account smoke
test of the share → edit → revoke flow, and the standing Phase 7 evidence list.

### Last screen restore (2026-11-12)

Owner ask: reopening the app should land where it was left — collapsed
notebooks still collapsed, the open note still open. Notebook collapse already
persisted per device (`folio.collapsedNotebooks`); the installed PWA always
launches at `start_url: "/"`, so the screen itself was lost.

Frontend only, no SQL:

- `src/lib/lastLocation.ts` stores one workspace screen per account
  (`folio.lastLocation.<userId>`): `/`, `/shared`, `/archived`, `/trash`, or
  `/note/<id>` with its list context (`view`, `notebook`, `tag`, `q`, `sort`,
  `dir`). `/note/new` and `/settings` are never stored.
- `src/hooks/useLastLocation.ts`, called from `AppShell`, restores only when the
  app opens at a bare `/` — explicit links are respected — exactly once per
  launch. The one-shot guard is a ref, so clicking "All notes" later does not
  bounce back. After the restore it records every workspace navigation.
- The redirect uses an ordinary effect, not a layout effect: React Router 7
  defers navigations through a transition and drops one scheduled during the
  first mount.
- Gates: **863 Vitest tests / 103 files** (+16), 27 MCP tests, typecheck, build.
  Browser acceptance (local): a launch at `/` restored the note and its
  notebook context; "All notes" stayed put and was remembered; ending on
  Settings and relaunching returned to the note; collapse and expand survived
  reloads; a `/note/new` draft was never remembered; console clean.

### Flexible width and reading-mode task checkboxes (2026-11-25)

Owner ask: audit the uncommitted tree, validate it, and deploy it if ready.
Two independent workstreams shipped as separate commits:

- `72b44f3` removes the 760px note-body cap and the auto margins, and narrows
  the responsive gutters to `clamp(16px, 2vw, 32px)`. The list, task-list and
  blockquote indentation rules are unchanged and guarded in
  `src/styles/editor.test.ts`. The CSS was already live from the 2026-11-25
  width release; the commit brings `main` level with production (the same
  `index-DAhjOFfi.css` asset hash).
- `4f086d0` lets an owner or an edit share tick a task checkbox in view mode
  without pressing Edit. A read-only TipTap editor reverts its own checkbox
  changes, so a small extension resolves the clicked item from the live DOM
  and writes the toggle into the document; read-only shares and trashed notes
  spring the box back. The change autosaves through the version-checked
  `save_note`. Tests cover two consecutive toggles, the refusal path,
  permission changes, editable editors and nested task items (14 in
  `src/lib/editor.test.ts`).

Gates: **905 app Vitest tests / 109 files + 39 MCP / 5 files**, typecheck,
build. Deployed from a clean worktree at `4f086d0`
(`dpl_HxY72GiJQaFXxFqQpbupTSbXwhZF`, target production, aliased
`folio-ten-mauve.vercel.app`). The served NoteEditor chunk (52,018 bytes)
carries `readOnlyTaskItems`/`canToggleTaskItems`; the CSS carries the clamp and
no note-body cap; no `service_role`; HTML `no-cache` with CSP, the viewport
marker and the deep-route fallback intact.

Owed: the two-account browser run for the toggle (Docker/local Supabase was not
running) and the physical phone/PWA checks for both changes.

---

## 10.1 Phase 8 — External access (MCP)

Owner ask: make it easy for an external AI harness (VS Code Copilot first,
model-agnostic) to read and manipulate notes and notebooks, working against the
owner's account from different devices, with no or minimal dependencies and no
access to other accounts' notes.

Decisions agreed before code (2026-11-12; see
`docs/adr/0001-external-access-mcp.md`):

- **Local stdio MCP server**, not an in-app chat and not a remote endpoint.
  Folio calls no LLM provider and holds no provider key.
- **On-demand access**, not a local mirror: the server fetches notes when a tool
  is called and stores nothing.
- **Scoped personal access tokens**, account-created, read or write, hashed at
  rest, expiring, revocable, one per device by convention.
- **Account-wide visibility**: owned notes plus notes shared with the account,
  matching the app. No tool accepts an owner/account argument.
- **Writes are direct but safe**: version checks, a small non-destructive tool
  set, audit with before-snapshots, and undo. No approval queue in v1; it
  remains a Phase 8.5 option.
- **No Edge Function, no service role, no new hosting.** All authorization is in
  Postgres RPCs; the MCP adapter is a thin local client.

### Stages

| Stage | Deliverable | Gate |
| --- | --- | --- |
| 8.0 | ADR + SPEC/PLAN/AGENTS/DEPLOY updates; verify the installed VS Code Copilot MCP config and secret path | Owner sign-off |
| 8.1 | Token foundation: migration `0016_api_tokens.sql` (tokens, usage, audit, `api_authenticate`), management RPCs, Settings → External access | pgTAP: hashing, per-account creation and isolation, expiry, revoke, scope, no direct table access; Vitest for the UI |
| 8.2 | Read interface: read tool RPCs, `mcp/` stdio server with the official SDK, single-file build, MCP Inspector smoke | Read-only Copilot session over the real vault on a second device (owner-side); invalid/revoked token fails |
| 8.3 | Write interface: write tool RPCs, Markdown sanitization, version checks, dry-run, batch results, audit | create/update/move/tag/rename; stale version and read-only token refused; full owner/editor/reader/stranger matrix |
| 8.4 | Safety polish: audit viewer + undo, daily caps, per-device token names, bundled server and setup docs, VS Code acceptance, deploy | Full gates + owner acceptance in VS Code |
| 8.5 | Per-account external access: remove the single-owner gate, drop `is_owner`, scope every management RPC to `auth.uid()` | pgTAP: two accounts manage only their own tokens and audit rows; anon refused |
| 8.6 (optional) | Remote HTTP transport, OAuth, approval queue, per-notebook token scope, pin/archive, attachment access, semantic search | Separate decision |

### Tests first

- pgTAP for every token lifecycle rule and every `api_*` RPC: missing, invalid,
  expired, revoked, `read` on a write, owner vs partner vs stranger, owned vs
  shared, structural write on a shared note, batch arrays with mixed
  permissions, stale version, empty create, and direct calls without a token.
- pgTAP for `api_authenticate` being unreachable from `anon`/`authenticated`,
  and for `api_tokens` having no direct API grants.
- Vitest for token formatting, the Settings card state, MCP tool schemas, the
  MCP handler with the official client over `InMemoryTransport`, Markdown
  sanitization, and PostgREST error mapping.
- Manual: MCP Inspector, then VS Code Copilot read-only, then read/write, then
  revoke/expiry.

### Definition of done

- The owner can create/revoke a read token and a write token from Settings;
  only hashes are stored; the partner cannot create tokens.
- The local server runs from a single bundled file on two devices, with no
  `npm install` on either, and Copilot lists/searches/reads the real vault.
- Write tools create/update/move/tag/rename with version checks; stale,
  read-only, revoked, and expired tokens fail clearly; no sharing or
  destructive tool exists.
- Every call is audited; content updates are undoable while unchanged; no note
  bodies appear in logs.
- The guard test proves no service role in `mcp/` or the browser.
- Database migration first, frontend second; the existing app gates stay green.

### Progress (2026-11-12): 8.0 done

- Wrote `docs/adr/0001-external-access-mcp.md` with the context, the five
  options considered (in-app gateway, remote HTTP MCP, local stdio + PAT,
  local mirror, approval queue), the trade-offs, and the security invariants.
- Updated `docs/SPEC.md` (section 6.12, data model, permission matrix, security,
  post-v1 definition of done), `docs/PLAN.md` (this section), `AGENTS.md`
  (guardrails and conventions), and `docs/DEPLOY.md` (no new hosting; migration
  order and token handling).
- Verified the installed client: VS Code 1.143.0. The current Copilot harness
  reads the portable `mcpServers` format from workspace-root `.mcp.json` or
  `~/.copilot/mcp-config.json`; it does **not** use `.vscode/mcp.json`/`inputs`
  (that is the deprecated Local harness, removed February 2027) and does not
  support input prompts or SecretStorage. The token is therefore a
  `${FOLIO_TOKEN}` environment reference on the host; the config file holds only
  the reference. The Copilot extension was not installed on this machine, so
  the Copilot session remains an owner-side acceptance step.
- No runtime code, no migrations, no tests. Next: 8.1, failing pgTAP first.

### Progress (2026-11-12): 8.1 done

- Migration `0016_api_tokens.sql`: `profiles.is_owner` with a first-sign-up
  trigger and a one-owner unique index; `api_tokens` (SHA-256 hash, prefix,
  scope, expiry, revocation, last used), `api_usage` (daily call counts) and
  `api_audit` (metadata plus before-snapshot, ready for 8.3);
  `can_manage_api_tokens`, `create_api_token`, `list_api_tokens`,
  `revoke_api_token`, and the internal `api_authenticate` gate. Grants are
  explicit per 0014; the token/usage/audit tables have no API grants, and
  `api_authenticate` is revoked from every API role.
- Frontend: `src/lib/apiTokens.ts` (name/expiry/status/scope helpers),
  `src/db/apiTokens.ts` (RPC mapping), `src/hooks/useApiTokens.ts` (load,
  create, revoke, show-once state), and
  `src/components/ExternalAccessPanel.tsx` (list, create dialog, raw-token
  copy-once view, confirm + revoke). Settings shows the card only when
  `can_manage_api_tokens()` is true.
- Gates: pgTAP **340** (59 new in `api_tokens_test.sql`), Vitest **843 / 100
  files** (31 new across helpers, data layer, hook and panel), typecheck,
  build. A clean `db reset` applied 0001–0016 and the full pgTAP suite passed.
- Browser acceptance (local Supabase, `owner@folio.local` created through the
  local admin API): the owner card rendered; a 30-day read token ("Desktop")
  was created; the raw token was shown once; the database stored a 64-character
  SHA-256 hash (`token_hash = encode(digest(raw),'hex')` true, `token_hash =
  raw` false); the list showed the prefix, "Read only", "Never used", "0 calls
  today" and the expiry; revoke used the styled confirm, flipped to REVOKED,
  disabled the button, and `api_authenticate('read')` rejected the revoked
  token with `42501`. Console clean; the local token row was deleted afterwards.
- Owed: the partner browser check (the partner's Settings hides the card;
  covered by the hook/panel tests and the pgTAP non-owner assertions, not
  browser-run), phone width, and a real external client (8.2).
- The clean `db reset` cleared the local accounts; recreate
  `owner@folio.local`/`partner@folio.local` before the next browser run.

### Progress (2026-11-12): 8.2 done

- Migration `0017_api_read_tools.sql`: six security-definer read RPCs —
  `api_search_notes`, `api_get_note`, `api_list_notes`, `api_list_notebooks`,
  `api_list_tags`, `api_get_vault_overview`. Each calls `api_authenticate`,
  sets the request claims to the token's account, and filters explicitly with
  `can_read_note` / `can_read_notebook`; no function accepts an owner id.
  Search uses FTS with the app's short-term `ilike` fallback; archived notes
  are excluded by default and trashed notes never appear; a shared note whose
  notebook is not readable hides the notebook name; tags are owner-only;
  attachments are metadata only. Grants are anon-only; `authenticated` is
  revoked.
- `mcp/` local stdio server: `env.ts` (URL/key/token validation), `api.ts`
  (PostgREST client with the `x-folio-token` header and friendly error
  mapping), `server.ts` (six read tools with zod schemas and `readOnlyHint`),
  `index.ts` (stdio entry point). `npm run build:mcp` bundles a single 1.9 MB
  `mcp/dist/folio-mcp.mjs` with esbuild; there is no runtime `npm install`.
  (8.3 switched the build to `.cjs` at 3.0 MB because `sanitize-html` needs
  CommonJS.)
  The MCP tests run in a separate Node Vitest project; source guards scan for
  `console.log` and `service_role`.
- Shared fix: `src/lib/markdown.ts` creates the browser `DOMParser` lazily and
  the task-item rule is duck-typed, so `htmlToMarkdown` imports and runs in
  Node for `get_note`.
- Gates: pgTAP **407** (67 new in `api_read_tools_test.sql`), Vitest **843 app
  / 100 files + 27 MCP / 5 files**, typecheck, app build, MCP build. A clean
  `db reset` applied 0001–0017 and the full pgTAP suite passed.
- End-to-end smoke: the bundled server was spawned over stdio by the official
  MCP client against local Supabase; it listed all six tools, searched a note,
  returned Markdown for `get_note`, listed the notebook tree and the overview.
  The temporary token/note/notebook were deleted afterwards. The bundle
  contains no `service_role`; the production dependency audit is clean.
- Owed: a real VS Code Copilot session (the extension is not installed on this
  machine), phone width, a clean-folder copy of the bundle, and the 8.1 partner
  browser check. The local reset cleared the accounts again.

### Progress (2026-11-15): 8.3 done

- Migration `0018_api_write_tools.sql`: seven security-definer write RPCs —
  `api_create_note`, `api_update_note` (expected version),
  `api_move_notes`, `api_add_tags`, `api_remove_tags`,
  `api_create_notebook`, `api_rename_notebook` — plus internal helpers for
  audit rows, tag upsert and owned-note checks. Content edits follow the
  account's edit permission; moves, tags and notebooks are owner-only.
  Updates go through `save_note`; every successful call is audited, and
  updates keep a before snapshot. There are no sharing, trash, permanent
  delete, attachment deletion or pin/archive tools. Grants are anon-only;
  internal helpers are revoked from every API role.
- MCP write tools: `create_note`, `update_note` (replace/append/prepend),
  `move_notes`, `add_tags`, `remove_tags`, `create_notebook` and
  `rename_notebook`, with zod schemas and `readOnlyHint: false`. Markdown is
  converted with the shared task-list converter and sanitized with a
  `sanitize-html` allowlist mirroring `src/lib/sanitize.ts`; linkedom supplies
  the Node DOM. `update_note` re-reads the current note for append/prepend and
  requires the version read by the agent.
- Build fix found by the smoke: `sanitize-html` pulls CommonJS postcss with a
  dynamic `require("path")`, which an ESM bundle cannot run. `npm run build:mcp`
  now emits `mcp/dist/folio-mcp.cjs` (3.0 MB); the client config must point at
  the `.cjs` file.
- Gates: pgTAP **478** (71 new in `api_write_tools_test.sql`), Vitest **863 app
  / 103 files + 39 MCP / 5 files**, typecheck, app build, MCP build. A clean
  `db reset` applied 0001–0018 and the full pgTAP suite passed.
- Write smoke over stdio against local Supabase: created a notebook and a note
  from Markdown (task list preserved in `data-type`/`data-checked`), appended a
  paragraph (version 2), added a tag, moved the note to Unfiled, renamed the
  notebook, and read the note back as Markdown with the tasks and append. The
  audit had six `ok` rows, the update carried a before snapshot, and the
  temporary rows/token were deleted.
- Owed: a real VS Code Copilot session, a clean-folder copy of the `.cjs`
  bundle, phone width, and the 8.1 partner browser check. Hosted is untouched;
  no commit or deploy. The local reset cleared the accounts again.

### Progress (2026-11-16): 8.4 done and deployed

- Migration `0019_api_audit_tools.sql`: `list_api_audit` (owner-only; tool,
  note ids and titles, token name, time, `can_undo`; never the before body) and
  `undo_api_update` (owner-only; restores the previous title/body only while
  the note still matches the audited version; the undo is audited itself).
  Both are authenticated-only.
- Frontend: `src/lib/apiAudit.ts`, `src/db/apiAudit.ts`,
  `src/hooks/useApiAudit.ts` and `src/components/ExternalAuditPanel.tsx`;
  Settings now has a collapsible **Recent external changes** list with a
  confirm + Undo. The token rows show the 5,000-calls/day cap, and the new
  `docs/EXTERNAL-ACCESS.md` is the setup/security/troubleshooting guide.
- Gates: pgTAP **503** (25 new in `api_audit_test.sql`), Vitest **886 app /
  107 files + 39 MCP / 5 files**, typecheck, app build, MCP build. The local
  886 includes the parallel task-checkbox tests; the 8.4 commit alone is 882
  app tests. The clean-folder `.cjs` smoke copied the bundle to a temp folder
  with no `node_modules` and created/read a note through the official MCP
  client.
- Test-suite protection: `testTimeout: 15_000`, Testing Library
  `asyncUtilTimeout: 5_000` and `--maxWorkers=4`. The first full runs were
  starved by a parallel Vitest run and 5s timeouts; the final full suite is
  green.
- Deployed 2026-11-16 in the order the runbook requires. Commits `2e51935`
  (8.1–8.3) and `bc277c6` (8.4), pushed `fa8bb91..bc277c6`. Hosted migrations
  0016–0019 applied with `db push --remote` (dry run listed exactly the four
  files); local and remote both show 0001–0019. The owner flag went to the
  earliest profile (`db15597d-…`), hosted row counts were unchanged, and no
  tokens or audit rows existed after the push. The frontend was deployed from
  a clean worktree at `bc277c6` (`dpl_98CbgG1pSzVogJtqTaAkdVfX6Jfe`, target
  production, aliased `folio-ten-mauve.vercel.app`) so the uncommitted
  task-checkbox work did not ship; the served bundle carries the audit code,
  has no `service_role`, and keeps the CSP/deep-route behaviour.
- At 8.4 external access was single-owner by design: only the earliest profile
  saw Settings → External access, and the second account that owns `Work` could
  not mint tokens. That limitation was removed on 2026-11-25 (8.5 below): every
  account now manages its own tokens, and account isolation is the boundary.
- Remaining: the real VS Code Copilot session and the owner-side production
  token run, plus the standing Phase 7 evidence list.

### Progress (2026-11-25): 8.5 per-account external access done and deployed

- Owner ask: external access was available to one account only; make it
  available to every account, after a security audit and deployed live.
- Security audit before the change: hosted advisors returned the 31 known
  accepts (13 deliberate token-gated `anon` tool RPCs, 16 authenticated
  definer functions, the notebooks permissive-policy performance note, the
  dashboard-only leaked-password toggle). No `service_role`, `console.log`,
  real `folio_pat_` token or token in browser storage in tracked files;
  `.mcp.json` is untracked and ignored.
- Migration `0021_api_tokens_all_accounts.sql`: replaces the six management
  RPCs (`can_manage_api_tokens`, `create_api_token`, `list_api_tokens`,
  `revoke_api_token`, `list_api_audit`, `undo_api_update`) with
  `auth.uid()`-scoped versions, keeps explicit authenticated-only grants, and
  drops `profiles.is_owner` with its first-profile trigger and unique index.
  The tool RPCs and `api_authenticate` are unchanged: a token already saw
  exactly its account's owned plus shared data.
- Tests written first and red at the owner gate: `api_tokens_test.sql`
  (58 assertions; a second account creates and authenticates a token, lists
  only its own row, and a cross-account revoke returns false) and
  `api_audit_test.sql` (30 assertions; audit rows are per account, a partner
  edit on a shared note is invisible to the owner, and each account undoes
  only its own change).
- Frontend: only `database.types.ts` (flag removed) and two test names; the
  Settings card already keys on `can_manage_api_tokens`, which now returns
  true for every signed-in account.
- Docs: SPEC (FR-X1/X2, data model, RPC, definition of done), the ADR
  amendment, the per-account section in `EXTERNAL-ACCESS.md`, DEPLOY, PLAN.
- Gates: pgTAP **539 / 17 files**, Vitest **902 app / 109 files + 39 MCP /
  5 files**, typecheck, app build, MCP build.
- Local browser acceptance (two origins, owner and partner): both accounts saw
  Settings → External access; each created its own read token (raw value shown
  once, 74 characters, prefix stored) and each list showed only its own token
  after a reload. The notebook menu (right-click → Archive all notes → confirm)
  archived a parent plus child fixture with the toast "Archived 2 notes…", and
  unarchive restored them; both consoles were clean.
- Deployed 2026-11-25 in the required order. `dfe9efa` (notebook archive) was
  already on `main`; `91fc616` carries the per-account change, pushed
  `b7e088c..91fc616`. The hosted dry run listed exactly `0020` and `0021`; both
  applied and `migration list --remote` shows 0001–0021. Rolled-back hosted
  probes: the flag column and trigger are gone; the six management RPCs are
  authenticated-only and anon-refused; the second account created a token, listed
  only its own, could not see or revoke the owner's `DesktopP` token, and
  authenticated through its token; `set_notebook_archived` is
  authenticated-only and refused a foreign notebook; counts were unchanged
  (183 notes / 37 notebooks / 16 attachments). The frontend deployed from a
  clean worktree at `91fc616` (`dpl_Ah14z333JVzyDfp7dpL27G1F9Shb`, target
  production, aliased `folio-ten-mauve.vercel.app`). The served bundle carries
  `External access`, `can_manage_api_tokens`, `Archive all notes` and
  `set_notebook_archived`, has no `service_role`, and keeps the CSP/deep-route
  behaviour; the served NoteEditor chunk (51,196 bytes) does not carry the
  uncommitted reading-mode code. Advisors show the expected 32 warnings (the new
  one is the deliberate authenticated `set_notebook_archived`).
- Owed: a real VS Code Copilot run from the second account (its token was
  exercised locally and in rolled-back hosted probes), phone-width checks for the
  Settings card and the notebook menu, and the standing Phase 7 evidence list.

### Notes and risks

- The tool RPCs are deliberately `anon`-executable: the token header is the
  credential and every RPC validates it. This is the largest new SQL surface
  and the main pgTAP gate.
- A security-definer RPC bypasses RLS, so every query must filter explicitly
  with the ownership/share helpers; the tests must prove it.
- The MCP config format and secret path were verified against VS Code 1.143:
  native `mcpServers` (workspace-root `.mcp.json` or
  `~/.copilot/mcp-config.json`) plus a `${FOLIO_TOKEN}` environment reference.
  Do not use `.vscode/mcp.json`/`inputs`: that is the deprecated Local harness
  and its `${input:...}` configurations are rejected by the Copilot harness.
- Prompt injection from note content remains a residual risk; read-only tokens
  are the default, write tokens are opt-in, and no destructive tools exist.
- Node is required on each device; the single-file bundle removes `npm install`
  but not Node. A compiled binary is a later option.

### Notebook bulk archive (2026-11-20)

Owner ask: "add possibility to archive full notebooks." Decisions taken before
code: this is the bulk form of the existing note archive, not a new notebook
state. One action archives (or unarchives) every active note in the notebook
and its whole subtree; the notebook stays in the sidebar, and unarchive is
always available. The action lives in Manage notebooks and in the notebook's
sidebar menu (right-click / long-press), mirroring note cards. Sub-notebooks
are included, matching notebook sharing.

Database (`0020_notebook_bulk_archive.sql`): `set_notebook_archived(
p_notebook_id, p_archived)` is security-definer and owner-only. It walks the
notebook subtree with a recursive CTE and updates only non-trashed notes whose
flag differs, returning the changed count. Trash, other notebooks and other
owners are never touched. Grants are explicit per 0014: authenticated only,
anon revoked. `notebook_archive_test.sql` adds 32 assertions (subtree coverage,
trash exclusion, idempotency, unarchive, shared recipients/stranger/anon
refusals, grant pinning).

Frontend: `setNotebookArchived` in the data layer; `useNotebookArchive` owns the
confirm copy, RPC call, count toast and refresh; `NotebookDialog` gains Archive
notes / Unarchive notes per owned row; `NotebookRow` + `NotebookTree` open the
shared action menu on right-click or long-press for owned rows only. `NoteActionMenu` became
the generic `ActionMenu` (same positioning, focus, Escape and outside-click
behaviour) so note cards and notebook rows share one implementation; the CSS
classes are now `action-menu` / `action-menu-item`.

Gates: pgTAP **535** (32 new), Vitest **902 app / 109 files + 39 MCP / 5
files**, typecheck, build. Browser acceptance on local Supabase: right-click
Work showed the four-action menu; Archive all notes confirmed "Archive every
active note in “Work” and its sub-notebooks?"; the toast read "Archived 3 notes
in “Work”."; the database flagged root/child/grandchild and left Personal and
the trashed note alone; Archived listed the three notes; Unarchive notes in
Manage notebooks restored them with "Unarchived 3 notes in “Work”." and the
Archived view emptied. Shared rows get no menu (unit-tested); pgTAP proves
recipients cannot call the RPC.

Environment note for the next session: Docker Desktop's Hyper-V VM failed to
start with its 4096 MB setting on this machine; lowering `MemoryMiB` to 3072
let it boot. Windows has excluded the 54249–54348 TCP range, which contains
Supabase's default 5432x ports, so local acceptance used temporary 5532x ports
in `supabase/config.toml`; the file was restored to its committed values after
the run. Nothing was committed or deployed.

### Notebook UI redesign around the + button (2026-12-01)

Owner report: the notebook surfaces around the sidebar **+** were "cluttered
and broken". The `+` opened a Manage notebooks dialog mixing create, share,
rename, archive and delete with a parent picker. Decisions taken before code:
`+` creates a top-level notebook only; every owned row gets a keyboard-reachable
⋯ menu with New sub-notebook…, Rename…, Move to…, Share…, Archive or restore…
and Delete notebook…; each action opens one focused dialog; right-click and
long-press stay as shortcuts; shared rows get no owner menu. Move uses a
destination picker that excludes the notebook and its descendants and asks for
confirmation; the delete dialog is itself the confirmation (Cancel focused,
notes move to Unfiled, child notebooks become top-level); the archive dialog
offers both Archive active notes and Restore archived notes and states that
only the subtree's notes are affected. Drag-to-reorder and nesting are
unchanged, so sibling order stays pointer-only while Move to… now gives
keyboard and screen-reader users a nesting route.

Frontend only, no SQL or migration. `NotebookDialog` was rewritten as the one
dialog per action; `AppShell` owns the `+`, the row menu host, closing the
mobile drawer before a dialog opens, expanding a collapsed destination after
create/move, and clearing the selected notebook after deletion; `NotebookRow`
adds the ⋯ trigger (`aria-haspopup`, `aria-expanded`) and keeps right-click /
long-press; `NotebookTree` passes the open-menu id; `ShareDialog` accepts a
notebook target name and moves initial focus to the email field; `Modal` gained
optional focus management (initial focus, Tab trap, topmost-dialog Escape
guard, focus restoration) without changing its default behaviour for note
dialogs. `useNotebookArchive` and its test were deleted; archive handling lives
in `NotebookDialog`. The ⋯ trigger is visible on row hover/focus, and always
visible on coarse pointers and below 860px.

Gates: **915 app tests / 110 files + 39 MCP / 5 files**, typecheck, build.
Tests were written first and red at each layer; `Modal.test.tsx` is new.
Browser acceptance used a temporary in-memory harness because Docker Desktop's
Hyper-V VM could not start (the machine had ~2.7 GB free, below the 3072 MB
minimum): desktop flows verified `+` create, sub-notebook under a collapsed
parent (auto-expanded), rename with the current name selected, move out and
back (self and descendants excluded), archive toast with the notebook name,
share opening on the notebook with the email field focused, delete cancelled
and then confirmed, Tab wrapping inside the dialog, Escape closing only the
topmost dialog, and focus returning to the ⋯ trigger. A 386×840 iframe
verified the drawer, always-visible triggers, an in-viewport menu, the drawer
closing behind a full-width bottom-sheet dialog, and no horizontal overflow.
Harness files were removed afterwards.

Not run: the same flow against local Supabase with two accounts (Docker
unavailable), long-press on a real touch device, and the installed PWA. One
known nit: on phone width, closing a dialog that was opened from the drawer
leaves focus on the page body, because the trigger sits in the now
`visibility: hidden` drawer; the desktop path returns focus correctly.

**Shipped 2026-12-01**: committed `dd83262` and pushed, then deployed from a
clean worktree at that commit (the shared tree held the parallel
EditorToolbar/TableDialog work) → READY, `target production`, aliased
`folio-ten-mauve.vercel.app` (`dpl_GfkNWpxrgTuqdNGvvK9cxJ1VSsMV`). The served
bundle carries the menu labels, the row trigger and its CSS, has no
`table-form` (the parallel work did not ship), no `service_role`, and keeps
CSP, no-cache and the deep route intact.

### List deletion and indentation (2026-12-19)

- Backspace on an empty middle item used to lift it into a paragraph, splitting the list and restarting numbering. Delete could merge the next task into the empty item and lose its checked state. The editor now removes the empty row and keeps the remaining items in the same list. Bullets, numbers, and checkboxes use the same text indent at each nesting level in the editor and conflict review.
- The clean release checkout passed 921 app tests across 110 files, 39 MCP tests across five files, typecheck, and both builds. Regression tests cover bullet and numbered list deletion, caret placement, and checked-state preservation in a nested checklist. A local Chrome fixture at 1,000 px and 390 px content widths verified middle-row deletion, matching indentation in edit mode, reading mode, and conflict review, and wrapping without horizontal overflow. Physical phone and installed-PWA acceptance remain open.
- Commit `2c7326f` was pushed to `origin/main` and deployed on 2026-12-19 from a clean checkout. The frontend release required no database migrations. Vercel marked deployment `dpl_8PEzTVWLwKfuBgArTWdjk7niYiHF` Ready and assigned the [production alias](https://folio-ten-mauve.vercel.app). [Deployment details](https://vercel.com/jose-henriques-projects-nest/folio/8PEzTVWLwKfuBgArTWdjk7niYiHF).
- The production alias served the updated editor and the exact stylesheet from the tested build. The service worker precached the updated editor chunk. `/settings/anything` returned the app shell, hashed assets were immutable, and the HTML and service worker retained `no-cache`. CSP, HSTS, `nosniff`, and `noindex` were present on the app shell.

---

### Phase 7 acceptance still open (2026-12-19)

Markdown paste is implemented. Clear Markdown in plain-text clipboard data formats on paste outside code blocks. The editor toolbar's Paste as Markdown action accepts snippets through a text field. A 390×844 Chromium run exercised the touch action, formatted insertion, Undo, rich-text paste, and clipboard image delivery to the attachment handler.

- Run the production smoke test with both accounts. Verify sign-in, read and edit shares, revocation, conflict handling, and reading-mode checkboxes for editable versus read-only notes. Verify the supported single-note and vault exports with attachments and the JSON backup.
- On real iOS and Android devices, install and reopen the PWA. Verify safe areas, keyboard-open scrolling, toolbar and attachment behavior, table insertion and row controls, and notebook long-press and dialog focus. The notebook drawer's dialog-close focus issue remains open on phones.
- Finish the accessibility pass at phone, tablet, and desktop widths. Check keyboard navigation, focus visibility and return, labels, AA contrast, and reduced motion.
- Repeat the release-candidate load check with the local-only 5,000-note seed. Phase 3 measured 227 ms end-to-end search and 57 ms warm note opening. Record the current results and check the v1 performance targets.
- Re-run local Supabase acceptance for the late notebook and reading-mode checkbox changes once Docker is available. Record the resulting evidence in the v1 checklist.

## 11. Test strategy

| Level | Tool | Scope |
| --- | --- | --- |
| Unit | Vitest | Pure logic, state machines, query builders, import/export transforms, validation |
| Database access | pgTAP via `npx supabase test db` | RLS matrix, RPC behavior, triggers, constraints, search |
| Integration | Supabase JS against local stack | Storage signed URLs, realtime subscription behavior where useful |
| MCP adapter | Vitest + MCP SDK `InMemoryTransport` | Tool schemas, handler behavior, error mapping, token formatting |
| End-to-end | Optional Playwright | Sign in, create/edit, share, partner edit; only if it stays stable |
| Manual | Two browsers + one phone | Sharing, conflict banner, PWA install, mobile editing, export download |

Rules:

- Tests never run against the hosted database or production data.
- Seed data is local-only and generated by a script; the real Joplin export is never committed.
- Every bug fix starts with a failing test when practical.
- Access-control tests are mandatory and are not replaced by UI tests.
- External access is proven by pgTAP against every `api_*` RPC; a successful MCP client call is not a permission test.

---

## 12. Deployment runbook

1. **Create the Supabase project** (owner action). Prefer a separate project from ExpenseTracker. Record the project URL and publishable key in a private env file only.
2. **Configure auth:** Google provider credentials, redirect URLs for localhost and the production domain, magic-link email template, site URL.
3. **Add the guarded migration script** (`scripts/apply-migration.ps1` pattern): one file, one transaction, refuses non-migration paths, reads `supabase/.env.prod.local`, never prints passwords.
4. **Validate locally:** `npx supabase start`, `npx supabase db reset`, `npx supabase test db`, `npm run test`, `npm run typecheck`, `npm run build`.
5. **Apply hosted migrations** in numeric order with the guarded script. The database goes live before the frontend.
6. **Deploy the frontend:** `npm run deploy` (`vercel --prod`). Keep the Vercel Git integration disconnected.
7. **Verify:** fetch the production asset containing the build marker; complete the two-account smoke test; install the PWA on a phone.
8. **Record** the deployment in private notes. Do not add the live URL, project ref, keys, or team slug to public docs.
9. **External access (Phase 8):** apply the token/tool migrations before the Settings UI. There is no Edge Function and no new Vercel environment variable; the MCP server is local and never deployed. Tokens are created in Settings and supplied to the server through a host environment variable.

Rollback:

- Frontend: promote the previous Vercel deployment.
- Database: migrations are forward-only. Write and test a corrective migration locally, then apply it; never hand-edit hosted data for schema rollback.

Never run the app's destructive RPCs or bulk imports against the hosted database.

---

## 13. Risks and mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Joplin Markdown export loses notebook/tag hierarchy | Migration incomplete | Test with the real export early in Phase 6; per-notebook export instructions or a JEX parser fallback |
| HTML → Markdown export loses formatting | Lock-in worry | Fixture tests; always export HTML and JSON alongside Markdown; document limitations |
| TipTap is awkward on mobile keyboards | Core UX failure | Test on real phones during Phase 3, not only Phase 7; keep the toolbar compact and sticky |
| Conflict UX is confusing | Data loss or frustration | Version-checked saves, banner with explicit choices, no silent overwrite, tests for each state |
| Large exports exhaust browser memory | Export failure | Batch downloads, progress/cancel, stream where possible; server-side export later if needed |
| Supabase Free storage fills up | Upload failures | Show usage, document limits, plan Pro or external storage before it becomes urgent |
| Magic-link email rate limits | Login friction | Google OAuth as primary path; custom SMTP only if needed |
| Open signup abuse | Noise, account lookup exposure | RLS isolation; invite-only signup can replace open signup later |
| Scope creep toward Notion | Delays, complexity | Non-goals in the spec; require an explicit decision to expand scope |
| Security regression in sharing | Private notes exposed | pgTAP access matrix is a release gate; review every new policy |
| PAT leakage | Account-wide read/write | Hash at rest, show once, expiry, per-device revoke, read-only default, audit |
| Prompt injection in a note triggers writes | Unwanted changes | No destructive tools, version checks, read-only tokens by default, write tokens opt-in, audit/undo, client tool approval |
| Security-definer tool RPC bypasses RLS | Cross-account leak | Explicit ownership/share filters in every RPC; pgTAP matrix per tool |
| MCP client config drift | Connection fails | Verify against the installed VS Code in 8.1; MCP Inspector smoke; stdio is the fallback |
| Node missing on a device | Cannot connect | Single-file bundle removes npm install; compiled binary later; remote transport optional |
| Mistake in hosted configuration | Downtime or exposure | Runbook checklist; verify migrations and auth redirects before the frontend deploy |

---

## 14. Open items blocking or shaping phases

| Item | Needed by | Default if not answered |
| --- | --- | --- |
| Final name | Phase 7 deploy | "Folio" |
| Google OAuth credentials | Phase 1 completion / Phase 7 | Magic-link-only until supplied |
| Separate Supabase project | Phase 7 (local works before) | Separate project |
| Real Joplin Markdown export | Phase 6 | Build against a sanitized fixture; validate later |
| English-only UI vs i18n | Phase 1 | English-only, strings centralized |
| Attachment limit and storage budget | Phase 5 | 20 MB per file, Supabase Free limits |
| Restore-from-backup priority | After v1 | Not in v1; format documented |
| Remote MCP transport / OAuth | Phase 8.5 | Local stdio only |
| Approval queue for external writes | Phase 8.5 | Direct writes with audit/undo |
| Per-notebook token scope | Phase 8.5 | Account-wide visibility |

---

## 15. Handoff convention

When a session ends mid-phase:

- Update the status table and any completed checklist items here.
- Update `AGENTS.md` status and open items.
- Leave a short handoff note covering: what changed, what is green, what is red, the next concrete action, and any environment setup needed.
- Do not leave uncommitted secrets, scratch SQL, or experimental files in the tree.
