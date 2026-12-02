# Participant Reassignment — Technical Documentation (v2)

This document describes the **current implemented code** of the Participant Reassignment feature across the portal (frontend), gateway, utility service, project service, MongoDB and PostgreSQL.

It replaces the design described in `ParticipantReassignment1.md`. That earlier document describes a version with a `reassignment/list` polling endpoint, one API call per source LC and partial cache patching. None of those exist in the code any more.

## 0. How to read this document

### 0.1 Sources inspected

| Area | Path | Branch / state |
|---|---|---|
| Frontend (portal) | `/home/ttpl-rt-270/Documents/git/graduation-portal` | `reassign-cs-1`. Feature files are committed (3 commits) plus staged changes. `AuthContext.tsx` has an unstaged change. |
| Utility service | `/home/ttpl-rt-270/Documents/brac_backend/brac-utility-service/src` | `nudges-notifications`. All reassignment files are **staged, not committed**. |
| Project service | `/home/ttpl-rt-270/Documents/brac_backend/project-service` | `25nov-project`. Reassignment files are staged or modified, **not committed**. `package.json` is in an unresolved merge state (`UU`). |
| Gateway (interface service) | `/home/ttpl-rt-270/Documents/brac_backend/interface-service/src` | `25nov-interface`. Only local-dev changes (see §3.5). |
| User service | `/home/ttpl-rt-270/Documents/brac_backend/user/src` | Read only. It is called, not changed. |

### 0.2 Evidence levels

Every statement about behaviour carries one of these levels. This matters because only some behaviour was actually run.

| Label | Meaning |
|---|---|
| **IMPLEMENTED** | The code exists in the repo. This says nothing about whether it was run. |
| **CODE-REVIEWED** | I read the code and traced the logic. It was not executed. |
| **LOCALLY EXECUTED** | There is evidence it ran on this machine. The evidence is real rows in local PostgreSQL / MongoDB, or a command I ran in this session. |
| **UNVERIFIED** | Not run and not provable from the data I could see. |

### 0.3 What I ran in this session

1. `npx jest ./test/reassignment.test.js --config=jest.config.js` in the utility service. **7 of 7 tests passed.** These use mocks, so they do not touch a database.
2. `curl` calls to the running utility service (`:4005`) and gateway (`:3567`), without a valid token. These checked the 401 and 404 behaviour (§8).
3. Read-only queries on local PostgreSQL (`brac_utility_local`) and MongoDB (`qa-project`). I used them to read the table structure and the rows left by earlier manual runs. I wrote nothing.

I did **not** log in as Admin, Supervisor or Coach, I did not drive the UI, and I did not trigger new reassignments. The earlier manual runs are visible only through their database rows (§8.2).

---

## 1. Feature overview and complete flow

### 1.1 What it is and why it exists

In the BRAC graduation programme, every participant is mapped to one **Linkage Champion (LC)**. In the UI and the user-service role model the LC is the **coach**, with role title `org_admin`. Each LC reports to a **Supervisor** (role `tenant_admin`).

Before this feature, the *Assign Users* screen could only assign people who had no LC yet. It used `excludeMapped=true`, so already-mapped participants were hidden. **Participant Reassignment** moves one or many already-assigned participants from their current LC to a different LC. The reasons offered in the UI are:

- workload rebalancing
- LC leave or resignation
- participant relocation
- coaching fit
- performance realignment
- programme restructuring
- other

### 1.2 Where it starts in the frontend

`src/screens/AssignUsers/index.tsx` holds an `activeTab` state with three values: `LC_TO_SUPERVISOR`, `PARTICIPANT_TO_LC` and `PARTICIPANT_REASSIGN`.

- The third button in the header bar (icon `ArrowLeftRight`, text `admin.actions.participantreassign`) calls `setActiveTab('PARTICIPANT_REASSIGN')` (line ~955).
- The line `{activeTab === 'PARTICIPANT_REASSIGN' && <ParticipantReassign />}` (line ~1187) mounts the feature.
- Supervisors start on `PARTICIPANT_TO_LC`. Everyone else starts on `LC_TO_SUPERVISOR`.
- The page itself is reachable at `/assign-users`. `AppNavigator.tsx` registers it for the `admin` and `supervisor` roles only. The `lc` role's route list has no `assign-users` entry (§7).

### 1.3 User journey, in execution order

1. **Open the tab.** `ParticipantReassign` mounts and calls `loadLinkageChampions(programId, supervisorId)`. This reads the LCs and the participants mapped to each (§2.4).
2. **Step 1: Filter & Select Assigned Participants.** A filter bar offers:
   - Province
   - Site / District
   - **From Current Linkage Champion**, a paginated "choose LC" modal
   - a name search

   The table lists participants with these columns:
   - checkbox
   - participant name and `PAR-xxx` id
   - current LC
   - site and province
   - pathway
   - **Quick Action → Reassign** button

   The user ticks rows (row click, checkbox, or the header checkbox for the page).
3. **Step 2: Destination LC & Transfer Policy.** This card contains:
   - Province and Site (pre-filled from Step 1)
   - **Choose Supervisor** modal (admin only)
   - **Select destination Linkage Champion** modal
   - **Reason for Reassignment** (required)
   - **Proceed to Reassign N Participants to Target LC** button

   The Proceed button stays disabled until at least one participant is selected and a destination LC is chosen.
4. **Choose Supervisor modal** (admin only). The list shows `Name (N active coaches)`. Picking a supervisor restricts the destination LC list to that supervisor's coaches.
5. **Choose Destination Linkage Champion modal.** The list shows `Name — Site (N active participants)`. It is filtered by province, site and the chosen supervisor, and it can be searched.
6. **Proceed** opens **Confirm Participant Reassignment** (bulk mode of `ReassignParticipantModal`). It shows:
   - "N Selected → Target LC"
   - a collapsible paginated list of the selected participants with their "From" LC
   - the buttons **Cancel** and **Execute Reassignment**

   Alternatively, a row's **Quick Action → Reassign** opens the same modal in single mode. In single mode the user picks province, site, new LC and reason inside the modal.
7. **Execute Reassignment** runs `handleConfirm`, which calls the parent's `handleReassign`, which calls `reassignParticipants()`. That sends **one** `POST /api/brac-utility/v1/reassignment/start` for the whole selection.
8. **Back end, step by step** (detailed in §3 and §4):
   1. The gateway forwards the request to the utility service.
   2. The utility service identifies the caller through the user service and checks the role is admin or supervisor.
   3. It validates the body and creates one PostgreSQL row per participant, all `INITIATED` and sharing one `batchId`.
   4. It publishes a `PARTICIPANT_REASSIGNMENT_REQUESTED` Kafka event.
   5. The request waits, polling the log rows every 250 ms, for up to 20 s.
   6. Meanwhile the Kafka consumer in the same service reads the event and calls the project service. It makes one call per distinct source LC.
   7. The project service edits MongoDB `programUsers`.
   8. The consumer sets each log row to `SUCCESS` or `FAILED` and publishes a `COMPLETED` event.
   9. The waiting request sees no `INITIATED` rows and answers.
9. **Result in the UI.** A toast is shown (success, partial or error). If anything moved, the LC list is reloaded, the destination counts refresh, and moved participants are unticked. On success the modal closes. On any failure it stays open.

### 1.4 Complete data flow

```
Browser (Admin/Supervisor)
  └─ POST /api/brac-utility/v1/reassignment/start            [portal axios, x-auth-token]
       └─ Gateway :3567  (strips /api, forwards /brac-utility/* unchanged)      [local-dev code]
            └─ brac-utility-service :4005   controllers/v1/reassignment.js → start
                 ├─ GET {USER_SERVICE_URL}/v1/user/read        who is the caller + roles
                 ├─ PostgreSQL  reassignment_logs  INSERT N rows  status=INITIATED, one batch_id
                 ├─ Kafka topic brac.participant.reassignment  ← REQUESTED event
                 └─ waitForBatch: poll log rows (250 ms, up to REASSIGNMENT_WAIT_MS = 20 s)

Kafka consumer (same process, configs/kafka.js) → reassignmentService.handleEvent
   ├─ read INITIATED rows of the batch, group by original_id (source LC)
   ├─ per source LC: POST {PROJECT_SERVICE_URL}/project/v1/programUsers/reassign   [internal-access-token]
   │      └─ project-service → user service accountSearch (is target an org_admin?)
   │      └─ MongoDB qa-project.programUsers  (move entity, mark source REASSIGNED, rewrite hierarchy, recount overview)
   ├─ PostgreSQL: each row → SUCCESS / FAILED (+ error, updated_by)
   └─ Kafka: COMPLETED event (notification only)

utility service answers the waiting request: 200 / 202 / 409 → portal toast + refresh
```

---

## 2. Frontend documentation

All paths are relative to `graduation-portal/src/`.

### 2.1 File map

| File | Status | Purpose |
|---|---|---|
| `screens/AssignUsers/index.tsx` | modified in earlier commits | Adds the third tab and mounts `<ParticipantReassign />`. |
| `screens/AssignUsers/ParticipantReassign/index.tsx` | new, then rewritten | Step 1 screen and the orchestration (`handleReassign`). |
| `screens/AssignUsers/ParticipantReassign/DestinationPolicy/index.tsx` | new, then modified | Step 2: supervisor, destination LC, reason, Proceed. |
| `screens/AssignUsers/ParticipantReassign/DestinationPolicy/constants.ts` | new | `REASSIGNMENT_REASONS` and `DEFAULT_REASON`. |
| `screens/AssignUsers/ParticipantReassign/DestinationPolicy/Styles.ts`, `ParticipantReassign/Styles.ts` | new | Styling only. |
| `screens/AssignUsers/ParticipantReassign/ReassignParticipantModal.tsx` | new, then modified | Confirmation modal (single and bulk). |
| `screens/AssignUsers/ParticipantReassign/lcData.ts` | new, then modified | LC and participant loader with a 30 s shared cache. |
| `services/assignUsersService.ts` | modified | New `reassignParticipants()`. |
| `services/apiEndpoints.ts` | modified | New constant `REASSIGN_PARTICIPANTS`. |
| `services/usersService.ts` | modified | `shareRecent()` wrapper so `getProvincesList` and `getAllSites` hit the API once. |
| `constants/PARTICIPANTS_LIST.ts`, `constants/app.constant.ts` | modified | Added the `REASSIGNED` status. |
| `locales/en.json` | modified | Texts under `admin.assignUsers.participantReassign.*` and `admin.actions.participantreassign`. |
| `components/Filter/index.tsx`, `Filter/Styles.ts`, `components/ui/LucideIcon/index.tsx` | modified in earlier commits | New `showLabels` / `searchAtEnd` props, per-filter background, `ArrowLeftRight` icon. The Filter component is **shared with other screens**. |
| `contexts/AuthContext.tsx` | modified (unstaged) | Role-priority order changed to Admin > Supervisor > LC > Mentor. See §2.8. |
| `webpack.config.js` | modified (staged) | Dev port 3000 → 3008. **Not part of the feature.** |

