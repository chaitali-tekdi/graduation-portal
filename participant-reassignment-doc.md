# Participant Reassignment — Feature, Architecture, PR Review & Test Report

Task #267921 / #26792 · Reviewed 2026-12-09, re-verified and updated 2026-12-10 · Branches: frontend `2dec-participant-reassign`, utility `2dec-utility`, project `25nov-project`, samiksha `25nov-samiksha`

| # | Repo | PR | Head commit | Files |
|---|------|----|-------------|-------|
| 1 | `tekdi/graduation-portal` (Frontend) | #564 | `d9461fcb` | 18 |
| 2 | `tekdi/brac-utility-service` | #5 | `94e74cb` (+ comment-only edit in `src/routes/index.js`, uncommitted) | 12 |
| 3 | `tekdi/brac-elevate-project-service` | #106 | `5a36e233` | 9 |
| 4 | `tekdi/brac-elevate-samiksha-service` | #17 | `d1a217ab` | 4 |

Total: **43 changed files**, all covered in section 5. The local checkouts were confirmed to be at exactly the PR head commits (`git ls-remote refs/pull/N/head` equals local `HEAD`). File lists come from the PR's own commits (diff against the last upstream commit), because the default branches have moved on.

---

## 1. Honest summary (read this first)

**What I verified by running it** (real MongoDB `qa-project` / `qa-samiksha`, real PostgreSQL `brac_utility_local`, real Kafka, the real running Utility, Project, Samiksha, User, Entity and Interface services):

- LC1 → LC2 reassignment through Kafka → Utility consumer → Project service → Samiksha service → log rows. It works, including partial success, duplicates, concurrency, the HTTP 202 path and a round trip back.
- Status is preserved. Excluded statuses are rejected. Participants appear under the target LC only after the move. `reassignHistory` is persisted and returned as a separate key next to `hierarchy`, with correct values, and it survives repeated reads.
- Samiksha observations and submissions owned by the source coach change owner to the target coach; records of anyone else are left alone.

**One real bug found and fixed** (section 9): `reassignHistory` was returned as `null` for every participant when the entities API is called with `programExternalId`. The data was stored correctly; the lookup used the wrong filter. The fix is a 3-line change in project-service, **not committed or pushed** — it is a working-tree change for you to review.

**What I could not do** (section 10): I had no login for the portal or the user service, and I did not forge a token. So I did **not** click through the portal UI, and I did not send a real user token through `POST /brac-utility/v1/reassignment/start`. I ran the real controller code with only the "who is the caller" lookup stubbed, and checked the unauthenticated paths over HTTP. The authenticated happy path through the real token check and the browser flows are **not tested**. You said you would supply credentials, but none arrived with the answer.