### 2.2 `ParticipantReassign/index.tsx`: the Step 1 screen

**Role scoping (line 53).** `supervisorId = isSupervisor ? String(user.id || user._id) : undefined`. Admin gets `undefined`, so no restriction is applied. A supervisor's id is passed to every loader, which restricts all data to that supervisor's coaches.

**State.**

| State | Meaning |
|---|---|
| `filterValues` | `{ filterByProvince, site, fromLC, search }`, set by `FilterButton.onFilterChange`. |
| `lcs` | `LCItem[]`: every LC in scope with its participants (from `lcData.ts`). |
| `participants`, `total`, `page`, `pageSize` | Filtered table rows and client-side pagination (default 5; options 5/10/25/50). |
| `lcsLoaded` | True once loading finished, also on error. It drives the table loading state. |
| `selected` | `Set<string>` of selected participant ids. It survives paging and filtering. |
| `reassignTarget` | The single participant whose modal is open. |
| `bulkTarget` | `{ id, name, reason, participants }` for the bulk confirm modal. |
| `reloadKey` | Counter that tells Step 2 to re-read the refreshed LC list. |
| `detailsRef`, `detailsVersion`, `detailsSigRef` | Participant details (province, site, pathway) keyed by id. They are read once and reused. |
| `extraScope`, `lcNamesRef`, `selectedLcRef` | Support for an LC picked in the filter that is not in the (capped) loaded list. |

**`fetchLCs` / `fetchLCsForSelect`.** These feed the paginated "From Current Linkage Champion" modal and the single-mode "New Linkage Champion" modal. Both use the same function, so the labels and counts are identical.
- Supervisor: `getMappedLCsForSupervisor` (the supervisor's own mapped coaches).
- Admin: `getUsersList({ type: 'org_admin', limit, search, province, site })`.
- Each label comes from `formatLcLabel`, using counts from the shared cached LC list (`loadLinkageChampions`). No extra request is made per LC.

**Load effect (lines 190–214).** It reads `process.env.GLOBAL_LC_PROGRAM_ID`. If the variable is missing it logs an error and stops. Otherwise it calls `loadLinkageChampions`. A `cancelled` flag prevents state updates after unmount.

**The single entities request (lines 220–249).** This effect runs only when an LC is selected in the filter and some of its participants have no details yet. It calls `fetchLcParticipants(programId, selectedLcId)`, which is `GET .../programUsers/entities?userId=<LC>&type=user&limit=500`. It stores `userDetails` (province, site, pathway) in `detailsRef`. The `detailsSigRef` signature stops repeat calls on paging, filtering or re-render. If the selected LC is not in the loaded list, the same response also supplies the table rows (`extraScope`).

**`scopeData` (useMemo).** It gives the LC(s) in scope with their participant rows. With an LC selected it uses that LC. Otherwise it uses every LC that has participants.

**Participant list effect (lines 269–312).** It flattens `scopeData` into row objects:

```
{ id, value, name, currentLc, currentLcId, pathway, province, lcProvince, lcSite, site }
```

Rows are de-duplicated by id using a `seen` set. `currentLcId` is the LC the row came from, and it becomes the API's `sourceLcId`.

Filtering works on labels. The Province and Site filters hold ids but rows carry labels, so `labelOf(filter, value)` looks up the option label and `norm()` lower-cases and trims both sides. A row's own province or site is used first, falling back to its LC's (`lcProvince`, `lcSite`). Name search is a case-insensitive `includes`.

Two further effects reset `page` to 1 when the filter set changes, and clamp `page` when `total` shrinks, for example after a reassignment.

**`handleReassign({ participants, targetLcId, reason })` (lines 338–408).** This is the core function.

1. `movable = toMove.filter(p => p.currentLcId && p.currentLcId !== targetLcId)`. Participants already with the destination are **not sent**. They count as failed with the message "Participant is already assigned to the selected Linkage Champion".
2. All `movable` participants go in **one** `reassignParticipants(...)` call, giving one batch. Each entry is `{ participantId, sourceLcId: p.currentLcId }`.
3. On success the counts from the response are added. Ids with `status === 'SUCCESS'` go into `movedIds`. Other error messages are collected in a `reasons` set.
4. On a thrown error (including the 409 "all failed"), the counts are read from `error.data.result` when present. Otherwise the whole `movable` set is counted as failed. The server's failure reasons, or the error message, are collected.
5. If `succeeded > 0`:
   - `refreshLinkageChampions(programId, supervisorId)` reloads LCs and counts;
   - `setLcs(...)` updates the table;
   - `setReloadKey(k+1)` makes Step 2 re-read the list;
   - moved ids are removed from `selected`.
6. Toast: `failed === 0` gives success; `succeeded > 0` gives a warning ("X reassigned, Y failed"); otherwise an error with the first reasons ("No participants were moved: …").
7. It returns `failed === 0`. The modal uses that to decide whether to close.

**Selection handling.**
- `toggle(ids, checked)` adds or removes ids in the `Set`.
- `allOnPageSelected` drives the header checkbox.
- `renderCheckbox` wraps a visual-only `Checkbox` (`isChecked`, `pointerEvents="none"`) inside a `Pressable`. The Pressable owns the click.
- `markInnerPress()` sets a ref flag that clears on the next tick. `handleRowClick` ignores a click when the flag is set. This is how the checkbox and the Reassign button avoid also triggering the row handler. See §2.7.

**Proceed wiring (lines 665–678).** `DestinationPolicy` is given `selectedCount`, `initialProvince`, `initialSite`, `refreshKey` and `onProceed`. `onProceed` calls `setBulkTarget({ id, name, reason, participants: participants.filter(p => selected.has(p.value)) })`.

> **Known gap (CODE-REVIEWED).** `participants` is the currently filtered list. A participant who is selected but hidden by a later filter is not included in the bulk list. The Proceed button count (`selected.size`) still counts them.

### 2.3 `DestinationPolicy/index.tsx`: Step 2

**Props.** `selectedCount`, `initialProvince`, `initialSite`, `refreshKey`, `onProceed`.

**State.** `targetLc`, `reason` (default `workload_rebalancing`), `province`, `site`, `supervisor` (`{id,label}`), `supervisorLcIds` (a `Set`), and `lcs`.

**Behaviour.**
- An effect copies Step 1's province and site into Step 2 when they change. Edits in Step 2 do not flow back.
- `loadLinkageChampions` is called again. It is a cache hit, and it re-runs when `refreshKey` changes.
- `getSupervisorLcIds(supId)` calls `getMappedLCsForSupervisor` once per supervisor. A promise cache in `useRef(Map)` stores the result `{ ids: Set, activeCoaches }`. `activeCoaches` counts mapped LC rows whose `status !== 'INACTIVE'`.
- `visibleLcs` is `lcs` filtered by province label, site label and, when a supervisor is chosen, membership in `supervisorLcIds`.
- If the chosen `targetLc` is no longer visible, it is cleared.
- Changing province or site clears the chosen supervisor.

**Choose Supervisor modal.** `PaginatedSelect` with `fetchSupervisorsForSelect`. It is **hidden for supervisors** (`{!isSupervisor && ...}`).
- Without a destination: `getSupervisorsByProvince({ provinceId, siteId, page, limit, search })` gives a server-side paged list.
- With a destination already chosen: it loads up to 10 pages of 100 supervisors and keeps only those whose mapped LC set contains the destination.
- Label: `Name (N active coaches)` (translation key `step2.supervisorOption`, with a default for the singular). It always shows the count, including `0`.

**Choose Destination LC modal.** `PaginatedSelect` with `fetchLCsForSelect`. It pages and searches locally over `visibleLcs`. The label is `formatLcLabel`, which reads `Name — Site (N active participants)` or `Name (N active participants)` when there is no site. Its `dependencyKey` is `province|site|lcs.length|supervisor`, so the list resets when the scope changes.

**Validation.** `canProceed = selectedCount > 0 && !!targetLc`. The button is disabled and half transparent otherwise. Reason always has a value because it defaults.

**Proceed.** It calls `onProceed({ targetLcId, targetLcName, reason })`. **No API call is made here.**

> **Known gap (CODE-REVIEWED).** The destination list is not filtered to exclude the selected participants' current LCs. If the user picks an LC that is also a source, `handleReassign` skips those participants and counts them as failed.

### 2.4 `lcData.ts`: the data loader

- `LCItem = { id, name, site, province, count, participants: [{ userId, name }] }`.
- **`fetchLinkageChampions(programId, supervisorId)`**
  - Supervisor: `getMappedLCsForSupervisor` with `userId = supervisor`, `type=org_admin`, `limit 500`. This is the frontend scope restriction.
  - Admin: `getUsersList({ tenant_code:'brac', type:'org_admin', role:'org_admin', page:1, limit:100 })`. This is the same call User Management makes for coaches.
  - Then **one** bulk call, `getParticipants(programId, { excludeMapped:false, userIds:[…LC ids], searchType:'org_admin', limit: max(lcRows, 100) })`, reads `overview.assigned` and the `entities` of every LC.
  - Entries with `status === 'REASSIGNED'` are **filtered out** of both the count and the participant list.
  - There is no per-LC fan-out. This was the fix for the earlier flood of requests.
- **`fetchLcParticipants(programId, lcId)`** is an uncached `GET .../entities` call for one LC. It runs only for the LC picked in the filter, and it also drops `REASSIGNED` rows.
- **`formatLcLabel(lc, t)`** is the single label used by every LC modal.
- **`loadLinkageChampions`** keeps a module-level cache `{ key: "programId|supervisorId", at, promise }`, valid for 30 s. Step 1, Step 2 and the modal all share it, so one set of requests serves the whole feature. A rejected promise clears the cache.
- **`refreshLinkageChampions`** calls `invalidateLinkageChampions()` and then `loadLinkageChampions`. It is a full re-load of the bulk calls above, not a per-LC patch.

### 2.5 `ReassignParticipantModal.tsx`

Props: `participant` (single mode), `bulk` (bulk mode), `fetchLCs`, `onConfirm`, `onClose`. The modal is open when `participant` or `bulk` is set.

- **Bulk mode** (from Proceed). It shows "N Selected → Target LC name" and a **View / Hide Selected Participants** toggle. The list is paged 5 per page with `PaginationControls`. Buttons: **Cancel** and **Execute Reassignment**. Target and reason come from `bulk`.
- **Single mode** (from a row). It shows the current LC with site and province and a "Transferring" badge, then province and site selects. After that comes the **New Linkage Champion** `PaginatedSelect`, which uses `fetchTargetLCs`: the shared `fetchLCs` with the modal's province and site, **minus the participant's current LC**. Last is the Reason select. Buttons: **Cancel** and **Confirm Reassignment**. `canConfirm = !!participant && !!targetLc && !submitting`.
- **`handleConfirm`:**
  ```ts
  setSubmitting(true);
  const ok = await onConfirm?.({
    participants: bulk ? bulk.participants : [participant!],
    targetLcId:   bulk ? bulk.id : targetLc,
    reason:       bulk?.reason || reason,
  });
  if (ok !== false) onClose();           // stays open when handleReassign returned false
  finally { setSubmitting(false) }
  ```
- Province and site changes clear the chosen LC. The form resets when a different participant is opened.

### 2.6 Service layer

**`services/apiEndpoints.ts`**
```ts
REASSIGN_PARTICIPANTS: `${prefix}/brac-utility/v1/reassignment/start`,   // prefix = '/api'
```
This is the only reassignment endpoint constant. The older `REASSIGNMENT_LOGS` constant is gone.

**`services/assignUsersService.ts` → `reassignParticipants(payload)`**

```ts
const sources = new Set(payload.participants.map(p => p.sourceLcId));
const common  = sources.size === 1 ? [...sources][0] : undefined;
api.post(API_ENDPOINTS.REASSIGN_PARTICIPANTS, {
  ...(common ? { sourceLcId: common } : {}),     // top-level source when all share one
  targetLcId, reason,
  participants: payload.participants.map(p => (common ? { participantId: p.participantId } : p)),
});
```

- If all participants share a source LC, it is sent once at the top level. Otherwise each participant carries its own `sourceLcId`.
- If the response `result.status !== 'processing'` it returns `result`.
- If the API answered **202** (`processing`), the function does **not poll**. The rows still `INITIATED` become `FAILED` with the error "Reassignment is still processing", and a summary is built.
- If `succeeded === 0` it throws `Object.assign(new Error('REASSIGNMENT_FAILED'), { data: { result: summary } })`. This is the same shape the 409 error has, so `handleReassign` reads both identically.
- The interface `ReassignParticipantsResult` has `batchId`, `total`, `succeeded`, `failed` and `participants[{ participantId, status: 'SUCCESS'|'FAILED', error }]`.

**Existing loaders reused.**

| Function | Endpoint | Used for |
|---|---|---|
| `getMappedLCsForSupervisor` | `GET /api/project/v1/programUsers/entities` (`userId=<supervisor>&type=org_admin`) | A supervisor's coaches |
| `getMappedParticipantsForLC` | `GET /api/project/v1/programUsers/entities` (`userId=<LC>&type=user`) | An LC's participants |
| `getParticipants` | `POST /api/project/v1/programUsers/search` | LC `overview.assigned` and `entities` in bulk |
| `getSupervisorsByProvince` | `POST /api/user/v1/account/search?type=tenant_admin` | Supervisor list in Step 2 |
| `getUsersList` | `POST /api/user/v1/account/search` (`type=org_admin`) | Admin's LC list |

**Headers and errors.** The shared axios instance (`services/api.ts`) adds the auth headers: `Authorization: Bearer`, `x-auth-token`, plus tenant headers. A 401 triggers a token refresh and a retry. Other errors become an `Error` whose `data` is the raw response body. That is why `handleReassign` reads `error.data.result`.

### 2.7 How duplicate API calls and selection problems were addressed (CODE-REVIEWED)

| Problem | Fix in code |
|---|---|
| Many requests when the screen opened (one per LC, repeated by Step 1, Step 2 and the modal) | `loadLinkageChampions` has one 30 s shared promise cache. LC data comes from **one** bulk `programUsers/search` call instead of a fan-out per LC. |
| Provinces and sites fetched several times by different components | `shareRecent()` in `usersService.ts` shares one in-flight request and its result for 30 s. Failures and empty results are not kept. |
| Participant details re-fetched on every paging, filter or re-render | `detailsRef` plus `detailsSigRef`. There is one `entities` call per selected LC and membership signature. |
| Filter modal triggering participant requests | `fetchLCs` uses one account-search call per page. It never triggers the per-LC participant requests, and `dependencyKey` limits re-queries to scope changes. |
| Checkbox click was swallowed (row handler fired after the checkbox and flipped the state back, leaving it unchecked) | The `Pressable` owns the click. The `Checkbox` only draws `checked`, with `pointerEvents="none"`. `markInnerPress` prevents the row handler from also firing. |
| Reassigning N participants cost N calls, or one call per source | A single request carries every participant, each with its own `sourceLcId`. |

None of these was measured in a browser network tab. The status of each is *implemented and code-reviewed* (§8).

### 2.8 Role-based behaviour in the frontend

| Role | Frontend behaviour |
|---|---|
| **Admin** | Sees all LCs (`getUsersList`, first 100). The supervisor filter is visible in Step 2. Starts on the `LC_TO_SUPERVISOR` tab. |
| **Supervisor** | `supervisorId` is set, so LCs come only from `getMappedLCsForSupervisor`, which means only that supervisor's coaches. The supervisor filter is hidden. Starts on `PARTICIPANT_TO_LC`, and the *LC to Supervisor* button is hidden. |
| **Coach (LC)** | No `assign-users` route for role `lc` in `AppNavigator.tsx`, so the screen is not reachable. |

`AuthContext.determineUserRole` now checks LC roles before mentor roles, because there is no mentor-only navigator. A user with both LC and mentor roles must land in the LC app. It is a side change, not part of the feature logic.

---

## 3. Backend documentation

### 3.1 Services involved and why each is needed

| Service | Responsibility in this feature | Changed? | Store |
|---|---|---|---|
| **Gateway** (`interface-service`) | Entry point. It forwards `/brac-utility/*` to the utility service. | Local-dev code only (§3.5) | none |
| **Utility service** (`brac-utility-service`) | Public API, authorization, audit log, Kafka producer and consumer, and the call into the project service. | **Yes, main work** | **PostgreSQL** |
| **Project service** | Internal endpoint that actually moves participants between LCs. | **Yes** | **MongoDB** |
| **User service** | `GET /v1/user/read` identifies the caller. `accountSearch` (called by the project service) proves the target is an LC. | No | none touched |
| Entity-management, samiksha | Not involved. The entity ids stored in `entities` are not changed. | No | none |

The reason for this split:
- Participant mapping data lives in the project service's MongoDB, so only the project service may edit it.
- The audit trail and asynchronous workflow live in the utility service, which already owns PostgreSQL and a Kafka consumer.
- The portal talks only to the utility service.

### 3.2 Utility service

**Routing: `routes/index.js` [modified].** The generic router `/:version/:controller/:method` used to register only `APPLICATION_BASE_URL` (`/utility/` in the local `.env`). It now registers `[APPLICATION_BASE_URL, '/brac-utility/']`, with duplicates removed. This is why the gateway can forward `/brac-utility/v1/reassignment/start` unchanged. **All** utility controllers become reachable under `/brac-utility/` as a side effect. Responses with status 200/201/202 are sent directly. Any other status goes to the global error handler, which writes the controller's `data` into the JSON field `result`. That is how the 409 body ends up in `result`.

**Controller: `controllers/v1/reassignment.js` [new].**
- `ALLOWED_ROLES = ['admin', 'tenant_admin']` (from `constants/roles.js`).
- `authorize(req)`: token comes from `x-auth-token`, with a fallback to `Authorization: Bearer`. Then:

  | Case | Response |
  |---|---|
  | No token | 401 `UNAUTHORIZED_REQUEST` |
  | `userService.getCaller` throws | 502 `USER_SERVICE_UNAVAILABLE` |
  | `getCaller` returns `null` | 401 `UNAUTHORIZED_REQUEST` |
  | Role not in `ALLOWED_ROLES` | 403 `FORBIDDEN_ROLE` |

- `start(req)`:
  1. `authorize`.
  2. Build `participants` from either the new shape `participants:[{participantId, sourceLcId?}]`, or the legacy shape `participantIds:[...]` with a common `sourceLcId`. Each participant's `sourceLcId` falls back to the top-level one.
  3. 400 if there is no `targetLcId`, the list is empty, or any entry lacks a `participantId` or `sourceLcId`. 400 also if `meta` is not a plain object.
  4. `reassignmentService.start(...)`. If the result is `pending`, `waitForBatch(batchId, tenantCode, REASSIGNMENT_WAIT_MS || 20000)`.
  5. Mapping:

  | Condition | Response |
  |---|---|
  | Still pending after the wait | **202** `REASSIGNMENT_QUEUED`, `result` |
  | `succeeded == 0` | **409** `REASSIGNMENT_FAILED`, `data: result` (appears as `result`) |
  | Otherwise | **200** `REASSIGNMENT_COMPLETED`, or `REASSIGNMENT_PARTIALLY_COMPLETED` if `failed > 0` |
  | Service error with `statusCode >= 500` | `SERVER_ERROR` |
  | Service error with another `statusCode` | `CLIENT_ERROR` (for example 400 and 503) |
  | Unknown error | re-thrown, so the global handler answers 500 |

- There is **no `list` method**. The earlier list endpoint was removed (§4.2).
- No validator file exists for `reassignment`, so the generic validator middleware lets the request through. Validation is inside the controller.

**Service: `services/reassignmentService.js` [new].**

Constants:
```js
STATUS = { INITIATED:'INITIATED', SUCCESS:'SUCCESS', FAILED:'FAILED' }
EVENT  = { REQUESTED:'PARTICIPANT_REASSIGNMENT_REQUESTED', COMPLETED:'PARTICIPANT_REASSIGNMENT_COMPLETED' }
topic  = process.env.REASSIGNMENT_KAFKA_TOPIC || 'brac.participant.reassignment'
```

- `publish(event, key)` uses the shared producer (`getProducer`, exported from `emailService.js`). It sends `{ key: String(key), value: JSON }`. It throws when Kafka is unavailable.
- `summarise(batchId, tenantCode)` reads the batch's rows and returns:
  ```
  { batchId, status: pending ? 'processing' : 'completed', total, succeeded, failed, pending, participants:[{participantId,status,error}] }
  ```
  `pending = total − succeeded − failed`, which is the count of `INITIATED` rows.
- **`start({ caller, targetLcId, participants, reason, meta })`:**
  1. **De-duplicate** participants with `new Map(participants.map(p => [String(participantId), String(sourceLcId)]))`. A participant listed twice is moved once, and the first entry wins.
  2. If any entry's `sourceLcId === targetLcId`, throw 400 `Source and target Linkage Champion must differ`. The whole request is rejected.
  3. `batchId = randomUUID()`. All rows of this request share it, even across several source LCs.
  4. `supervisorId = caller has 'tenant_admin' AND not 'admin' ? caller.id : undefined`. This is the backend scope switch. It tells the project service to enforce the supervisor check.
  5. `extra = { ...meta, callerRoles: caller.roles }`. `logMeta = extra` (never empty in practice because `callerRoles` is always added).
  6. `ReassignmentLog.bulkCreate(...)`, one row per participant: `status INITIATED`, `originalId = its source`, `targetId`, `createdBy = caller.id`, `reason: reason || null`, `meta: logMeta`. This happens **before** publishing, so a crash still leaves a trace.
  7. `publish(REQUESTED event)` with key = the first participant's source LC. The event carries `eventId`, `eventType`, `tenantCode`, `batchId`, `sourceLcId` (the common source, or `null` if the batch has several), `targetLcId`, `participantIds`, `reason`, `requestedBy`, `supervisorId` and `occurredAt`.
  8. On a publish failure: `ReassignmentLog.update({ status:'FAILED', error:'Could not queue reassignment: …', updatedBy }, { where:{ batchId, status:'INITIATED' } })`, then throw 503 `REASSIGNMENT_QUEUE_UNAVAILABLE`.
  9. Return `summarise(...)`. All rows are pending at this point.
- **`handleEvent(event)`** (run by the Kafka consumer):
  1. Ignore events whose `eventType` is not `REQUESTED`.
  2. Load rows with `{ batchId, tenantCode, status:'INITIATED' }`. If there are none, return `{ skipped }`. **Idempotency:** a redelivered event finds nothing to do once rows are final.
  3. **The rows, not the message, are the source of truth** for what to move. Rows are grouped by `originalId`.
  4. For **each source LC**, call `projectService.reassignParticipants({ tenantCode, sourceLcId, targetLcId, participantIds, requestedBy, supervisorId })`. `supervisorId` and `requestedBy` come from the event. `outcome.moved` ids become `SUCCESS`. `outcome.failed` entries become `FAILED` with their `reason`. If the call **throws**, only that source's participants become `FAILED` with the error message, and the other sources in the batch are still processed.
  5. For each row, `row.update({ status, error, updatedBy: requestedBy })`. A row with no result becomes `FAILED` with "Participant was not processed".
  6. `summarise`, then publish the `COMPLETED` event. A failure here is only logged and never retried, because the logs are already final.
- **`waitForBatch(batchId, tenantCode, timeoutMs, intervalMs = 250)`** polls `summarise` until no row is pending or the timeout passes.

**Other utility files.**
- `services/projectService.js` [modified]: `request()` now accepts a `body`. New `reassignParticipants(...)` requires `GLOBAL_LC_PROGRAM_ID` and sends `POST /project/v1/programUsers/reassign` with body `{ tenantId, programId, sourceLcId, targetLcId, participantIds, supervisorId, requestedBy }`. Headers are `tenantId` and `internal-access-token`. The timeout is 10 s by default (`PROJECT_SERVICE_TIMEOUT_MS`). A call fails if `!res.ok` or the body status is ≥ 400. It returns `json.result` (`{ moved, failed }`).
- `services/userService.js` [modified]: new `getCaller(accessToken)` calls `GET {USER_SERVICE_URL}/v1/user/read` with `x-auth-token` (the user service ignores `Authorization` here). 401 or 403 gives `null`. Another non-OK status throws. Success gives `{ id, tenantCode: user.tenant_code, roles }`, where `roles` are all `organizations[].roles[].title`.
- `configs/kafka.js` [modified]: the consumer subscribes to `KAFKA_TOPICS ∪ {reassignment topic}`. A message on the reassignment topic goes to `reassignmentService.handleEvent` and then `return`s, which skips the sync-engine code. On error it logs and **re-throws**, so Kafka redelivers.
- `services/emailService.js` [modified]: the export list now includes `getProducer`.
- `envVariables.js` [modified]: optional `REASSIGNMENT_KAFKA_TOPIC` (default `brac.participant.reassignment`) and `REASSIGNMENT_WAIT_MS` (default `20000`).
- `database/models/reassignmentLog.js` and three migrations [new]: see §5.2.
- `test/reassignment.test.js` [new]: see §8.1.

### 3.3 Project service

| File | Change |
|---|---|
| `controllers/v1/programUsers.js` | **New** `reassign(req)`. It rejects with 400 on `req.validationErrors()`, calls `programUsersHelper.reassignParticipants(req.body)`, and rejects with `{status, message}` if `!result.success`. Otherwise it resolves `result`. |
| `module/programUsers/validator/v1.js` | **New** rules `reassign`: `tenantId`, `sourceLcId`, `targetLcId` required; `participantIds` a non-empty array; `programId` or `programExternalId` required. `REASSIGNED` added to the valid status list. |
| `generics/middleware/authenticator.js` | `'/programUsers/reassign'` added to `internalAccessApiPaths`. The header `internal-access-token` must equal `INTERNAL_ACCESS_TOKEN`. |
| `module/programUsers/helper.js` | **New** `static async reassignParticipants(bodyData)` (§3.3.1). |
| `models/programUsers.js` | `REASSIGNED` added to the `status` enum. |
| `generics/services/programUsers.js` | `REASSIGNED` entries are hidden from the entities list unless a status filter asks for them. `_updateOverviewAsync` now counts `reassigned` separately and excludes `REASSIGNED` from `overview.assigned`. |
| `databaseQueries/programUsers.js` | `updateEntity` ignores `REASSIGNED` entries, using `$elemMatch` with `status: { $ne: 'REASSIGNED' }`. History entries are never updated. |
| `module/userProjects/helper.js` | Progress update: if the matched entity is `REASSIGNED`, it looks up the participant's current LC (`hierarchy` level 0) and updates that LC's entry instead. |
| `package.json` | `UU`, **an unresolved merge conflict that must be fixed**. |

The route is the generic `/project/v1/programUsers/reassign`, so no route file changed. It is **not** exposed through the gateway for browsers. Only the utility service calls it.

#### 3.3.1 `ProgramUsersHelper.reassignParticipants`, in order

1. **Setup.** Read inputs. De-duplicate `participantIds` as strings. `fail(status, message)` is a small helper that builds the error result.
2. **Same-LC guard.** `sourceLcId === targetLcId` gives 400.
3. **Programme check.** `checkProgramExists` gives 404 `Program not found`.
4. **Source check.** `findDoc(sourceLcId)` must exist, otherwise 404 `Source Linkage Champion not found in the programme`.
5. **Target must be an LC.** `userService.accountSearch([targetLcId], tenantId, …)`. The user must have a role titled `org_admin`, otherwise 404 `Target is not a Linkage Champion of the tenant`. The source is not role-checked.
6. **Empty target LC.** If the target has no `programUsers` document, an empty one is created with `$setOnInsert` and `upsert`. It has `entities: []`, `overview:{assigned:0}`, `status:'ACTIVE'`, and a **copy of the source LC's `hierarchy`**. That way moved participants do not lose the supervisor levels above the LC.
7. **Supervisor scope check** (only when `supervisorId` is present, meaning the caller is a supervisor and not an admin). Level 0 of both LCs' `hierarchy` must equal `supervisorId`. Otherwise 403 `Both Linkage Champions must be mapped to the supervisor`.
8. **New hierarchy for participants:** `[{ level:0, id:targetLcId }, ...target.hierarchy shifted by +1]`. Level 0 is the new coach and level 1 is that coach's supervisor.
9. **Per participant** (sequential `for…of`). Failures are recorded per participant, and the loop continues:
   1. Load the participant's own `programUsers` doc.
   2. `alreadyInTarget`: does the target already hold a **non-REASSIGNED** entry for this participant? If so, fail with `Participant is already assigned to the target Linkage Champion`.
   3. `current`: find the entity in the **source LC's** `entities` with `status != 'REASSIGNED'`, using the projection `'entities.$'`. If the participant doc or that entity is missing, fail with `Participant is not assigned to the source Linkage Champion`.
   4. **Target add.** `$push` the whole entity object into the target's `entities`, guarded by `'entities.userId': { $ne: participantId }`. If that matched nothing, the target may already hold an old `REASSIGNED` entry for this participant (they came back). In that case the old entry is **overwritten in place** with `$set 'entities.$[e]'` using `arrayFilters` (`REASSIGNED` only), and `revivedOnTarget = true`.
   5. **Source mark.** `$set 'entities.$[e].status': 'REASSIGNED'` with `arrayFilters` (`userId` match and status not `REASSIGNED`). The entry is **kept**, only its status flips.
   6. **Participant hierarchy.** `$set hierarchy: newHierarchy` on the participant's own doc.
   7. `moved.push(participantId)`.
   8. `catch`: a compensating rollback for this participant only. It restores the source status to the saved `entity.status`, pulls (or re-marks) the target entry, and restores `oldHierarchy`. Rollback errors are logged. The participant goes to `failed` with the error message.
10. **Recount.** If anything moved, `_updateOverviewAsync` runs for both the source and target LC documents.
11. **Return.** `{ success:true, status:200, message: failed.length ? 'Participants reassigned partially' : 'Participants reassigned successfully', result:{ moved, failed } }`. An unexpected exception gives `fail(500, …)`.

**Multiple participants and multiple source LCs.** The project service handles one `source → target` pair per call, for any number of participants. The utility service groups by source and makes one call per source. Each participant's moved/failed outcome is therefore independent. A mixed batch can finish `SUCCESS`, `SUCCESS`, `FAILED`.

### 3.4 Error handling and success/failure tracking

| Level | Mechanism |
|---|---|
| Request validation | Controller returns 400 before anything is written. |
| Authorization | 401, 403 or 502 before anything is written. |
| Same source and target | 400 from the service. A DB `CHECK` also rejects `original_id = target_id`. |
| Queue unavailable | Rows closed as `FAILED` with an error, then API 503. |
| Project service call fails or throws | Only that source's participants are `FAILED`, with the error text. |
| Per-participant failure | Reason string stored in `reassignment_logs.error`. |
| MongoDB partial failure | Per-participant compensating rollback in the helper. |
| Kafka redelivery | Only `INITIATED` rows are processed, so it is idempotent. |
| Missing `COMPLETED` event | Logged only. Logs are already final. |
| Wait timeout | 202. Rows stay `INITIATED` and the consumer still finishes them later. |

### 3.5 Gateway (interface service)

**Local-development edits (uncommitted):**
- `src/app.js`: strips a leading `/api` from the URL (the deployed reverse proxy normally does this), and forwards `/brac-utility/*` unchanged to `BRAC_UTILITY_SERVICE_BASE_URL` (`http://localhost:4005`).
- `src/package.json`: dependency version bumps (`elevate-mentoring` and others).
- `src/configs/routesConfigs/` is untracked.

These are local plumbing. They are **not** feature logic and should not ship with it. The deployed gateway route for `/brac-utility` is not part of this repository.

---

## 4. API documentation

### 4.0 APIs involved

| # | API | Called by | Status |
|---|---|---|---|
| 1 | `POST /brac-utility/v1/reassignment/start` | Portal | **New, the only new browser-facing API** |
| 2 | `POST /project/v1/programUsers/reassign` | Utility Kafka consumer | **New, internal** |
| 3 | `GET {user}/v1/user/read` | Utility `getCaller` | Existing endpoint, new client call |
| 4 | `accountSearch` (user service helper) | Project service | Existing |
| 5 | `GET /api/project/v1/programUsers/entities` | Portal loaders | Existing |
| 6 | `POST /api/project/v1/programUsers/search` | Portal `getParticipants` | Existing |
| 7 | `POST /api/user/v1/account/search` | Portal LC and supervisor lists | Existing |

### 4.1 `POST /brac-utility/v1/reassignment/start` (main endpoint)

| Item | Value |
|---|---|
| Method | `POST` |
| Local URL (via gateway, as the portal calls it) | `http://localhost:3567/api/brac-utility/v1/reassignment/start` |
| Gateway after stripping `/api` | `http://localhost:3567/brac-utility/v1/reassignment/start` |
| Direct to the utility service | `http://localhost:4005/brac-utility/v1/reassignment/start` (the legacy base `http://localhost:4005/utility/v1/reassignment/start` also works) |
| Frontend constant | `API_ENDPOINTS.REASSIGN_PARTICIPANTS` in `src/services/apiEndpoints.ts` |
| Frontend caller | `reassignParticipants()` in `src/services/assignUsersService.ts`, called from `handleReassign` |
| Backend route | Generic router `/:version/:controller/:method`. This is `v1` / `reassignment` / `start`. |
| Controller | `brac-utility-service/src/controllers/v1/reassignment.js` → `start` |
| Service | `reassignmentService.start` (+ `waitForBatch`) |
| Auth | The user access token in `x-auth-token` (the portal also sends `Authorization: Bearer`). The caller must have role `admin` or `tenant_admin`. |
| Headers | `Content-Type: application/json`, `x-auth-token: <JWT>` |
| When called | Once per click on **Execute Reassignment** or **Confirm Reassignment**. Never on Proceed. |

**Request body**

| Field | Type | Required | Meaning |
|---|---|---|---|
| `targetLcId` | string | yes | Destination LC (coach) user id. |
| `participants` | array | yes, non-empty | `[{ participantId, sourceLcId? }]`. |
| `participants[].participantId` | string | yes | The participant's user id. |
| `participants[].sourceLcId` | string | yes (own or common) | LC the participant moves from. |
| `sourceLcId` | string | optional | Common source applied to entries without their own. |
| `reason` | string | optional | The reason **key**, for example `workload_rebalancing`. Stored in the `reason` column. |
| `meta` | object | optional | Extra information, merged into the `meta` column. The portal does not send it. |
| `participantIds` | string[] | legacy | Older shape, accepted with a common `sourceLcId`. The portal does not use it. |

**Sample request (portal shape, one common source)**
```json
{
  "sourceLcId": "5182",
  "targetLcId": "3980",
  "reason": "workload_rebalancing",
  "participants": [
    { "participantId": "4591" },
    { "participantId": "4677" }
  ]
}
```

**Sample request (several sources, as in real batch `7ccd2bc4…`)**
```json
{
  "targetLcId": "3980",
  "reason": "workload_rebalancing",
  "participants": [
    { "participantId": "4684", "sourceLcId": "3379" },
    { "participantId": "3186", "sourceLcId": "4972" },
    { "participantId": "4677", "sourceLcId": "5182" },
    { "participantId": "4591", "sourceLcId": "5182" }
  ]
}
```

**Response fields (the `result` object)**

| Field | Meaning |
|---|---|
| `batchId` | UUID shared by every row of this request. It is the `batch_id` in PostgreSQL. |
| `status` | `processing` while any row is `INITIATED`, otherwise `completed`. |
| `total` | Number of **unique** participants after de-duplication. |
| `succeeded` | Rows with status `SUCCESS`. |
| `failed` | Rows with status `FAILED`. |
| `pending` | Rows still `INITIATED` (`total − succeeded − failed`). Non-zero only with a 202. |
| `participants[]` | `{ participantId, status: INITIATED\|SUCCESS\|FAILED, error }`, one per participant, ordered by row id. |

**Sample success (HTTP 200)**
```json
{
  "responseCode": "OK",
  "message": "REASSIGNMENT_COMPLETED",
  "result": {
    "batchId": "7ccd2bc4-…",
    "status": "completed",
    "total": 4, "succeeded": 4, "failed": 0, "pending": 0,
    "participants": [
      { "participantId": "4684", "status": "SUCCESS", "error": null },
      { "participantId": "3186", "status": "SUCCESS", "error": null },
      { "participantId": "4677", "status": "SUCCESS", "error": null },
      { "participantId": "4591", "status": "SUCCESS", "error": null }
    ]
  }
}
```
The batch ids, participant ids and per-participant outcomes are real (from the local DB). The JSON envelope is built from the controller code and was not captured live. The message is `REASSIGNMENT_PARTIALLY_COMPLETED` when `failed > 0` and `succeeded > 0`.

**Sample failure (HTTP 409, all participants failed)**
```json
{
  "responseCode": "CLIENT_ERROR",
  "message": "REASSIGNMENT_FAILED",
  "result": {
    "batchId": "57f87d95-…",
    "status": "completed",
    "total": 1, "succeeded": 0, "failed": 1, "pending": 0,
    "participants": [
      { "participantId": "3466", "status": "FAILED",
        "error": "Participant is not assigned to the source Linkage Champion" }
    ]
  }
}
```
The error text is real (the same text is stored in five local log rows). The envelope is built from the code.

**Other responses**

| HTTP | `message` | When |
|---|---|---|
| 202 | `REASSIGNMENT_QUEUED` | Still `processing` after `REASSIGNMENT_WAIT_MS` (default 20 s). The consumer continues. |
| 400 | text | Missing `targetLcId`, empty or invalid `participants`, `meta` not an object, or a participant whose source equals the target. |
| 401 | `UNAUTHORIZED_REQUEST` | No token or invalid token. **LOCALLY EXECUTED** (§8). |
| 403 | `FORBIDDEN_ROLE` | Role is not admin or supervisor (for example coach). |
| 502 | `USER_SERVICE_UNAVAILABLE` | The user service is unreachable. |
| 503 | `REASSIGNMENT_QUEUE_UNAVAILABLE` | Kafka publish failed. The rows are closed as `FAILED`. |

**How the portal reads the result.** On 200 the body's `result` is used. On 409 the portal's error wrapper stores the body as `error.data`, and `handleReassign` reads `error.data.result.succeeded` and `.failed` for exact counts. On 202 the service function treats unfinished rows as failed (§2.6).

### 4.2 Removed endpoint (not an active API)

`GET /brac-utility/v1/reassignment/list` and its frontend constant `REASSIGNMENT_LOGS` existed in an earlier version and **are no longer in the code**. A repo-wide search found no reference. I confirmed `GET http://localhost:4005/brac-utility/v1/reassignment/list` returns **404** `Requested resource not found!`. The portal no longer polls. It reads the final result from the `start` response.

### 4.3 `POST /project/v1/programUsers/reassign` (internal)

| Item | Value |
|---|---|
| URL | `{PROJECT_SERVICE_URL}/project/v1/programUsers/reassign`, local `http://localhost:5003/…` |
| Called by | `projectService.reassignParticipants` inside the utility consumer. **Not called by the portal.** |
| Backend | `controllers/v1/programUsers.js → reassign`, then `ProgramUsersHelper.reassignParticipants` |
| Auth | Header `internal-access-token` equal to `INTERNAL_ACCESS_TOKEN`. The path is in `internalAccessApiPaths`. A user token is not required. |
| Headers | `Content-Type`, `tenantId`, `internal-access-token` |

Body:
```json
{
  "tenantId": "brac",
  "programId": "6952469bd9f179bdf8abe717",
  "sourceLcId": "5182",
  "targetLcId": "3980",
  "participantIds": ["4591", "4677"],
  "supervisorId": "3168",
  "requestedBy": "3168"
}
```
`supervisorId` is absent when the caller is an admin. Success response (the router wraps the controller result):
```json
{ "message": "Participants reassigned successfully", "status": 200,
  "result": { "moved": ["4591","4677"], "failed": [] } }
```
Partial case: `result.failed` is `[{ "participantId": "…", "reason": "Participant is not assigned to the source Linkage Champion" }]`.

Call-level failures: 400 (validation, same LC), 401 (bad internal token), 403 (supervisor scope), 404 (programme not found, source not found, target not an LC), 500.

Per-participant reasons: `Participant is not assigned to the source Linkage Champion`, `Participant is already assigned to the target Linkage Champion`, or the thrown error message.

### 4.4 Existing APIs the feature relies on

`GET /api/project/v1/programUsers/entities` returns a user's `entities`. A supervisor's coaches are read from the supervisor's `entities` with `type=org_admin`. A coach's participants are read with `type=user`. REASSIGNED entries are now excluded here unless a `status` filter requests them. `POST …/programUsers/search` returns LC documents including `overview` and `entities`, and the portal filters `REASSIGNED` on its side too. `POST /api/user/v1/account/search` lists coaches (`type=org_admin`) and supervisors (`type=tenant_admin`). `GET {user}/v1/user/read` returns the caller's id, `tenant_code` and role titles.

---

## 5. Database documentation

| Service | Database | Library | Purpose |
|---|---|---|---|
| Utility service | **PostgreSQL** `brac_utility_local` | Sequelize | `reassignment_logs`: audit and status of each request |
| Project service | **MongoDB** `qa-project` | mongoose | `programUsers`: who is mapped to whom |

### 5.1 MongoDB

**Connection:** `mongodb://localhost:27017/`, database **`qa-project`**, collection **`programUsers`**. At the time of inspection it held 943 documents.

One document exists per user per programme. LCs, supervisors and participants all have one. The unique index is `{ userId:1, programId:1 }`. Other indexes include `{ "hierarchy.id":1 }` and `{ programId:1, status:1 }`.

**Important fields**

| Field | Meaning |
|---|---|
| `userId` | User id as a string. |
| `programId` | The global LC programme (`6952469bd9f179bdf8abe717` locally). |
| `hierarchy` | `[{ level, id }]`. **Level 0 = direct manager**, level 1 = manager's manager. For a participant, level 0 is their LC and level 1 is the LC's supervisor. For an LC, level 0 is its supervisor. |
| `entities` | **For LCs and supervisors: the people they manage.** A materialised list that the UI reads (for example the participants of LC X come from LC X's `entities`). Each element is `{ userId, name, entityId, status, … }`. It can also carry onboarding and progress data such as `onBoardingProgress`, `consentFiles`, `slaFiles`, `idpProgress`. |
| `overview` | Counts on an LC document: `assigned`, `notonboarded`, `onboarded`, `inprogress`, `completed`, `graduated`, `droppedout`, `not_eligible`, **`reassigned`**, `lastModified`, `lastRecalculated`. |
| `status` | The document's own status (enum, now including `REASSIGNED`). |
| `tenantId`, `orgId`, `createdBy`, `updatedBy`, `createdAt`, `updatedAt` | Standard metadata. |

**How reassignment updates the records.** Participant P moves from LC1 (source) to LC2 (target):

1. **LC2 (destination)**: the whole `entities` element of P (with all its data and its current status) is **pushed** into LC2's `entities`.
2. **LC1 (source)**: P's element is **not removed**. Only `status` is set to `REASSIGNED`. It stays as history.
3. **P's own document**: `hierarchy` becomes `[{level:0,id:LC2}, …LC2's chain shifted by one level]`.
4. **LC1 and LC2**: `overview` is recomputed from their `entities`.

**The `REASSIGNED` status.** It is a marker that this entry is history of a participant who now belongs to another coach. Consequences, all implemented in the project service:
- It is excluded from `overview.assigned` and counted in `overview.reassigned`.
- It is hidden from the entities list unless a `status` filter asks for it.
- `updateEntity` and the project-progress update never touch it.
- The portal also drops it when building LC lists, so "active participants" counts exclude it.

**Existing statuses are preserved.** The entity object is copied unchanged to the target. `NOT_ONBOARDED`, `ONBOARDED`, `IN_PROGRESS` and any other status therefore arrive at the target exactly as they were. Only the *source copy* is overwritten with `REASSIGNED`. The participant's own document `status` is not modified.

**Before and after.** Real local data, participant `3466` ("Aiden Markramup", `IN_PROGRESS`), batch `0ed2ad1a`, moved from LC `5182` to LC `5345`. Large sub-objects are abbreviated.

*Before* (reconstructed from the code and the final data. The pre-move state was not captured):
```jsonc
// LC 5182 (source)             entities[ { userId:"3466", status:"IN_PROGRESS", onBoardingProgress:{…}, … } ]
// LC 5345 (destination)        entities[ …no entry for 3466… ]
// participant 3466             hierarchy: [ { level:0, id:"5182" } ]
```

*After* (observed in the database):
```jsonc
// LC 5182 (source) – entry kept as history
{ "userId": "3466", "name": "Aiden Markramup", "entityId": "69ca53b3bad813001447285a",
  "status": "REASSIGNED",                       // ← only this changed
  "onBoardedProjectId": "69fb0654…", "onBoardingProgress": { "completionPercentage": 100, … },
  "consentFiles": [...], "slaFiles": [...], "idpProgress": {…} }

// LC 5345 (destination) – full copy, status preserved
{ "userId": "3466", "name": "Aiden Markramup", "entityId": "69ca53b3bad813001447285a",
  "status": "IN_PROGRESS",                      // ← preserved
  "onBoardedProjectId": "69fb0654…", "onBoardingProgress": { "completionPercentage": 100, … },
  "consentFiles": [...], "slaFiles": [...], "idpProgress": {…} }

// participant 3466 (own document)
{ "userId": "3466", "status": "IN_PROGRESS", "hierarchy": [ { "level": 0, "id": "5345" } ] }

// LC 5182 overview after the recount: assigned:1, notonboarded:1, inprogress:0, reassigned:4
// LC 5345 overview after the recount: assigned:4, notonboarded:3, inprogress:1, reassigned:2
```
These `overview` values were read after later reassignments in the same session, so they include other moves.

A second real example, a `NOT_ONBOARDED` participant: `4591` was moved from `5182` to `3980` in the last batch. LC `5182` holds `{userId:"4591", status:"REASSIGNED"}`. LC `3980` holds `{userId:"4591", status:"NOT_ONBOARDED"}`. The participant's hierarchy is `[[0,"3980"],[1,"3979"]]`. Level 1 `3979` is LC 3980's supervisor, which confirms the chain-shift logic.

### 5.2 PostgreSQL

**Database** `brac_utility_local`, table **`public.reassignment_logs`**, created by Sequelize migrations in `brac-utility-service/src/database/migrations/`:

| Migration | What it does |
|---|---|
| `20261127000000-create-reassignment-logs.js` | Creates the table, the lowercase status `CHECK`, the "LCs differ" `CHECK` and five indexes. |
| `20261201000000-add-reason-to-reassignment-logs.js` | Adds `reason VARCHAR(100)` (nullable). Makes `meta` nullable with default `NULL`. Backfills `reason = meta->>'reason'` and strips it from `meta`, with an emptied `meta` becoming `NULL`. |
| `20261201010000-uppercase-reassignment-log-status.js` | Drops the old status check. Runs `UPDATE … SET status = UPPER(status)`. Sets the default to `'INITIATED'`. Adds the new check `status IN ('INITIATED','SUCCESS','FAILED')`. |

**Why the table exists.** It is the audit trail and the workflow state of every reassignment request. It records who moved whom, from where, to where, why, and whether it worked, with the error text on failure. MongoDB holds only the *current* mapping and cannot answer that history. The same rows are also how the waiting API call and the Kafka consumer coordinate.

Model: `database/models/reassignmentLog.js` (`tableName: 'reassignment_logs'`, Sequelize `underscored` maps `batchId` to `batch_id`).

**Actual structure** (from `\d reassignment_logs` on the local database):

| Column | Type | Nullable | Default | Purpose |
|---|---|---|---|---|
| `id` | `bigint` | no | `nextval(reassignment_logs_id_seq)` | **Primary key** (`reassignment_logs_pkey`). |
| `batch_id` | `uuid` | no | none | Shared by all rows created by one API request. |
| `tenant_code` | `varchar(100)` | no | none | Tenant. Reads are scoped by it. |
| `original_id` | `varchar(100)` | no | none | **Source** LC user id. |
| `target_id` | `varchar(100)` | no | none | **Destination** LC user id. |
| `participant_id` | `varchar(100)` | no | none | The participant moved. |
| `event_type` | `varchar(50)` | no | `'PARTICIPANT_REASSIGNMENT'` | Type tag. |
| `status` | `varchar(20)` | no | `'INITIATED'` | `INITIATED`, `SUCCESS` or `FAILED`. |
| `error` | `text` | yes | none | Failure reason. `NULL` on success and while `INITIATED`. |
| `created_by` | `varchar(100)` | no | none | Id of the admin or supervisor who started it. |
| `updated_by` | `varchar(100)` | yes | none | Set by the consumer to `requestedBy` when the row is finalised. |
| `meta` | `jsonb` | yes | `NULL` | Extra information (below). |
| `created_at` | `timestamptz` | no | `now()` | Row creation. |
| `updated_at` | `timestamptz` | no | `now()` | Last update. |
| `reason` | `varchar(100)` | yes | none | The reason **key** chosen in the UI. |

**Constraints and indexes**
- Primary key: `id`.
- `reassignment_logs_status_check`: `status` must be `INITIATED`, `SUCCESS` or `FAILED`.
- `reassignment_logs_lc_differs_check`: `original_id <> target_id`.
- Indexes: `reassignment_logs_batch_idx (batch_id)`, `_participant_idx (tenant_code, participant_id, created_at)`, `_original_idx (tenant_code, original_id)`, `_target_idx (tenant_code, target_id)`, `_status_idx (status, created_at)`.
- There is **no unique constraint**. The same participant can have many rows (a history of moves and of failed attempts).

**`reason` and `meta` are separate columns.**
- `reason` is a plain, queryable column holding the reason key (for example `workload_rebalancing`). It is `NULL` if the request had no reason.
- `meta` is JSONB for *additional* information only. The service writes `{ ...meta, callerRoles: caller.roles }`. Real value: `{"callerRoles": ["admin"]}`. A client-supplied `meta` object is merged in.
- **When `meta` is `NULL`.**
  - The column is nullable with default `NULL`.
  - In the current code every new request has `callerRoles`, so `logMeta` is never empty. All 39 existing rows have a non-null `meta`.
  - `NULL` arises only from the migration backfill, for old rows whose `meta` held nothing but `reason`.
  - Code that reads `meta` must still handle `NULL`.

**Batch ids.** One request produces one `batch_id` and N rows. Real batch `7ccd2bc4…` has 4 rows, 3 different `original_id` values and 1 `target_id`. Querying `WHERE batch_id = …` returns the whole operation. `summarise()` builds the API result from these rows.

**Status maintenance**
1. `start()` inserts every row as `INITIATED` before publishing.
2. If publishing fails, rows are updated to `FAILED` with `Could not queue reassignment: …`.
3. `handleEvent()` updates each `INITIATED` row to `SUCCESS` (`error = NULL`) or `FAILED` (`error = reason`), and sets `updated_by`.
4. Finalised rows are never reprocessed.

**Live data inspected** (39 rows, 34 batches): 34 `SUCCESS`, 5 `FAILED`. The five failures all carry `Participant is not assigned to the source Linkage Champion`. All 39 rows have `created_by = 3078` and `meta.callerRoles = ["admin"]`. Reasons used were `workload_rebalancing` (32), `program_restructuring` (3), `other` (2), `participant_relocation` (1) and `coaching_fit` (1).

The migrations show as applied, since the table has the final structure including `reason` and the uppercase constraint. I could not read a `SequelizeMeta` table (it does not exist under that name), so migration ordering is inferred from the live structure.

---

## 6. Participant status logic

Two unrelated status sets exist. They must not be confused.

### 6.1 MongoDB participant assignment statuses (`programUsers.entities[].status`)

| Status | Meaning | Maintained by | Effect of reassignment |
|---|---|---|---|
| `NOT_ONBOARDED` | Assigned, onboarding not started. | Project service, participant lifecycle. | Copied unchanged to the destination. |
| `ONBOARDED` | Onboarding done. | Project service. | Copied unchanged (code-reviewed). |
| `IN_PROGRESS` | Programme in progress. | Project service. | Copied unchanged, with progress data. |
| `COMPLETED`, `GRADUATED`, `DROPPED_OUT`, `NOT_ELIGIBLE` | Later or terminal states. | Project service. | Copied unchanged if moved. Their `overview` counts follow the destination. |
| **`REASSIGNED`** | **New.** History marker on the **source LC's** copy. | **Set only by `reassignParticipants`.** | Written on the source entry only. |

`REASSIGNED` was added to the model enum, to the validator list, to the frontend `STATUS` constants, and to the `overview` counters. It is excluded from `overview.assigned`. Neither `updateEntity` nor the project-progress update touches it.

**Reassigning participants with different statuses from LC1 to LC2.** Whatever the status, the same three things happen, and none of them reads the status:

| Participant status on LC1 | LC1 entry after | LC2 entry after | Participant `hierarchy` |
|---|---|---|---|
| `NOT_ONBOARDED` | `REASSIGNED` | `NOT_ONBOARDED` | level 0 → LC2 |
| `ONBOARDED` | `REASSIGNED` | `ONBOARDED` | level 0 → LC2 |
| `IN_PROGRESS` | `REASSIGNED` | `IN_PROGRESS` | level 0 → LC2 |

LC1's `overview` decreases the matching status counter and increases `reassigned`. LC2's `overview` increases the matching counter. `assigned` follows the non-`REASSIGNED` total on both.

### 6.2 PostgreSQL reassignment log statuses (`reassignment_logs.status`)

| Status | Meaning | Set by |
|---|---|---|
| `INITIATED` | Request accepted and logged, not processed yet. | `start()` at insert. |
| `SUCCESS` | The project service moved this participant. | `handleEvent`. |
| `FAILED` | Not moved. The `error` column says why. | `handleEvent`, or `start()` if the queue is down. |

The migration `20261201010000` changed these from lowercase (`initiated`/`success`/`failed`) to uppercase. The frontend `ReassignParticipantsResult` type uses `'SUCCESS' | 'FAILED'`.

`REASSIGNED` (Mongo, per participant entry) and `SUCCESS` (Postgres, per request row) are therefore two views of one event. A moved participant has a `SUCCESS` log row, a `REASSIGNED` source entry and an unchanged-status destination entry.

---

## 7. Role-based functionality

| | Admin | Supervisor | Coach (LC) |
|---|---|---|---|
| User-service role title | `admin` | `tenant_admin` | `org_admin` |
| Portal role | `Admin` | `Supervisor` | `LC` |
| Can open Assign Users → Participant Reassign | Yes | Yes | **No.** There is no `assign-users` route for `lc` in `AppNavigator.tsx`. |
| Can call `POST …/reassignment/start` | Yes | Yes | **No.** 403 `FORBIDDEN_ROLE` (code-reviewed). |
| Coaches visible in the UI | All LCs (`getUsersList`, first 100) | Only the LCs mapped to them (`getMappedLCsForSupervisor`) | n/a |
| Participants visible | The participants of all visible LCs | The participants of their own coaches only | n/a |
| Backend scope enforcement | None. Any LC to any LC. | **Both** LCs must have `hierarchy` level 0 equal to the supervisor, otherwise 403. | n/a |
| Supervisor filter in Step 2 | Visible | Hidden | n/a |

**Hierarchy model.**
- **Supervisor → Coach.** The supervisor's own `programUsers.entities` lists their coaches. Each coach's `hierarchy[level 0].id` is the supervisor. Local example: supervisor `3293` has coaches `4669, 4632, 4617, 4621, 4650, 4972`. Supervisor `3168` has 20 coaches.
- **Coach → Participant.** The coach's `entities` lists participants. Each participant's `hierarchy[level 0].id` is the coach and `[level 1].id` is that coach's supervisor.
- **Admin.** There is no hierarchy restriction. The `supervisorId` passed to the project service is only set when the caller has `tenant_admin` and **not** `admin`. So a user holding both roles is treated as an admin.

**Two layers, not one.** The supervisor restriction is enforced twice. The frontend limits what the supervisor can *see and pick*. The project service re-checks the hierarchy for every request that has a `supervisorId`, so a hand-built API call cannot move a participant between LCs outside the supervisor's team.

**Gaps.**
- The source LC is not role-checked as `org_admin`, only the target is.
- For a supervisor, a **brand-new empty destination LC** inherits the source's `hierarchy` before the supervisor check. The check then compares level 0 of source and target, which are equal, so it passes. A supervisor could therefore use an LC that has no mapping document yet, provided the user service says it is an `org_admin` of the tenant. I did not confirm that this is the intended policy.

---

## 8. Testing and verification

### 8.1 Evidence summary

| Evidence | What it covers |
|---|---|
| **A. Unit tests** (`test/reassignment.test.js`, jest, mocks), run this session, **7/7 pass** | The service logic: batch creation, event publishing, per-row status, retries, multi-source, same-LC rejection. |
| **B. Live API probes** (`curl`), run this session | 401 for no token and for a bad token, 404 for the removed endpoint. |
| **C. Database rows left by earlier manual runs on this machine** | Real executions of the whole chain as an **admin** user. Evidence only, since I did not watch these runs. |
| **D. Code review** | Everything else. |

The 7 unit tests:
1. `start` logs `INITIATED` rows and publishes a `REQUESTED` event without moving anyone.
2. `start` closes the rows as `FAILED` when the event cannot be published (503).
3. `handleEvent` sets `SUCCESS` and `FAILED` per row and publishes `COMPLETED`.
4. `handleEvent` marks every row `FAILED` when the project service call throws.
5. A redelivered event does nothing once rows are final.
6. One batch can span several source LCs (one `batchId`, one project-service call per source).
7. A participant whose source LC is the target LC is rejected with 400.

**Not covered by any automated test:** the controller, the project-service helper, the frontend.

### 8.2 Test cases

**Legend:** Pass = confirmed by evidence A, B or C. Not verified = no evidence. "Code-reviewed" is **not** a pass.

| # | Scenario | Steps performed | Expected | Actual | Status |
|---|---|---|---|---|---|
| T1 | **Admin login and reassignment** | I did **not** log in. I inspected `reassignment_logs`. | A reassignment by an admin exists with `callerRoles:["admin"]`. | All 39 rows have `created_by=3078` and `meta.callerRoles=["admin"]`. 34 `SUCCESS`, 5 `FAILED`. | **Pass (evidence C only).** The login itself was not observed. |
| T2 | **Supervisor login and assigned-coach visibility** | None | A supervisor sees only their own coaches. | No supervisor-initiated row exists (all 39 are admin). The Mongo hierarchy supports the model (supervisor `3293` → 6 coaches). The UI path was not run. | **Not verified.** Implemented and code-reviewed. |
| T3 | **Coach login and assigned-participant visibility** | None | A coach cannot open Participant Reassign. | The `lc` route list has no `assign-users`. The API check would return 403. Not run. | **Not verified.** Code-reviewed. |
| T4 | **Reassign one participant** | Inspected log and Mongo for the single-participant batch `0ed2ad1a` (3466, `5182` to `5345`). | `SUCCESS` row. The target has the entity. The source is `REASSIGNED`. | Row `SUCCESS` (reason `program_restructuring`). LC `5345` holds 3466 as `IN_PROGRESS`. LC `5182` holds it as `REASSIGNED`. Participant hierarchy level 0 is `5345`. | **Pass (evidence C).** |
| T5 | **Reassign multiple participants in one API request** | Inspected batches with more than one row. | One `batch_id`, all rows finalised. | Batch `c1b80a1f` (2 rows, same source), `85c28837` (2 rows), `7ccd2bc4` (**4 rows, 3 source LCs → 1 target**). All `SUCCESS`. | **Pass (evidence C).** Multi-source behaviour is also unit-tested (evidence A). |
| T6 | **Reassign `NOT_ONBOARDED`** | Inspected Mongo for participants `4591`, `4677`, `4684`, `3186`. | The destination keeps `NOT_ONBOARDED`. | The destination LC `3980` holds all four as `NOT_ONBOARDED`. The source copies are `REASSIGNED`. | **Pass (evidence C).** |
| T7 | **Reassign `ONBOARDED`** | None | The destination keeps `ONBOARDED`. | No `ONBOARDED` participant appears in any `REASSIGNED` history. The logic is status-agnostic (code-reviewed). | **Not verified.** |
| T8 | **Reassign `IN_PROGRESS`** | Inspected Mongo for participant `3466`. | The destination keeps `IN_PROGRESS` with its progress data. | LC `5345` entry `status: IN_PROGRESS`, `onBoardingProgress.completionPercentage: 100`, files and `idpProgress` present. The participant doc status is `IN_PROGRESS`. | **Pass (evidence C).** |
| T9 | **Source LC retains the participant as `REASSIGNED`** | Queried all LCs with `REASSIGNED` entries. | The source entry exists with `status:REASSIGNED`. | 13 `REASSIGNED` entries across 6 LC documents. `overview.reassigned` matches (for example LC `5182` has `reassigned: 4`). `overview.assigned` excludes them. | **Pass (evidence C).** |
| T10 | **Destination LC receives the participant correctly** | Compared the target entry, the participant hierarchy and the overview. | A full entity copy. Hierarchy level 0 is the target, level 1 is the target's supervisor. Counts updated. | Confirmed for `3980` (hierarchy `[[0,"3980"],[1,"3979"]]`, `overview.assigned: 23`). | **Pass (evidence C).** |
| T11 | **Duplicate reassignment handling** | Inspected repeated attempts for participant `3466`. | A second move from the LC the participant already left fails and changes nothing. | Five `FAILED` rows with `Participant is not assigned to the source Linkage Champion` (for example `3129 → 5345` after 3466 had left `3129`). Mongo is unchanged by them. A duplicate **id within one request** is collapsed (unit test, evidence A). The "already assigned to the target" branch was not triggered. | **Pass for stale-source duplicates (C). Not verified for "already in target".** |
| T12 | **Same destination LC validation** | Unit test. UI path not run. | Backend rejects with 400. The DB `CHECK` rejects the row. The frontend skips such participants. | The unit test passes (7/7). The `CHECK` is present (`\d`). The frontend `movable` filter and the single-mode LC exclusion are code-reviewed only. | **Pass (backend, evidence A). UI not verified.** |
| T13 | **PostgreSQL log verification** | Queried the table. | Rows with the correct columns, statuses and batches. | Structure matches the migrations. The status check is uppercase. `reason` is populated. No `INITIATED` rows are stuck. | **Pass (evidence C).** |
| T14 | **MongoDB document verification** | Queried `qa-project.programUsers`. | Structure as designed (§5.1). | Confirmed (T4, T6, T8–T10). | **Pass (evidence C).** |
| T15 | **API success handling** | Inspected logged outcomes. | 200 or 202 with the batch result. | The final statuses prove the consumer path works. The HTTP response bodies were not captured. | **Partially verified.** |
| T16 | **API failure handling: no token** | `POST …/start` with no token to `:4005` and to the gateway `:3567` (`/brac-utility/…` and `/api/brac-utility/…`). | 401 `UNAUTHORIZED_REQUEST`. | **HTTP 401** `{"responseCode":"UNAUTHORIZED","message":"UNAUTHORIZED_REQUEST","result":[]}` on all three. | **Pass (executed).** |
| T17 | **API failure handling: invalid token** | Same call with `x-auth-token: bogus` via the gateway. | 401. | **HTTP 401** `UNAUTHORIZED_REQUEST`. | **Pass (executed).** |
| T18 | **Removed list endpoint** | `GET :4005/brac-utility/v1/reassignment/list`. | Not found. | **HTTP 404** `Requested resource not found!`. | **Pass (executed).** |
| T19 | **API failure: 403, 400, 409 body, 202, 503** | Not exercised live. | See §4.1. | 503 and the failure bookkeeping are unit-tested. The 403, 400 and 409 envelope mapping is code-reviewed. | **Not verified live.** |
| T20 | **Supervisor scope (403 for LCs outside the team)** | None | Project service returns 403 `Both Linkage Champions must be mapped to the supervisor`. | Code-reviewed only. No supervisor run exists. | **Not verified.** |
| T21 | **Duplicate API call verification (frontend)** | Code review of `loadLinkageChampions`, `shareRecent`, `detailsSigRef`. No browser network trace. | Few identical requests on open, paging, filtering and after reassign. | The mechanisms exist (§2.7). Request counts were not measured. | **Not verified at runtime.** Code-reviewed. |
| T22 | **Participant checkbox and row-selection behaviour** | Code review of `renderCheckbox`, `markInnerPress`, `handleRowClick`. | One click gives one toggle. Selection survives paging and filtering. The header checkbox selects the page. | Implemented as described. Not run in a browser. | **Not verified at runtime.** Code-reviewed. |
| T23 | **Supervisor and LC active counts** | Compared `overview` against `entities` for LC `3980`. UI labels not viewed. | `assigned` equals the non-`REASSIGNED` entity count. | `3980`: `assigned 23`, 23 entities, 0 `REASSIGNED`. LC `5182`: 5 entities, `assigned 1`, `reassigned 4`. The "N active coaches" and "N active participants" labels are code-reviewed only. | **Data Pass. UI labels not verified.** |

### 8.3 Summary

| Category | Items |
|---|---|
| **Locally executed (this session)** | Jest 7/7. 401, 401 and 404 probes. Read-only DB verification. |
| **Locally executed (earlier, evidenced by DB rows)** | Admin single and multi-participant reassignment, multi-source batch, `NOT_ONBOARDED` and `IN_PROGRESS` preservation, `REASSIGNED` source history, stale-source failures. |
| **Implemented and code-reviewed only** | Supervisor scope (frontend and 403), coach exclusion, `ONBOARDED`, same-LC UI guard, "already assigned to target", duplicate-call reduction, checkbox behaviour, active-count labels, 202 and 503 handling end to end. |
| **Unverified** | **Supervisor login. Coach login.** No supervisor or coach-initiated reassignment was ever observed. `ONBOARDED` reassignment. UI request counts. |

---

## 9. Complete change summary

### 9.1 Frontend files (`graduation-portal`)

New:
- `src/screens/AssignUsers/ParticipantReassign/index.tsx`
- `src/screens/AssignUsers/ParticipantReassign/lcData.ts`
- `src/screens/AssignUsers/ParticipantReassign/ReassignParticipantModal.tsx`
- `src/screens/AssignUsers/ParticipantReassign/Styles.ts`
- `src/screens/AssignUsers/ParticipantReassign/DestinationPolicy/index.tsx`
- `src/screens/AssignUsers/ParticipantReassign/DestinationPolicy/constants.ts`
- `src/screens/AssignUsers/ParticipantReassign/DestinationPolicy/Styles.ts`
- `ParticipantReassignment1.md` (staged), `ParticipantReassignment2.md` (this file)

Modified:
- `src/screens/AssignUsers/index.tsx`
- `src/services/assignUsersService.ts`
- `src/services/apiEndpoints.ts`
- `src/services/usersService.ts`
- `src/constants/PARTICIPANTS_LIST.ts`
- `src/constants/app.constant.ts`
- `src/locales/en.json`
- `src/components/Filter/index.tsx`
- `src/components/Filter/Styles.ts`
- `src/components/ui/LucideIcon/index.tsx`
- `src/contexts/AuthContext.tsx` (unstaged)
- `webpack.config.js` (port change, unrelated)

### 9.2 Backend files

Utility service (`brac-utility-service/src`), all staged and not committed:
- New: `controllers/v1/reassignment.js`, `services/reassignmentService.js`, `database/models/reassignmentLog.js`, three migrations (§9.3), `test/reassignment.test.js`
- Modified: `routes/index.js`, `configs/kafka.js`, `services/projectService.js`, `services/userService.js`, `services/emailService.js`, `envVariables.js`

Project service:
- Modified: `controllers/v1/programUsers.js`, `module/programUsers/helper.js`, `module/programUsers/validator/v1.js`, `generics/middleware/authenticator.js`, `generics/services/programUsers.js`, `models/programUsers.js`, `databaseQueries/programUsers.js`, `module/userProjects/helper.js`
- `package.json` is in an unresolved merge (`UU`)

Gateway (local-dev only):
- `src/app.js`, `src/package.json`, and untracked `src/configs/routesConfigs/`

### 9.3 Database changes

| Item | Detail |
|---|---|
| Migration | `20261127000000-create-reassignment-logs.js` creates `public.reassignment_logs`. |
| Migration | `20261201000000-add-reason-to-reassignment-logs.js` adds the `reason` column and makes `meta` nullable. |
| Migration | `20261201010000-uppercase-reassignment-log-status.js` changes the status values and check to uppercase. |
| New table | `public.reassignment_logs` (15 columns, §5.2). |
| MongoDB schema | `REASSIGNED` added to the `programUsers.status` enum. New `overview.reassigned` counter. `REASSIGNED` is used as an `entities[].status` value. No new collection and no Mongo migration. |

### 9.4 APIs

- **Added:** `POST /brac-utility/v1/reassignment/start` (browser-facing). `POST /project/v1/programUsers/reassign` (internal).
- **Retained and reused:** the entities, programUsers search, account search and user read APIs listed in §4.4.
- **Removed:** `GET /brac-utility/v1/reassignment/list` and the `REASSIGNMENT_LOGS` constant (confirmed 404, no references).

### 9.5 Removed code (compared with the design in `ParticipantReassignment1.md`)

- The reassignment list endpoint and the frontend polling loop.
- One-call-per-source-LC looping in the frontend, replaced by one request with per-participant `sourceLcId`.
- The per-LC participant fan-out and concurrency limiter (`mapWithLimit`, `fetchLcWithParticipants`) and the partial cache patch. Replaced by one bulk loader and a full refresh.

### 9.6 Important behaviours and bugs addressed

- **Source history kept, not deleted.** The source entry is marked `REASSIGNED` instead of being removed. The count, listing and update paths were adjusted so it never leaks into active counts, lists or updates.
- **Participants returning to a former LC** are handled (an old `REASSIGNED` entry is overwritten in place).
- **Project progress after reassignment** now updates the participant's current coach's entry instead of the stale one.
- **Checkbox and row-click double toggle** fixed.
- **Request flood on open and filter** reduced.
- **Duplicate participants in a request** are collapsed.
- **Supervisor-only data and server-side scope check.**
- **Per-participant rollback** on partial MongoDB failure.
- **Idempotent consumer** for Kafka redelivery.
- **Reason split from `meta`** into its own column. The status vocabulary was made uppercase.

### 9.7 Existing functionality preserved

- Participant status (`NOT_ONBOARDED`, `ONBOARDED`, `IN_PROGRESS`, …) is carried unchanged to the destination (verified for `NOT_ONBOARDED` and `IN_PROGRESS`).
- Entity ids, onboarding, consent, SLA and IDP data move with the entity.
- LC to Supervisor and Participant to LC assignment tabs are untouched. The Filter component additions are backwards compatible (code-reviewed).
- Other Kafka topics still go to the sync engine.
- All other utility controllers still work under the original base URL. They are also reachable under `/brac-utility/`.

### 9.8 Limitations and pending verification

1. **Supervisor and Coach roles were never exercised.** Only admin runs are visible in the data.
2. **`ONBOARDED` reassignment** has no evidence.
3. **Nothing is committed in the backend repositories.** The project service `package.json` has an unresolved merge conflict.
4. **Local-only edits must not ship with the feature:** gateway `app.js` and `package.json`, and `webpack.config.js` port 3008.
5. **A 202 is shown as a failure in the UI** ("Reassignment is still processing") although the backend may finish the move afterwards. The portal no longer polls. The UI list refreshes only after a later load.
6. **Admin LC list is capped at 100** (`getUsersList limit 100`). Whether the bulk participants call returns every `entities` row for large LCs was not verified.
7. **A selected participant hidden by a later filter** is not sent in the bulk request, although the Proceed button counts it.
8. **The destination list does not exclude the selected participants' source LCs.** Such participants are skipped and counted as failed.
9. **A utility `COMPLETED` event failure is only logged.** Downstream consumers can miss it.
10. **Source LC is not role-checked** as `org_admin` (only the target is).
11. **Data observation, unrelated to the feature:** participant `3764` appears three times in LC `3169`'s active `entities`. I did not investigate it.
12. **No automated tests** cover the controller, the project helper or the frontend.
13. **Real HTTP success bodies were not captured.** The sample 200 and 409 bodies in §4.1 use real ids and messages, but their envelope comes from the code.