**Re-verified on 2026-12-10** after the field renames (`source_id` / `user_id` / `sourceId` / `targetId` / `userId`) and the Samiksha review fixes (`entityType` taken from the request, logic moved into the existing helper, only `sourceId`'s records handed over): a real participant move was run through Kafka → Utility → Project → Samiksha and every MongoDB / PostgreSQL record that mentions the participant was compared before and after (section 8.1). The Samiksha scenarios that real data cannot show (clone, renumbering, supervisor- and support-provider-owned records) were run through the real HTTP endpoint on a scratch copy of the data (section 8.1, table C). Result: all passed; nothing is transferred except what section 8.1 lists.

Everything else I found but did not change is listed in section 9.2 as risks/observations.

---

## 2. Feature introduction and business flow

**Purpose.** A Supervisor or Admin can move participants from one Linkage Champion (LC, the "coach", role `org_admin`) to another LC. After the move the participant belongs to the new LC for everything: lists, hierarchy (the new LC's supervisor now sees them), progress roll-ups, IDP edits, and Samiksha observations/submissions.

**Roles.** Admin (`admin`) can use any LC. Supervisor (`tenant_admin`) can only move participants between LCs mapped to them (enforced in the UI by listing only their LCs, and in the backend independently).

**Business rules (as implemented):**

1. Source LC and target LC must differ.
2. Target must be an LC (`org_admin`) of the tenant.
3. The participant's **real status is kept** (e.g. `NOT_ONBOARDED`, `IN_PROGRESS`, `ONBOARDED`); it is never rewritten to `REASSIGNED`. The participant is simply removed from the source LC's `entities` and added to the target LC's.
4. Not reassignable: `DROPPED_OUT`/`DROPOUT`, `NOT_ELIGIBLE`/`INELIGIBLE`, `INACTIVE`/`DEACTIVATED` (entity status, participant status or account status), a user the user service cannot verify, and a participant with a **pending dropout request**.
5. A participant already with the target LC is rejected as "already assigned" (the UI shows it as skipped, not as an error).
6. A request can contain many participants and many source LCs; it is one `batchId`.
7. Each participant succeeds or fails independently; a failing step rolls back only that participant.

**User flow (portal).** Assign Users → **Participant Reassign** tab → Step 1: filter (province, site, current LC, search) and tick participants (or use the row's quick **Reassign**) → Step 2: choose destination LC and reason (custom reason max 100 chars) → confirm modal → toast (success / partial / failed / still processing).

---

## 3. Architecture and workflow

```
Portal (graduation-portal)
  AssignUsers → ParticipantReassign (Step 1 table, Step 2 DestinationPolicy, confirm modal)
        │ POST {prefix}/brac-utility/v1/reassignment/start   (x-auth-token = user token)
        ▼
Interface service (:3567)  /brac-utility/*  ──forward unchanged──►  Utility service (:4005)
                                                                      │ controller: authorize (user service GET /v1/user/read),
                                                                      │ role gate (admin | tenant_admin), validation
                                                                      │ reassignmentService.start():
                                                                      │   1. INSERT reassignment_logs rows (INITIATED), one per participant
                                                                      │   2. publish PARTICIPANT_REASSIGNMENT_REQUESTED  ──► Kafka topic brac.participant.reassignment
                                                                      │   3. waitForBatch(): poll log rows up to REASSIGNMENT_WAIT_MS (20 s)
                                                                      ▼
                                      Utility Kafka consumer (same process, configs/kafka.js) → reassignmentService.handleEvent()
                                           per source LC: POST /project/v1/programUsers/reassign  (internal-access-token)
                                                       │  Project service moves entity entries, rewrites hierarchy,
                                                       │  writes reassignHistory, recalculates overview.assigned of both LCs
                                                       ▼ returns { moved[], failed[{userId,reason}], entityIds{} }
                                           per moved participant: POST /survey/v1/observationSubmissions/reassignSubmissionCreator
                                                       │  Samiksha re-owns observations + submissions (createdBy, observationInformation.createdBy)
                                           rows → SUCCESS / FAILED (+ error); publish PARTICIPANT_REASSIGNMENT_COMPLETED
        ◄── 200 REASSIGNMENT_COMPLETED / 200 …PARTIALLY_COMPLETED / 409 REASSIGNMENT_FAILED / 202 REASSIGNMENT_QUEUED
```

**Why Kafka?** The API call only records intent and queues an event. The consumer does the move, so the request does not depend on a long chain of synchronous calls. The API still waits up to 20 s and normally answers with the final result (observed: 4 participants in 0.5 s). If the consumer is slower, the API answers `202` and the UI says "still processing".

**Kafka at-least-once safety.** `handleEvent` only processes rows still `INITIATED`, so a redelivered event is a no-op (`nothing pending for this batch`). A malformed event (bad `batchId`/`tenantCode`) is skipped rather than thrown, so it is not redelivered forever.

**Environment (utility):** `USER_SERVICE_URL`, `SAMIKSHA_SERVICE_URL`, `REASSIGNMENT_KAFKA_TOPIC` (default `brac.participant.reassignment`; always subscribed even if missing from `KAFKA_TOPICS`), `REASSIGNMENT_WAIT_MS`, `GLOBAL_LC_PROGRAM_ID`, `INTERNAL_ACCESS_TOKEN`.

**Dependency outside these four PRs:** the portal calls `/brac-utility/...` on the Interface service. That proxy exists only in a fifth change (`chaitali-tekdi/interface-service`, branch `25nov-interface`, commit `97a43b0`, main files `src/app.js` and `src/configs/requiredEnvs.json`; the commit also touches `.env.sample`, `package.json`, `utils/patternMatcher.js` and deletes the three `configs/routesConfigs/*.json` files, which I did not review). It must be deployed together with these PRs or the portal call returns 404.

---

## 4. Database collections and fields

### 4.1 MongoDB `qa-project` → collection `programUsers` (Project service)

One document per user per program (`programId` = `GLOBAL_LC_PROGRAM_ID`, tenant `brac`). Two kinds of documents:

- **An LC's document** — `entities[]` lists its participants. Each entry: `userId`, `name`, `entityId` (the participant's entity id, used by Samiksha), `status`, `metaInformation`, project/progress fields.
- **A participant's own document** — `status`, `hierarchy[]` (`level 0` = current LC, `level 1…` = that LC's supervisor chain), and **`reassignHistory`**.

What a reassignment changes, per participant:

| Where | Change |
|---|---|
| Source LC doc `entities` | entry **removed** (`$pull`, atomic claim; this is what makes concurrent requests safe) |
| Target LC doc `entities` | the **same entry** (real status kept) is `$push`ed; if the target holds only an old legacy `REASSIGNED` entry for that participant it is overwritten instead (no duplicate) |
| Participant doc `hierarchy` | `[ {level 0: target LC}, …target LC's own chain shifted +1 ]`. If the target LC has no chain, the participant's existing upper levels are kept |
| Participant doc `reassignHistory` | `{ sourceLC, targetedLC, reassignedAt }` (see 4.3) |
| Both LC docs `overview` | recalculated (`assigned`, `inprogress`, …); `total` ignores any `REASSIGNED` entries |
| Target LC doc (if missing) | created empty, copying the source LC's supervisor chain; refused for supervisors (they may only use LCs already mapped to them) |

`status: 'REASSIGNED'` still exists in the schema and validators, but **new code never writes it**. Existing legacy `REASSIGNED` entries are tolerated: hidden from lists, skipped by `updateEntity`, and reused ("revived") if the participant comes back.

### 4.2 PostgreSQL `brac_utility_local` → table `reassignment_logs` (Utility service)

One row per participant per request. Columns: `id`, `batch_id` (UUID, shared by one request), `tenant_code`, `source_id` (source LC), `target_id`, `user_id`, `event_type` (`PARTICIPANT_REASSIGNMENT`), `status` (`INITIATED` → `SUCCESS` | `FAILED`, CHECK constraint), `reason` (≤100), `error` (text), `created_by`, `updated_by`, `meta` (JSONB, e.g. `{"callerRoles":["admin"]}`), `created_at`, `updated_at`. Constraints: `source_id <> target_id`. Indexes: batch, (tenant, `user_id`, created), (tenant, `source_id`), (tenant, `target_id`), (status, created) (the index names `…_participant_idx` / `…_original_idx` kept their old names; they cover the renamed columns). `target_id` was deliberately not renamed.

**Why the create migration is required (verified 2026-12-10).** It is the only thing that creates `reassignment_logs`: no other code or setup creates it (no `sequelize.sync()`, no SQL init, the Dockerfile just runs `node app.js`, the README names `npm run db:migrate` as the setup step), and `upstream/main` has no such table. On a fresh database with only the other migration (`create-sync-logs`) the tables are `sequelize_meta, sync_logs`, and the model fails with `relation "reassignment_logs" does not exist`. Removing the migration would therefore break every new environment. A fresh database now gets `source_id` / `user_id` directly from this migration.

**Existing databases.** A database that already ran the *earlier* version of this migration has the old column names (`original_id`, `participant_id`). Sequelize has recorded that migration as done, so editing the file cannot rename them, and no second migration was added (not wanted). Such a database needs a one-off `ALTER TABLE reassignment_logs RENAME COLUMN participant_id TO user_id;` and `… RENAME COLUMN original_id TO source_id;` (data is kept; the check constraint and indexes follow the renamed column), or the table can be dropped and re-created because it only holds log rows. This local dev DB was renamed that way (261 rows kept) while testing.

### 4.3 `reassignHistory` — where and how it is saved

- **Schema:** `models/programUsers.js` (project-service). `reassignHistory: { type: { sourceLC: String, targetedLC: String, reassignedAt: Date }, required: false }`. It is a **top-level sibling of `hierarchy`**, deliberately *not* inside a hierarchy entry (commit `47ca0ed9` moved it out).
- **Write:** `ProgramUsersHelper.reassignParticipants` (`module/programUsers/helper.js`), one atomic update on the **participant's own document**:
  `updateOne({_id: participant._id}, {$set: {hierarchy: buildHierarchy(old), reassignHistory: {sourceLC, targetedLC, reassignedAt: new Date()}, updatedAt}})`.
  Hierarchy and history are set in the same statement, so they cannot disagree.
- **It holds only the latest move.** Each new reassignment overwrites it (verified: after 3833 moved 5347→5348→…→5347 the stored value was `sourceLC 5348 → targetedLC 5347`). It is "last reassignment", not a list.
- **Read:** only the entities API (`GET /project/v1/programUsers/entities`, service `generics/services/programUsers.js`). For the page of entities being returned it runs one extra query (`userId $in …`, projection `userId, reassignHistory`) on the participants' own documents and merges it into each entity next to `hierarchy`:
  `{...entity, hierarchy, reassignHistory, userDetails, pendingChangeRequest}`.
- The portal does **not** read `reassignHistory` anywhere today (`grep reassignHistory src` returns nothing). It is available to API consumers only.

### 4.4 Why `reassignHistory` can be `null`, or absent

`null` is a deliberate value (`|| null`); a participant with no recorded move always gets `reassignHistory: null` in the entities API. Cases, in order of likelihood:

1. **The participant was never reassigned** by this code (verified: participant 3833 / 4148 before the move → `null`).
2. **The participant was moved by older code** (before this PR) — the old implementation did not write this field. Not backfilled.
3. **The API was called with `programExternalId` instead of `programId`.** *Bug, now fixed (section 9.1).* 842 of 849 participant documents have no `programExternalId`, so the old lookup found nothing and returned `null` for everyone, even though the data was stored.
4. **The entity has no `userId`** (a data anomaly: one such entry exists in LC 5347). The lookup is keyed by `userId`, so it can never match.
5. **The participant has no document of their own** in that program (nothing to read it from).
6. **The lookup itself failed.** It is intentionally best-effort: the error is only `console.error`'d (`[ReassignHistory Lookup Error]`) and the list is still returned with `null` everywhere. This hides real problems — check the project-service log if every row is `null` unexpectedly.
7. **It is not part of other endpoints.** `programUsers/search` (used by the portal's LC lists) does not return it. In those responses the key is *missing*, not `null`.

The field is **missing from the stored document** (not just null in the response) only for participants never reassigned or moved by old code.

**Staleness risk (code reading, not tested):** other flows that change a participant's `hierarchy` (e.g. Assign Users → Participant to Coach) do not touch `reassignHistory`, so it can describe a move that has since been superseded. Today in the local data, all 7 documents with a history have `targetedLC == hierarchy[0]` (no stale ones).

---

## 5. File-by-file explanation of all four PRs

### 5.1 PR #5 — Utility service (12 files)

| File | What / why / how it connects |
|---|---|
| `src/controllers/v1/reassignment.js` (new) | The public API `POST …/v1/reassignment/start`. `authorize()` takes `x-auth-token` (or `Authorization: Bearer`), resolves the caller from the user service, and allows only `admin` / `tenant_admin` (401 / 403 / 502). Accepts `{targetId, entityType, sourceId?, participants:[{userId, sourceId?}], reason?, meta?}` and the older `{sourceId, targetId, userIds[]}` shape. `entityType` is required and comes from the request (the portal sends its `ENTITY_TYPE.PARTICIPANT`); there is no default. Validates (400): required fields incl. `entityType`, `reason` string ≤100 (matches the DB column and the portal's `maxLength=100`), `meta` object. Calls `start()` then `waitForBatch()`. Maps the result: all failed → **409** `REASSIGNMENT_FAILED` (`data` = result, which the error handler emits as `result`); partial → 200 `REASSIGNMENT_PARTIALLY_COMPLETED`; success → 200 `REASSIGNMENT_COMPLETED`; still pending → **202** `REASSIGNMENT_QUEUED`. |
| `src/services/reassignmentService.js` (new) | The orchestration. `start()`: de-duplicates participants (first wins), rejects source==target, derives `supervisorId` for supervisor callers, **inserts the INITIATED log rows first** (so a crash leaves a trace), then publishes `PARTICIPANT_REASSIGNMENT_REQUESTED` (carries `entityType`) keyed by source LC; if Kafka is down it marks rows `FAILED` and answers 503. `handleEvent()`: reads the still-`INITIATED` rows (the rows, not the message, say what to move), groups by source LC, calls the project service once per source, then for each moved participant calls Samiksha with `{entityId, entityType, userId, sourceId, targetId}` (`entityType` read from the event; failure logged, does not fail the move), then sets each row `SUCCESS`/`FAILED`, then publishes `PARTICIPANT_REASSIGNMENT_COMPLETED`. `waitForBatch()` polls rows every 250 ms. `summarise()` builds the response. |
| `src/services/projectService.js` (modified) | Adds `reassignParticipants()`: `POST /project/v1/programUsers/reassign` with `programId = GLOBAL_LC_PROGRAM_ID`, `eventType`, optional `supervisorId`, `requestedBy`, internal token. Returns `{moved, failed, entityIds}`. |
| `src/services/samikshaService.js` (new) | Client for Samiksha `reassignSubmissionCreator` (internal token). Sends `entityId` (from project's `entityIds`, falling back to the user id), `userId`, `sourceId`, `targetId`, `tenantId`. Skipped if `SAMIKSHA_SERVICE_URL` is unset; 10 s timeout. |
| `src/services/userService.js` (new) | `getCaller(token)`: `GET {USER_SERVICE_URL}/v1/user/read` with `x-auth-token`; returns `{id, tenantCode, roles[]}` or `null` on 401/403. (The user service ignores `Authorization` because `IS_AUTH_TOKEN_BEARER=false`.) |
| `src/services/kafkaProducer.js` (new) | Single lazily-connected producer; a failed connect is retried on the next send. |
| `src/configs/kafka.js` (modified) | Always subscribes to the reassignment topic (name from `reassignmentService.topic()`, the single place that holds the default; added to `KAFKA_TOPICS` if absent) and routes its messages to `handleEvent` instead of the sync-event pipeline. Re-throws on failure so Kafka redelivers (e.g. DB briefly down). |
| `src/database/migrations/20261127000000-create-reassignment-logs.js` (new) | Creates `reassignment_logs` (section 4.2) with check constraints and indexes. **Required**: it is the only thing that creates the table (verification in section 4.2). |
| `src/database/models/reassignmentLog.js` (new) | Sequelize model for the table. |
| `src/constants/roles.js` (new) | Role titles: `admin`, `tenant_admin` (supervisor), `org_admin` (coach), `mentor`, `user`. |
| `src/envVariables.js` (modified) | Declares the new optional env vars with defaults. |
| `src/routes/index.js` (modified) | Registers the same four generic routes under `APPLICATION_BASE_URL` **and** `/brac-utility/` (a loop over both; a `Set` drops the duplicate if the env is already `/brac-utility/`). **Why:** the portal calls `…/brac-utility/v1/reassignment/start`; the Interface-service gateway (`/brac-utility` proxy in its `app.js`) forwards the request **with the path unchanged**, but this service only served `/utility/…`, so the call would 404. **How a request reaches the code:** `router()` maps `/:version/:controller/:method` to `controllers/<version>/<controller>.js` and calls the method, i.e. `POST /brac-utility/v1/reassignment/start` → `controllers/v1/reassignment.js` `start()`. **Why not reuse the existing structure:** setting `APPLICATION_BASE_URL=/brac-utility/` would break the existing `/utility/` callers (the project service calls `UTILITY_SERVICE_URL=…/utility`), and rewriting the path in the gateway would need a change in the Interface-service repo. Both paths verified answering (401 without a token). |

### 5.2 PR #106 — Project service (9 files)

| File | What / why |
|---|---|
| `controllers/v1/programUsers.js` | New internal action `reassign`: validates the request, calls `reassignParticipants`, returns `{moved, failed, entityIds}`. |
| `module/programUsers/helper.js` | **The core.** `reassignParticipants`: checks source≠target, program exists, source LC exists, target is an `org_admin` per the user service; creates the target LC doc if missing (not for supervisors); for a supervisor requires both LCs' `hierarchy[0]` = that supervisor (403 otherwise). Looks up account status for all participants in one call. Per participant: already-in-target → fail; not on source → fail; ineligible (entity/participant/account status) → fail; pending `PROGRAM_USER_DROPPING_OUT` change request → fail; then **atomic claim** by `$pull` from source, `$push` (or revive) on target, set `hierarchy` + `reassignHistory` on the participant doc, with per-participant rollback on error. Finally recalculates `overview` on both LCs. |
| `models/programUsers.js` | Adds the `reassignHistory` sub-schema/field (4.3) and `REASSIGNED` to the status enum. |
| `generics/services/programUsers.js` | Entities API: hides `REASSIGNED` entries unless asked for; merges `reassignHistory` into each entity (see 4.3); `total` excludes `REASSIGNED`; new `findCurrentEntityHolder()` (which coach holds the participant now). |
| `databaseQueries/programUsers.js` | `updateEntity` never matches a `REASSIGNED` entry; the update query uses `$elemMatch` with `status: {$ne:'REASSIGNED'}` so the positional `$` operator hits the active entry (verified: a legacy-only holder matches nothing, the active holder matches). |
| `generics/middleware/authenticator.js` | Adds `/programUsers/reassign` to the internal-access-token paths (verified: no token → 401). |
| `module/programUsers/validator/v1.js` | Validator for `reassign` (tenantId, sourceId, targetId, eventType, non-empty `userIds`, programId or programExternalId); allows `REASSIGNED` in status validation. |
| `module/changeRequests/helper.js` | An approved `PROGRAM_USER_DROPPING_OUT` is applied on the coach who **currently** holds the participant, not the requestor (who may no longer hold them). Falls back to the requestor. |
| `module/userProjects/helper.js` | After a reassignment the participant's project is still `createdBy` the old coach. Adds `isCurrentCoachOfProjectParticipant()` so the current coach (hierarchy level 0, also resolved via `referenceFrom` for IDP projects) may edit it; nobody else gains access. The progress roll-up goes to the current coach when the creator no longer holds the entity. |

### 5.3 PR #17 — Samiksha service (4 files; the separate `reassignSubmissionCreator.js` file was removed on review, its logic is now in the existing helper)

| File | What / why |
|---|---|
| `module/observationSubmissions/helper.js` (`reassignSubmissionCreator`) | Logic lives in the existing helper (no separate file). Needs `entityType` in the request. For the participant's records owned by **`sourceId` only** (supervisor / support provider / participant records are untouched; an observation owned by someone else is not reshaped, only source-owned submissions in it are handed over): observation owned only by this participant → `createdBy` updated in place; target already has an observation of the same solution → participant merged into it (`$addToSet`) and removed from the old one; old observation shared with other participants and target has none → a clone is created for the target holding only this participant; submissions follow (`createdBy`, `observationInformation.createdBy`, `observationId`), renumbered after the target's existing ones to keep the unique index; submissions whose observation no longer exists are re-owned by one `updateMany` (two, so `observationInformation.createdBy` is only set where it exists); that step cannot touch a submission twice because moved ones no longer have `createdBy = sourceId`. Every query is filtered on `createdBy: sourceId`; an observation is reshaped only if `sourceId` owns it. Returns counts and `remainingWithSource` (must be 0). Safe to re-run. |
| `controllers/v1/observationSubmissionsController.js` | New action `reassignSubmissionCreator` → helper. |
| `module/observationSubmissions/validator/v1.js` | Requires `entityId`, `entityType`, `sourceId`, `targetId`, `tenantId` (400 otherwise; also 400 if source==target). |
| `generics/middleware/authenticator.js` | Adds the route to the internal-access-token lists (verified: no/wrong token → 401). |

### 5.4 PR #564 — Frontend (18 files)

| File | What / why |
|---|---|
| `src/screens/AssignUsers/index.tsx` | New third tab "Participant Reassign"; the tab bar is now shown to supervisors too (they only see Participant-to-Coach and Reassign); renders `<ParticipantReassign/>`. |
| `.../ParticipantReassign/index.tsx` (new, 824 lines) | Step 1. Loads all LCs with their participants in bulk (`refreshLinkageChampions`), reads participant details (province/site/pathway/account status) with one entities request per LC that has a visible participant lacking details, applies province/site/search filters on those rows, hides ineligible participants (and removes any the API rejects), paginates, keeps the selection in sync with filters, supports row click / checkbox / per-row Reassign. `handleReassign` sends one batch, interprets success/partial/failed/202, treats "already assigned" as skipped, refreshes lists and resets filters, and shows the right toast. |
| `.../ParticipantReassign/lcData.ts` (new) | Data layer: `isIneligibleParticipant` (same list as the backend), paged `fetchLcParticipants`, `fetchLinkageChampions` (admin: all LCs via account search; supervisor: only mapped LCs), a 30 s cached/dedup'd `loadLinkageChampions`, `refreshLinkageChampions`. |
| `.../ParticipantReassign/DestinationPolicy/index.tsx` (new) | Step 2: province/site/supervisor filters, destination LC picker (with participant counts), reason (7 presets + custom ≤100), Proceed button enabled only when selection, LC and reason are set. |
| `.../DestinationPolicy/constants.ts`, `Styles.ts` (new) | Reason list and styling. |
| `.../ParticipantReassign/ReassignParticipantModal.tsx` (new) | Both the single-participant modal and the bulk confirmation (selected list with paging, target LC, Execute). Closes only if the reassign handler did not report a failure. |
| `.../ParticipantReassign/Styles.ts` (new) | Reuses Assign Users tokens. |
| `src/services/assignUsersService.ts` | `reassignParticipants()` (one request = one batch; common `sourceId` at top level when shared) and converts a 202 `processing` result to `pending`. `getSupervisorsByProvince` gains an optional `siteId`. |
| `src/services/apiEndpoints.ts` | `REASSIGN_PARTICIPANTS = {prefix}/brac-utility/v1/reassignment/start`. |
| `src/services/usersService.ts` | `getProvincesList` / `getAllSites` wrapped in a 30 s in-flight/result share so several components hit the API once (empty/failed results are not cached). |
| `src/components/Filter/index.tsx`, `Styles.ts` | Optional `showLabels` and `searchAtEnd` props and `item.bg`; defaults leave existing screens unchanged. |
| `src/components/ui/LucideIcon/index.tsx` | Registers `ArrowLeftRight`. |
| `src/constants/PARTICIPANTS_LIST.ts`, `app.constant.ts` | `REASSIGNED` status label/constant (legacy data). |
| `src/locales/en.json` | All new strings (`admin.assignUsers.participantReassign.*`, tab label). |
| `src/project-player/context/ProjectContext.tsx` | Unrelated to the move itself but needed so the **current coach can save IDP tasks**: a nested task is now always saved wrapped under its top-level task (the backend matches top-level ids only, so a flat child entry was appended as a new task and the real one kept its old status). Uses the ancestor found by `updateTaskStatus` when `parentId` is missing. Behaviour change: nested tasks are wrapped even outside edit mode. |

Not part of PR #564: the local, staged `webpack.config.js` change (dev port 3000→3005) belongs to the working tree only. I left it exactly as I found it (staged).

**Shared (non-reassignment) files touched by the portal PR — flagged for the reviewer, not changed:** `src/components/Filter/index.tsx` + `Styles.ts` (new optional props `showLabels` and `searchAtEnd`, a per-item `bg`, and a `label` style; defaults keep every existing filter unchanged), `src/services/usersService.ts` (`shareRecent`: de-duplicates the provinces / sites requests the screen makes at once), `src/project-player/context/ProjectContext.tsx` (nested IDP task saved under its top-level task; affects every nested-task save, not only reassigned participants), `src/components/ui/LucideIcon/index.tsx` (adds the `ArrowLeftRight` icon), `src/constants/PARTICIPANTS_LIST.ts` (`REASSIGNED` label), `src/screens/AssignUsers/index.tsx` (adds the third tab button and renders `ParticipantReassign`; the tab bar is now shown to supervisors as well). Styling uses no inline `style=` props; the white input style is defined once in `DestinationPolicy/Styles.ts` and reused by the modal and the Step 1 filter.

---

## 6. API reference with real examples

### 6.1 Start a reassignment — Utility (via Interface gateway)

`POST /brac-utility/v1/reassignment/start` (direct: `POST :4005/utility/v1/reassignment/start`) · header `x-auth-token: <user token>`

```json
{ "targetId": "5348", "sourceId": "5347", "entityType": "participant",
  "participants": [ {"userId":"3837"}, {"userId":"4925"}, {"userId":"3836"} ],
  "reason": "workload_rebalancing" }
```

Per-participant `sourceId` is also accepted (`participants:[{userId, sourceId}]`). Result of the real run (service call identical to what the controller makes):

```json
{ "batchId": "ea4310de-bd20-49bc-a535-35989e92f9f0", "status": "completed",
  "total": 3, "succeeded": 2, "failed": 1, "pending": 0,
  "participants": [
    {"userId":"3837","status":"SUCCESS","error":null},
    {"userId":"4925","status":"SUCCESS","error":null},
    {"userId":"3836","status":"FAILED","error":"Participant is not eligible for reassignment (dropped out, not eligible, inactive or deactivated)"} ] }
```

| HTTP | `message` | When (all observed with the real controller) |
|---|---|---|
| 200 | `REASSIGNMENT_COMPLETED` / `REASSIGNMENT_PARTIALLY_COMPLETED` | all / some moved; body `result` = object above |
| 202 | `REASSIGNMENT_QUEUED` | consumer slower than `REASSIGNMENT_WAIT_MS`; rows still `INITIATED` (later became `SUCCESS`) |
| 400 | validation text | missing target/participants/source, `reason` >100, `meta` not object, source==target |
| 401 / 403 | `UNAUTHORIZED_REQUEST` / `FORBIDDEN_ROLE` | no/invalid token; role is not admin/tenant_admin |
| 409 | `REASSIGNMENT_FAILED` | **every** participant failed; same object in `result` |
| 502 / 503 | `USER_SERVICE_UNAVAILABLE` / `REASSIGNMENT_QUEUE_UNAVAILABLE` | user service / Kafka down |

### 6.2 Project service internal endpoint

`POST /project/v1/programUsers/reassign` · header `internal-access-token`

```json
{ "tenantId":"brac", "programId":"6952469bd9f179bdf8abe717", "sourceId":"5347", "targetId":"5348",
  "userIds":["999999"], "eventType":"PARTICIPANT_REASSIGNMENT", "supervisorId":"<optional>", "requestedBy":"3199" }
```
Real response: `{"message":"Participants reassigned partially","status":200,"result":{"moved":[],"failed":[{"userId":"999999","reason":"Participant is not assigned to the source Linkage Champion"}],"entityIds":{}}}`. Without the header: 401. With a missing `userIds`: 400 `userIds must be a non-empty array`.

### 6.3 Samiksha internal endpoint

`POST /survey/v1/observationSubmissions/reassignSubmissionCreator` · header `internal-access-token`

```json
{ "entityId":"6a11ba28c935e283b9f5e66a", "entityType":"participant", "userId":"4148", "sourceId":"5347", "targetId":"5348", "tenantId":"brac" }
```
Real idempotent re-run response: `{"observationsUpdated":0,"observationsMerged":0,"observationsCreated":0,"submissionsUpdated":0,"submissionsRenumbered":0,"remainingWithSource":{"observations":0,"observationSubmissions":0}}`. No token / wrong token → 401; source==target or missing tenant → 400.

### 6.4 Entities API showing `reassignHistory`

`GET /project/v1/programUsers/entities?userId=5348&programId=…` (real output of the same service code, trimmed):

```json
{ "userId": "4925", "status": "IN_PROGRESS",
  "hierarchy": { "0": "5348", "1": "3168" },
  "reassignHistory": { "sourceLC": "5347", "targetedLC": "5348", "reassignedAt": "2026-12-09T04:55:11.764Z" },
  "userDetails": { "...": "..." }, "pendingChangeRequest": [] }
```
A participant never moved: `"reassignHistory": null`.

### 6.5 Kafka

Topic `brac.participant.reassignment`, key = source LC id.

- `PARTICIPANT_REASSIGNMENT_REQUESTED` — `{eventId:"reassignment:<batchId>:PARTICIPANT_REASSIGNMENT_REQUESTED", eventType, entity:"reassignment", tenantCode, batchId, sourceId (null if several sources), targetId, userIds[], reason, requestedBy, supervisorId, occurredAt}`
- `PARTICIPANT_REASSIGNMENT_COMPLETED` — same envelope plus `succeeded`, `failed`, `participants[{userId,status,error}]`.

The consumer ignores unsupported `eventType`s and ignores events whose rows are no longer `INITIATED`.

---

## 7. Test environment

Real services running locally on the PR branches: Interface `:3567`, User `:7001`, Entity `:5002`, Project `:5003`, Samiksha `:5007`, Utility `:4005`, portal dev server `:3005` (serves the PR build), proxy `:3009`; MongoDB `qa-project` / `qa-samiksha`, PostgreSQL `brac_utility_local`, Kafka `:9092`, Redis.

Test data: the existing test coaches **5347 "Reassign Test"** (LC1) and **5348 "Dr Coach"** (LC2), both under supervisor 3168. Snapshot of both LC documents before testing: `/tmp/claude-1001/s/533570457056/scratchpad/snapshot-LCs.json`.

Method (because I had no login): small harness scripts call the **real** code — `reassignmentService.start()+waitForBatch()` (the exact functions the controller calls), the real `controllers/v1/reassignment.js` with only `userService.getCaller` stubbed, and project-service's real `getEntitiesWithPagination`. Everything downstream (Kafka, consumer, project, samiksha, Postgres, Mongo) is real. Harness scripts: `/tmp/claude-1001/s/533570457056/scratchpad/harness/` (this folder may be cleared on reboot).

---

## 8. Test results

| # | Case | Result | Evidence |
|---|------|--------|----------|
| A | **LC1→LC2**: 3837 (NOT_ONBOARDED), 4925 (IN_PROGRESS, legacy REASSIGNED copy on LC2, samiksha records split across 5347 and 5348), 3836 (NOT_ELIGIBLE) in one batch | **Pass** | 2 SUCCESS, 3836 FAILED with the ineligible reason. |
| A1 | Status preserved | **Pass** | 3837 stayed `NOT_ONBOARDED`, 4925 stayed `IN_PROGRESS` on both the LC entry and the participant doc. Never `REASSIGNED`. |
| A2 | Visibility under both LCs | **Pass** | Entities API: LC2 list total 27 (was 25), contains 3837/4925; LC1 list total 12 (was 14), does **not** contain them, still contains 3836. `overview.assigned` matches (12 / 27). |
| A3 | Hierarchy | **Pass** | `[0:5347,1:3795]` → `[0:5348,1:3168]` (new coach's supervisor chain, by design). |
| A4 | Legacy copy handled | **Pass** | 4925 on LC2: exactly 1 entry (revived), no duplicate. |
| A5 | **Samiksha ownership** | **Pass** | 4925's submissions (owned 5348 + 5347) → all `createdBy` and `observationInformation.createdBy` = 5348; 3837's → 5348. |
| A6 | Utility log rows | **Pass** | `reassignment_logs`: SUCCESS/SUCCESS/FAILED with error text, `reason`, `created_by 3199`, `meta {"callerRoles":["admin"]}`. |
| B1 | **Duplicate** reassignment (3837 already with target) | **Pass** | FAILED `Participant is already assigned to the target Linkage Champion` (the portal's `/already assigned/` check treats it as "skipped"). |
| B2 | Source == target | **Pass** | 400 `Source and target Linkage Champion must differ` (service and controller). |
| B3 | Non-existent participant | **Pass** | FAILED `not assigned to the source Linkage Champion`. |
| B5 | Target is not an LC | **Pass** | FAILED, project returned 404 `Target is not a Linkage Champion of the tenant`. |
| B6 | **Excluded status DROPPED_OUT** (3962) | **Pass** | FAILED ineligible; nothing written. |
| B6b | **Excluded status NOT_ELIGIBLE** (3836) | **Pass** | Same, also via the 409 all-failed controller path. |
| B8 | **Pending dropout request** (3776) | **Pass** | FAILED `dropout request pending approval`. |
| B7 | **Concurrency**: two simultaneous requests for 3833 | **Pass** | Exactly one SUCCESS, other FAILED "already assigned"; 1 entry total, `assigned` counts consistent. |
| C1 | Revive path + samiksha merge: 4148 (4 submissions across 3 observations owned by 5347) | **Pass** | Observations moved/merged into target's, submissions renumbered, all owned by 5348; re-running the samiksha call changes nothing (`remainingWithSource` 0/0). |
| C2 | Samiksha endpoint security/validation | **Pass** | 401 without/wrong token; 400 source==target / missing tenant. |
| D | Batch of 4 back LC2→LC1 | **Pass** | 4/4 in 0.5 s; LC1 `assigned` 14, LC2 25 (original values); samiksha owners of moved entities all 5347. |
| E1 | Controller: no token / token rejected | **Pass** | 401 (also over HTTP through gateway and direct, incl. bogus token). |
| E2 | Controller: role `mentor` | **Pass** (stubbed identity) | 403 `FORBIDDEN_ROLE`. |
| E3 | Controller validation (6 cases) | **Pass** | 400 with the expected messages incl. `reason` = 101 chars. |
| E4 | Controller 409 / partial 200 / full 200 / legacy `userIds` shape with duplicate id | **Pass** | As in section 6.1. |
| E5 | **Supervisor scoping** | **Pass** (stubbed identity) | Supervisor 3168 (maps both LCs) allowed; supervisor 3795 (maps neither) → FAILED `Both Linkage Champions must be mapped to the supervisor` (403 from project). |
| E6 | **HTTP 202** (forced `REASSIGNMENT_WAIT_MS=1`) | **Pass** | 202 `REASSIGNMENT_QUEUED`, row `INITIATED`, then `SUCCESS` a moment later. |
| F1 | `reassignHistory` values | **Pass** | `sourceLC`, `targetedLC`, `reassignedAt` correct for every moved participant, including after a round trip (latest wins). |
| F2 | Returned as a separate key below `hierarchy` | **Pass** | Key order `…, hierarchy, reassignHistory, userDetails, pendingChangeRequest`. |
| F3 | Persists across repeated API calls / refresh | **Pass** | Re-read several times, identical; it lives in MongoDB, not in memory. |
| F4 | `null` for never-moved participants | **Pass** (as designed) | 3833, 4148, 3836 before their move → `null`. |
| F5 | Called with `programExternalId` | **Fail → fixed** | Was `null` for all; now correct (section 9.1). |
| G1 | Existing `updateEntity` query change | **Pass** | `$elemMatch` positional match skips a legacy-REASSIGNED-only holder and hits the active holder. |
| G2 | Data integrity audit after all tests | **Pass** for everything I touched | No participant I moved is held by two LCs; `hierarchy[0]` == holder; `overview.assigned` == active entries for every LC; 0 stale histories. Pre-existing anomalies unrelated to my tests: 3 LC/supervisor mapping rows and a triple entry on 3169. |
| H1 | Frontend `tsc --noEmit` | **Pass** | No errors in changed files (2 `process` typing errors in `usersService.ts` exist on the base branch too). |
| H2 | Frontend ESLint on the 17 changed TS/TSX files | **Warnings only** | `react-hooks/exhaustive-deps` on `toOptions`/`reloadKey` and `no-shadow` warnings; the unused `province` is on the base branch. Not changed. |
| H3 | Portal dev build serves PR code; reassignment route via proxy | **Pass** | `/js/main.js` contains the new screen; `POST /api/brac-utility/v1/reassignment/start` → 401 through proxy → gateway → utility. |

Per-participant latency: 4 participants end-to-end in ~0.5 s. Cost for large batches was not load-tested.

### 8.1 Re-verification of 2026-12-10 (after the renames and the Samiksha review fixes)

Services were started from the PR branches (a reboot had stopped them). A harness called the real `reassignmentService.start()` + `waitForBatch()` (what the controller calls); the real consumer, Project service, Samiksha service, user service and Kafka did the rest. I had no admin login, so the HTTP controller was only exercised with the user-service lookup stubbed.

**A. Real move: participant 3848 (entity `6a04441463329d0013e435f6`, status `IN_PROGRESS`), LC 3821 → LC 3129, then back.** Every MongoDB document (`qa-project`, `qa-samiksha`, `brac-qa-entity`) and every PostgreSQL row (`brac_user`, `brac_mentoring`, `reassignment_logs`) that mentions the participant was snapshotted before, after the move, and after the move back, and compared field by field.

| What | After 3821 → 3129 | After moving back |
|---|---|---|
| Utility `reassignment_logs` | 1 row: `source_id 3821`, `target_id 3129`, `user_id 3848`, `INITIATED` → `SUCCESS`, `reason`, `created_by`, `meta {"callerRoles":["admin"]}` | Same, reversed |
| Project: source LC 3821 | participant entry removed (33 → 32 entries, `overview.assigned` 31 → 30); no `REASSIGNED` marker | 33 / 31 again |
| Project: target LC 3129 | entry added with its real status, entity id, `consentFiles` (1) and `onBoardedProjectId` kept (55 → 56, `assigned` 52 → 53) | 55 / 52 again |
| Project: participant document | status `IN_PROGRESS` unchanged; `hierarchy` `[3821, 3795]` → `[3129, 5359]` (target's supervisor chain, by design); `reassignHistory` `{sourceLC 3821, targetedLC 3129, reassignedAt}` | `hierarchy` restored; `reassignHistory` `{3129 → 3821}` (only the last move is kept) |
| Project: participant's own project (IDP, 4 tasks) and onboarding project | **not modified** (still `userId 3848` / owned as before) | not modified |
| Entity-management `entities` record | not modified | not modified |
| Samiksha observations (3 that list the participant) | 1 observation held only by the participant → `createdBy` 3821 → 3129; 2 merged into 3129's existing observations of the same solution (participant added, id form kept as string); the source's observations lose only this participant, other participants stay | back to the original owners and entity lists |
| Samiksha submissions (6) | all 6: `createdBy` and `observationInformation.createdBy` 3821 → 3129; 2 re-pointed to the target's observation (`observationId`); 3 belonged to observations that no longer exist and only changed owner; submission numbers unchanged (target had none for this participant) | all back to 3821; same observation ids |
| Counts | observations 559, submissions 1558, before and after: nothing created, nothing deleted | same |
| `user_*`, `user_extensions` (user and mentoring Postgres) | identical row hashes before/after: profile, roles, organisation links and the mentoring extension are untouched | identical |

Round trip: 13 of the 15 documents are byte-identical to the original; the other two differ only by timestamps and the regenerated `_id`s of `hierarchy` sub-documents (plus the new `reassignHistory`).

**What is *not* transferred, by design.** Reassignment changes the participant's LC mapping, hierarchy and the Samiksha owner fields only. The participant's own project (intervention plan, tasks, progress, IDP) and the onboarding project keep their original `createdBy` / `userId` (the onboarding project's `userId`, `createdBy` and `updatedBy` are the *source coach* 3821, and the participant's own project has `createdBy`/`updatedBy` 3821). Access for the *current* coach to those projects is handled when they are read and saved (`module/userProjects/helper.js`), not by rewriting the documents. Consent files travel with the LC entry; user profile, roles and mentoring/LMS rows are never touched. This participant has no check-in, midline/endline, visit or other survey documents, and no LMS progress rows, in these dev databases, so those record types were **not exercised**.

**B. Utility service**

| Case | Result |
|---|---|
| Move succeeds | Row `INITIATED` → `SUCCESS`; correct columns and values (table above) |
| Wrong target (user 3168 is not an `org_admin`) | Row `FAILED`, `error` = `project service POST /project/v1/programUsers/reassign -> 404: Target is not a Linkage Champion of the tenant`; nothing moved |
| Participant not in the source LC / already in the target | `FAILED`, `Participant is already assigned to the target Linkage Champion` |
| Source = target | rejected before any row is written |
| Kafka unreachable | `start()` throws 503 `REASSIGNMENT_QUEUE_UNAVAILABLE`; the row is closed as `FAILED` (`Could not queue reassignment: Connection error…`); no row left `INITIATED` |
| Controller: missing `entityType` | 400 `targetId, entityType and a non-empty participants array are required…` (user service stubbed) |
| Role `user` / `org_admin` caller | 403 `FORBIDDEN_ROLE` (stubbed identity) |
| Supervisor 3795 moving to an LC that is not mapped to them | `FAILED`, project 403 `Both Linkage Champions must be mapped to the supervisor`; participant stayed on 3821 |
| Events written while the utility service was down | Consumed on start-up; both failed cleanly (project service was down) |

**C. Samiksha `reassignSubmissionCreator` through the real HTTP endpoint** (second instance on port 5008 pointed at a scratch copy of the real `observations` / `observationSubmissions` plus seeded scenarios; unique index created; Mongo profiler on).

| Scenario | Result |
|---|---|
| No `internal-access-token` | rejected (`ERR_TOKEN_FIELD_MISSING`) |
| Missing `entityType` / source = target | 400 `required entityType` / 400 `sourceId and targetId must differ` |
| Source observation shared with another participant, target has none | **cloned** once for the target with only this participant (name, solution, org, tenant copied); source keeps only the other participant; participant's submissions follow the clone; the other participant's submission stays with the source |
| Target already has an observation of the solution **and** a submission for the participant (#1) | participant **merged** into it; moved submissions renumbered #2, #3, titles "Observation 2/3"; no duplicate `(observationId, entityId, submissionNumber)` |
| Observation held only by the participant | flipped in place (`createdBy` → target) |
| **Supervisor-owned** observation + submission, **support-provider-owned** observation + submission | **untouched** |
| Source-owned submission inside a supervisor-owned observation | submission `createdBy` → target (and `observationInformation.createdBy`); the supervisor's observation is not reshaped |
| Submission created by the participant themself | untouched |
| Orphan submissions (observation missing), with / without `observationInformation` | owner changed; `observationInformation` not invented for the one without |
| Updated twice? | profiler: exactly 9 update operations on submissions, each `nModified 1`, 9 distinct submissions changed = `submissionsUpdated 9`; none updated twice |
| Nothing left with the source | `remainingWithSource` `{observations: 0, observationSubmissions: 0}` |
| Same request repeated | all counters 0; counts unchanged (observations 567 = 566 seeded + 1 clone, submissions 1572 = all seeded) |
| Wrong `entityType` in the request (`linkageChampion`) | nothing touched (shows the type really comes from the request) |

**D. Automated checks**

| Check | Result |
|---|---|
| Utility `jest` | 14 pass, **7 fail** — all 7 in `test/projectService.test.js` (`linkSessionToTask`, error-message text); they fail identically with the reassignment change stashed, so they are not caused by it |
| Portal `jest src/services` | 9 / 9 pass (no reassignment tests exist) |
| Portal `tsc --noEmit` | no errors in the reassignment files |
| Portal ESLint on the reassignment folder + `assignUsersService.ts` | 6 errors, 8 warnings, unchanged by the review edits: 4 `react-hooks/exhaustive-deps` on `toOptions` (`DestinationPolicy/index.tsx:160-161`, `ReassignParticipantModal.tsx:73-74`), 1 unnecessary `reloadKey` dependency (`index.tsx:201`) — all from this PR, deliberately **not** changed because it could change when the LC list reloads — and 1 unused `province` (`assignUsersService.ts:76`, another task's commit) |
| Utility ESLint | 1 pre-existing error (`linkedTo` unused in `projectService.js`, outside the reassignment code) |
| `node --check` on every touched backend file | pass |
| Migrations on scratch databases | fresh database: all migrations apply, table has `source_id`, `user_id`; without the create migration the table does not exist (section 4.2) |
| Full portal build (`webpack`), Samiksha / Project ESLint, Project/Samiksha automated tests | **not run** (`webpack.config.js` is modified locally; the linters' configs do not run in those repos; no reassignment tests exist there) |

---

## 9. Bugs, fixes and risks

### 9.1 Bug found and fixed

**`reassignHistory` returned `null` when the entities API is called with `programExternalId`.**
- *Cause:* `generics/services/programUsers.js` filtered participant documents by `programExternalId` in that case, but 842 of 849 participant documents have no `programExternalId` — so nothing matched.
- *Reproduced:* for 3837 and 4925, `programId` request → correct history, `programExternalId` request (`TEST_GBL_PROGRAM`) → `null`, while the data was present in MongoDB.
- *Fix (3 lines, minimal):* filter on `programId: String(docData.programId)`, the id of the coach document that was just read.
- *Verified after the fix:* both request styles return the correct history; list totals unchanged.
- *State:* committed on `25nov-project` (`0d1559e6`) and pushed.

### 9.2 Risks and observations — found, **not** changed

1. **Samiksha hand-over failure is invisible and unrecoverable.** If the Samiksha call fails after the project move, the participant is already moved, the log row is `SUCCESS`, and the failure is only a `console.error` ("logged for a retry" — but nothing retries). The participant would then have project data under the new coach and Samiksha records under the old one. The Samiksha call is idempotent, so a retry job is safe to add. *Not live-tested* (needs Samiksha down).
2. **Crash window.** If the consumer dies after the project move but before the rows are updated, the redelivered event re-calls the project service, which answers "not assigned to the source" and the rows end `FAILED` although the participant moved. Narrow window; not tested.
3. **Internal paths leak into user-visible errors.** e.g. `project service POST /project/v1/programUsers/reassign -> 403: Both Linkage Champions must be mapped…` is stored in the log and shown in the portal toast ("No participants were moved: …").
4. **`reassignHistory` is only the last move**, can be superseded by other hierarchy changes without being updated (section 4.4), and the portal does not display it.
5. **Samiksha hands over only records owned by `sourceId`** (review comment): other owners' observations and submissions (supervisor, support provider, the participant) stay as they are. Records of earlier coaches before the source are no longer handed over. The "clone observation for the target" branch (`observationsCreated`) is covered by a scratch-DB test.
6. **Legacy data.** Documents still contain old `REASSIGNED` entries and `overview.reassigned` counters from earlier iterations of this feature; the code tolerates them, but there is no migration. One LC entry has an empty `userId`, which can never be reassigned and always shows `reassignHistory: null`.
7. **Status stored in two places.** Participant 4839 has participant-doc status `NOT_ONBOARDED` but entity status `IN_PROGRESS` (inherited from before this PR; reassignment copies the entity status and does not change the participant doc status).
8. **Portal load cost.** Opening the tab reads every page of every LC's entities (`MAX_PAGES` 50 × 100). Not measured with production-sized data.
9. **Cross-PR dependency:** the Interface-service `/brac-utility` proxy (section 3).
10. The frontend `ProjectContext.tsx` change affects all nested-task saves in the project player, not only reassigned participants. I reviewed the logic and it matches the pattern already used by `ObservationContent.tsx`, but I did not run the IDP screen.
11. **Project documents keep the source coach's id.** Reassignment does not rewrite a participant's project documents: the onboarding project's `userId` and the `createdBy`/`updatedBy` of the participant's project stay with the coach who created them (section 8.1). Whether the *current* coach can read and save them relies on the lookup code in `module/userProjects/helper.js`; I confirmed the data, not the screens.
12. **Shared portal files** changed by the PR (`Filter`, `usersService.ts`, `ProjectContext.tsx`, `AssignUsers/index.tsx`) are listed at the end of section 5.4 for the reviewer; `ProjectContext.tsx` and the `usersService.ts` request de-duplication are not specific to reassignment.
13. **Hardcoded values left in place** because they follow existing code: `tenant_code: 'brac'` (portal; the same hardcode exists in `assignUsersService.ts` and `UserManagement`), `'org_admin'` as the API `type` (portal) and the status strings in the project service (match the model enum and validator). Reused existing constants where they existed: `ENTITY_TYPE.PARTICIPANT`, `STATUS`, `USER_STATUS` (portal), `CONSTANTS.common.ORG_ADMIN` (project).

---

## 10. Not tested / pending

- **Any portal UI interaction** (filters, selection, modals, toasts, supervisor view, pagination). The build compiles and serves; I had no login.
- **The real user-token path** (`GET /v1/user/read` with a genuine `x-auth-token`) and role resolution for real admin/supervisor accounts. Role/supervisor behaviour was tested with the identity stubbed.
- Current-coach **edit access to a reassigned participant's project** and the **approved-dropout-after-reassignment** flow (`userProjects/helper.js`, `changeRequests/helper.js`) — code reviewed only.
- Samiksha **failure** handling (the hand-over failing after the move), Kafka **redelivery/crash** and the user-service outage (502) path. (The Kafka outage 503 path and the Samiksha clone / merge / renumber branches *were* tested, section 8.1.)
- Check-ins, midline/endline, visits and LMS progress of a reassigned participant (no such records exist for the test participant), and a real merge / clone on the live Samiksha data (those branches ran on a scratch copy).
- Authenticated HTTP through the gateway with a real token, and the portal UI.
- Pre-PR regression suites of the three backend services and the portal (I checked the touched code paths — `updateEntity`, entities listing, Filter defaults — not the full suites).

To finish the pending items I need an admin and a supervisor login (email + password) for the local stack.

---

## 11. State left behind

- All test moves were reversed: LC 5347 `assigned 14`, LC 5348 `assigned 25` (their starting values); 3833, 3837, 4925, 4148, 3798 are back on 5347 with status unchanged. Side effects that are not reversed: these five participants now carry a `reassignHistory`, the legacy `REASSIGNED` copies they had on LC2 were consumed, and about 22 rows were added to `reassignment_logs` (the first batch id is `ea4310de-bd20-49bc-a535-35989e92f9f0`).
- 2026-12-10 run: participant 3848 was moved 3821 → 3129 → 3821 several times and ended on LC 3821 as before (its `reassignHistory` now reads `3129 → 3821`; `hierarchy` and counts as before). `reassignment_logs` has extra rows with `created_by = e2e-test` (22, of which 10 are FAILED rows from the stopped-services, wrong-target, permission and `kafka-down test` attempts; none are left `INITIATED`).
- The dev `reassignment_logs` columns were renamed in place; `sequelize_meta` also holds a record for a temporary rename migration that was deleted again (harmless: Sequelize ignores records without a file).
- Services started for the test were stopped again; scratch databases were dropped.
- Frontend `webpack.config.js` remains staged exactly as before. (I briefly un-staged it by mistake with a stash round-trip and restored it; the content was never lost.)
- Services I started by mistake were duplicates of already-running ones; I stopped only my own duplicates.
