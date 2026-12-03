# Participant Reassignment: Technical Documentation (v3)

This document describes the **Participant Reassignment** feature from business purpose to database rows. It was written from the code and the local databases as they are today. It is not copied from the earlier notes (`ParticipantReassignDoc.md`, `ParticipantReassignment2.md`). Those describe older states of the code. Where they differ from this file, this file is right.

---

## 0. How to read this document

### 0.1 What was inspected

| Area | Location | Branch | Commit state |
|---|---|---|---|
| Frontend portal | `/home/ttpl-rt-270/Documents/git/graduation-portal` | `2dec-participant-reassign` | All feature files **committed** (5 commits, `Task #267921`) |
| Utility service | `/home/ttpl-rt-270/Documents/brac_backend/brac-utility-service` | `2dec-utility` | Feature **committed** (`ee82636`). The last commit `f6219b5` deleted `src/constants/roles.js`, but a staged re-add exists. See §10 |
| Project service | `/home/ttpl-rt-270/Documents/brac_backend/project-service` | `25nov-project` | Core feature **committed** (`5cc7124b`, `f1b015c5`). Some related edits are **uncommitted** (§3.3.3) |
| Samiksha (survey/observation) service | `/home/ttpl-rt-270/Documents/brac_backend/samiksha-service` | `25nov-samiksha` | Reassignment-related edits are **uncommitted** working-tree changes |
| Gateway (interface service) | `/home/ttpl-rt-270/Documents/brac_backend/interface-service` | `25nov-interface` | Local proxy code is **uncommitted** |
| User service | `/home/ttpl-rt-270/Documents/brac_backend/user` | `25nov-user` | Read only. It is called, not changed |
| Entity-management service | `/home/ttpl-rt-270/Documents/brac_backend/entity-management` | `25nov-entity` | Not touched by this feature |

Frontend range reviewed: `git diff 9d572dee HEAD` (20 files, +3363 / −27). That includes the two older docs.

### 0.2 Evidence labels

Every behaviour statement carries one of these labels. They matter because only part of the feature was actually run by me.

| Label | Meaning |
|---|---|
| **IMPLEMENTED** | The code exists in the repo. Says nothing about whether it was run. |
| **CODE-REVIEWED** | I read the code and traced the logic. Not executed. |
| **UNIT-TESTED** | Covered by an automated test that I ran in this session. |
| **DB-VERIFIED** | Proven by real rows in the local PostgreSQL or MongoDB. Those rows come from manual runs made earlier on this machine. |
| **PENDING / UNVERIFIED** | Not implemented, or not provable from anything I could run or read. |

### 0.3 What I did in this session (so you know what "verified" means)

1. Ran the utility-service unit tests: `npx jest ./test/reassignment.test.js`. **7 of 7 passed.** They use mocks, so they touch no database.
2. Sent `curl` calls to the running utility service (`:4005`) and gateway (`:3567`) without a valid token, to check the 401 and 404 behaviour.
3. Ran **read-only** queries on local PostgreSQL (`brac_utility_local`), MongoDB (`qa-project`, `qa-samiksha`, `brac-qa-entity`) and the Kafka broker (topic metadata and offsets).
4. Ran a reconciliation script that compares the PostgreSQL log with MongoDB (§8.4).

I did **not** log in to the UI as Admin or Supervisor, and I did **not** trigger new reassignments. The reassignments in the database were made earlier by manual testing. They are real evidence that the feature ran. They are not a record of a planned test plan. I say so wherever it matters.

---

## 1. Feature overview

### 1.1 What it is

In the BRAC graduation programme, every **participant** is mapped to one **Linkage Champion (LC)**. In the UI the LC is called a **Coach**. In the user service the LC has the role title `org_admin`. Each coach reports to a **Supervisor** (role title `tenant_admin`). An **Admin** (role title `admin`) sees everything.

| Business term | Role title in the user service | Source |
|---|---|---|
| Admin | `admin` | `src/constants/ROLES.ts` (frontend), `constants/roles.js` (utility) |
| Supervisor | `tenant_admin` | same |
| Linkage Champion / Coach | `org_admin` | same |
| Participant | `user` | `constants/roles.js` |

**Participant Reassignment** moves one or many participants from their current Coach to a different Coach. It keeps everything the participant has done so far.

### 1.2 Why it is needed

Before this feature, the *Assign Users* screen had two tabs: *Coach to Supervisor* and *Participant to Coach*. *Participant to Coach* only lists participants that have **no** Coach yet (`excludeMapped: true`). So once a participant was mapped, there was no way to change it. The only options were bad ones: edit the database by hand, or drop the participant and start again, which loses their history.

Real situations that need it:

| Reason (UI label) | Stored key | Example |
|---|---|---|
| Workload Rebalancing | `workload_rebalancing` | One Coach has 60 participants, another has 20. Move 15. |
| LC Leave of Absence / Resignation | `lc_leave_resignation` | A Coach resigns. Their participants must go to someone. |
| Participant Relocation / Site Change | `participant_relocation` | A participant moves to another district. |
| Coaching Fit / Participant Request | `coaching_fit` | The participant and Coach do not work well together. |
| Performance Realignment | `performance_realignment` | Support is moved to a stronger Coach. |
| Program Restructuring / Cohort Rotation | `program_restructuring` | Sites are merged or re-cut. |
| Other (Specify Custom Reason) | `other` (see note) | Anything else. The user types free text. |

Note on "Other": the code stores the **typed text**, not the word `other`, as the reason (`finalReason = customReason.trim()`). See the length limit in §10.

### 1.3 Who can do it

| Role | Can use the screen | What they see |
|---|---|---|
| Admin | Yes | All Coaches. The Supervisor filter is shown. |
| Supervisor | Yes | Only their own mapped Coaches. The Supervisor filter is hidden. |
| Coach (LC) | **No** | The `assign-users` route is not registered for the LC role. The API also answers 403 for them (§4.1). |

### 1.4 Status at a glance

| Capability | Status |
|---|---|
| Reassign tab, Step 1, Step 2, confirm modals | IMPLEMENTED, DB-VERIFIED (it produced the log rows) |
| `POST /brac-utility/v1/reassignment/start` | IMPLEMENTED, DB-VERIFIED, 401 path UNIT/curl checked |
| Kafka request/complete events | IMPLEMENTED, DB-VERIFIED (topic exists with 180 messages, all consumed) |
| Project-service move (`programUsers/reassign`) | IMPLEMENTED, DB-VERIFIED |
| History kept as `REASSIGNED` entries | IMPLEMENTED, DB-VERIFIED |
| Supervisor scope enforced on the server | IMPLEMENTED, CODE-REVIEWED. **No supervisor run is in the log** (§8.5) |
| Survey/observation history visible to the new Coach | IMPLEMENTED but **uncommitted** (§6) |
| Frontend automated tests | **PENDING**: none exist |
| Project-service automated tests | **PENDING**: none exist |

---

## 2. Complete feature workflow

### 2.1 Where it starts

`src/screens/AssignUsers/index.tsx` keeps an `activeTab` state with three values: `LC_TO_SUPERVISOR`, `PARTICIPANT_TO_LC`, `PARTICIPANT_REASSIGN`.

- A third header button (icon `ArrowLeftRight`, text key `admin.actions.participantreassign` = "Participant Reassign") calls `setActiveTab('PARTICIPANT_REASSIGN')`.
- `{activeTab === 'PARTICIPANT_REASSIGN' && <ParticipantReassign />}` mounts the feature.
- Supervisors start on `PARTICIPANT_TO_LC` and do not see the *Coach to Supervisor* button. This commit changed `bottom={!isSupervisor && (...)}` to always render the button bar, and hid only the first button for supervisors. That is how a Supervisor can reach the new third tab.

### 2.2 The user journey, in order

1. **Open the tab.** The screen reads all Coaches in scope and the participants mapped to each (§3.2.4).
2. **Step 1: Filter & Select Assigned Participants.** The filter bar has: Province, Site / District, "From Current Linkage Champion" (a paged modal), and a name search. The table lists participants with these columns: checkbox, participant name and `PAR-xxx` id, current Coach, site and province, pathway, and a **Quick Action → Reassign** button. The user ticks rows. A row click, the checkbox, or the header checkbox (page-wide) all work.
3. **Step 2: Destination LC & Transfer Policy.** Fields: Province, Site (copied from Step 1 but editable), **Choose Supervisor** (Admin only), **Target Linkage Champion (Destination)** and **Reason for Reassignment**. The reason has no default and is required. If the user picks *Other*, a text box appears.
4. **Proceed** is enabled only when at least one participant is selected, a destination Coach is chosen and a reason is given (`canProceed = selectedCount > 0 && !!targetLc && !!finalReason`). It makes **no API call**. It opens the confirm modal.
5. **Confirm Participant Reassignment modal (bulk mode).** It shows "N Selected → Target Coach", a collapsible paged list of the selected people with their "From" Coach, and the buttons **Cancel** and **Execute Reassignment**.
6. **Quick Action → Reassign (single mode).** A row's button opens the same modal for one participant. The user picks Province, Site, New Linkage Champion (the participant's current Coach is removed from the list) and Reason, then presses **Confirm Reassignment**.
7. **Execute.** The modal calls `handleReassign`, which sends **one** request for the whole selection (§4.1).
8. **Result.** A toast appears (success, warning or error). If anyone moved, the Coach list reloads, filters and selection reset, and the table shows the new state. The modal closes when `handleReassign` returns `true` (no failures). It stays open if anything failed.

### 2.3 End-to-end sequence

```mermaid
sequenceDiagram
    autonumber
    actor U as Admin / Supervisor
    participant FE as Portal (React)
    participant GW as Gateway :3567
    participant UT as Utility service :4005
    participant US as User service :7001
    participant PG as PostgreSQL<br/>reassignment_logs
    participant K as Kafka<br/>brac.participant.reassignment
    participant PS as Project service :5003
    participant MG as MongoDB<br/>qa-project.programUsers

    U->>FE: Select participants, destination Coach, reason, Execute
    FE->>GW: POST /api/brac-utility/v1/reassignment/start (x-auth-token)
    GW->>UT: forward /brac-utility/v1/reassignment/start
    UT->>US: GET /v1/user/read (who is this? which roles?)
    US-->>UT: id, tenant_code, roles
    Note over UT: 401 if no/invalid token, 403 if not admin or tenant_admin
    UT->>PG: INSERT one row per participant (INITIATED, shared batch_id)
    UT->>K: publish PARTICIPANT_REASSIGNMENT_REQUESTED
    UT->>UT: waitForBatch: poll rows every 250 ms, up to 20 s
    K-->>UT: consumer (same process) receives the event
    UT->>PG: read rows still INITIATED, group by source Coach
    loop one call per source Coach
        UT->>PS: POST /project/v1/programUsers/reassign (internal-access-token)
        PS->>US: accountSearch: is target an org_admin?
        PS->>MG: move entry, mark source REASSIGNED, update hierarchy, recount
        PS-->>UT: { moved[], failed[] }
    end
    UT->>PG: each row to SUCCESS or FAILED (+ error, updated_by)
    UT->>K: publish PARTICIPANT_REASSIGNMENT_COMPLETED (notification only)
    UT-->>GW: 200 / 409 / 202 with per-participant result
    GW-->>FE: response
    FE->>FE: toast, reload Coach list, reset filters
```

### 2.4 Architecture

```mermaid
flowchart LR
    subgraph Browser
      FE[graduation-portal<br/>AssignUsers / ParticipantReassign]
    end
    FE -->|HTTP /api/brac-utility/*| GW[Interface-service gateway]
    FE -->|HTTP /api/project/*, /api/user/*<br/>existing read APIs| GW
    GW -->|HTTP| UT[brac-utility-service]
    GW -->|HTTP| PS[project-service]
    GW -->|HTTP| US[user service]
    UT -->|HTTP GET /v1/user/read| US
    UT -->|HTTP POST internal endpoint| PS
    UT <-->|Kafka produce + consume| K[(Kafka)]
    UT --> PG[(PostgreSQL<br/>brac_utility_local)]
    PS --> MG[(MongoDB qa-project)]
    PS -->|HTTP accountSearch| US
    SM[samiksha-service] --> MS[(MongoDB qa-samiksha)]
    FE -.->|survey/visit screens| SM
```

### 2.5 Outcome scenarios

| Scenario | What happens | API answer | UI result |
|---|---|---|---|
| **All succeed** | Every row `SUCCESS` | 200 `REASSIGNMENT_COMPLETED` | Success toast: "N participant(s) reassigned successfully". Modal closes. List reloads. |
| **Partial success** | Some rows `SUCCESS`, some `FAILED` | 200 `REASSIGNMENT_PARTIALLY_COMPLETED` | Warning toast: "X participant(s) reassigned, Y failed". Modal **stays open**. List reloads because X > 0. |
| **All fail** | Every row `FAILED` | **409** `REASSIGNMENT_FAILED`, body in `result` | Error toast with the reasons: "No participants were moved: …". Modal stays open. |
| **Already with the destination (frontend catch)** | The row is removed before the request (`currentLcId === targetLcId`) | none for those rows | Counted as **skipped, not failed**. Text: " (N already assigned, skipped)". If everyone is skipped: warning toast "Already assigned: … No changes were made." No request is sent. |
| **Already assigned (backend catch)** | Project service fails that participant with "Participant is already assigned to the target Linkage Champion" | as above | The frontend matches `/already assigned/i`, so the row is counted as skipped, not failed |
| **Still processing after 20 s** | Rows remain `INITIATED` | **202** `REASSIGNMENT_QUEUED` | The service function reports unfinished rows as failed ("Reassignment is still processing"). The consumer still finishes them later. See §10. |
| **Not logged in** | nothing written | 401 `UNAUTHORIZED_REQUEST` | Standard auth handling (token refresh and retry) |
| **Wrong role (Coach)** | nothing written | 403 `FORBIDDEN_ROLE` | Error |
| **Kafka down** | rows written, then closed `FAILED` | 503 `REASSIGNMENT_QUEUE_UNAVAILABLE` | Error toast |

---

## 3. Frontend implementation

All paths are relative to `graduation-portal/src/`.

### 3.1 Files created or modified

| File | Status | Responsibility |
|---|---|---|
| `screens/AssignUsers/index.tsx` | modified | Adds the third tab, the `ArrowLeftRight` button and `<ParticipantReassign />`. Shows the button bar to supervisors. |
| `screens/AssignUsers/ParticipantReassign/index.tsx` | **new** (729 lines) | Step 1 screen, selection, table, orchestration (`handleReassign`). |
| `screens/AssignUsers/ParticipantReassign/DestinationPolicy/index.tsx` | **new** (394) | Step 2: Province, Site, Supervisor, destination Coach, reason, Proceed. |
| `screens/AssignUsers/ParticipantReassign/DestinationPolicy/constants.ts` | **new** | `REASSIGNMENT_REASONS` (7 reasons, value + i18n key). |
| `screens/AssignUsers/ParticipantReassign/DestinationPolicy/Styles.ts`, `ParticipantReassign/Styles.ts` | **new** | Styling only. |
| `screens/AssignUsers/ParticipantReassign/ReassignParticipantModal.tsx` | **new** (390) | Confirm modal: single mode and bulk mode. |
| `screens/AssignUsers/ParticipantReassign/lcData.ts` | **new** (198) | Loads Coaches and their participants, 30 s shared cache, label formatting, eligibility rule. |
| `services/assignUsersService.ts` | modified | New `reassignParticipants()`. `getSupervisorsByProvince` gained an optional `siteId`. |
| `services/apiEndpoints.ts` | modified | New `REASSIGN_PARTICIPANTS`. |
| `services/usersService.ts` | modified | `shareRecent()` so `getProvincesList` and `getAllSites` call the API once per 30 s. |
| `constants/PARTICIPANTS_LIST.ts`, `constants/app.constant.ts` | modified | New status `REASSIGNED`. |
| `locales/en.json` | modified (+73) | All text under `admin.assignUsers.participantReassign.*` and `admin.actions.participantreassign`. |
| `components/Filter/index.tsx`, `Filter/Styles.ts` | modified | New props `showLabels`, `searchAtEnd`; per-filter `bg`. **Shared with other screens.** |
| `components/ui/LucideIcon/index.tsx` | modified | Registers the `ArrowLeftRight` icon. |
| `webpack.config.js` | modified | Dev port 3000 → 3008. **Not part of the feature.** |

### 3.2 Components and functions

#### 3.2.1 `ParticipantReassign/index.tsx` (Step 1)

**Role scoping.** `supervisorId = isSupervisor ? String(user.id || user._id) : undefined`. An Admin gets `undefined` (no restriction). A Supervisor's id is passed to every loader, which limits all data to their coaches.

**State.**

| State | Meaning |
|---|---|
| `filterValues` | `{ filterByProvince, site, fromLC, search }` from `FilterButton`. |
| `lcs` | All Coaches in scope with their participants (`LCItem[]`). |
| `participants`, `total`, `page`, `pageSize` | Filtered rows and client-side paging (default 5; options 5, 10, 25, 50). |
| `lcsLoaded` | True once loading finished (also on error). Drives the table's loading state. |
| `selected` | `Set<string>` of selected participant ids. Survives paging. |
| `reassignTarget` | The participant for the single-mode modal. |
| `bulkTarget` | `{ id, name, reason, participants }` for the bulk modal. |
| `reloadKey` | Counter that tells Step 2 and the Coach modals to re-read the refreshed list. |
| `resetKey` | Counter bumped after a successful move. It remounts the Step 1 and Step 2 components so they start clean. |
| `detailsRef`, `detailsVersion`, `detailsSigRef` | Participant details (province, site, pathway) by id, read once and reused. |
| `extraScope`, `lcNamesRef`, `selectedLcRef` | Support for a Coach picked in the filter that is not in the loaded list. |

**`fetchLCs` and `fetchLCsForSelect`.** They feed the "From Current Linkage Champion" modal and the single-mode "New Linkage Champion" modal. Supervisor: `getMappedLCsForSupervisor`. Admin: `getUsersList({ type:'org_admin', … , province, site })`. The label and the participant count come from the cached `loadLinkageChampions` data, so no per-Coach request is made. The modal shows the name on line one and "N assigned participants" on line two.

**Load effect.** It reads `process.env.GLOBAL_LC_PROGRAM_ID` (set in `.env`: `6952469bd9f179bdf8abe717`). If it is missing, it logs an error and stops. Otherwise it calls `refreshLinkageChampions`. That forces a fresh read each time the tab opens, so assignments made on the other tabs show up at once.

**Selected-Coach details effect.** When a Coach is picked in the filter and some of their participants have no details yet, it calls `fetchLcParticipants`. That is `GET /api/project/v1/programUsers/entities?userId=<LC>&type=user&programId=…&limit=100&page=N`. It reads every page. The result gives province, site and pathway. The signature `detailsSigRef` stops repeat calls on paging or re-render.

**`scopeData` and the row builder.** With a Coach selected the scope is that Coach. Otherwise it is every Coach that has participants. Each row becomes `{ id, value, name, currentLc, currentLcId, pathway, province, lcProvince, lcSite, site }`. Rows are de-duplicated by id. `currentLcId` becomes the API's `sourceLcId`.

**Filtering.** Province and Site filter values are ids, rows carry labels, so `labelOf()` looks up the option label and `norm()` lower-cases and trims both sides. A row's own province or site is used first, then its Coach's. The name search is a case-insensitive `includes`. Page is reset to 1 when a filter changes, and clamped when the total shrinks.

**Eligibility rule (`isIneligibleParticipant`, in `lcData.ts`).** Hidden from every list and count: participants whose status is `DROPPED_OUT`, `DROPOUT`, `DEACTIVATED`, `INACTIVE`, `NOT_ELIGIBLE` or `INELIGIBLE`, or whose account status is `INACTIVE` or `DEACTIVATED`. Entries with status `REASSIGNED` are also dropped. This is **display only**. The backend does not enforce it (§10).

**`handleReassign({ participants, targetLcId, reason })`.** This is the core function.

1. `movable = toMove.filter(p => p.currentLcId && p.currentLcId !== targetLcId)`. The rest are counted in `alreadyAssigned` and never sent.
2. If `movable` is not empty, **one** call: `reassignParticipants({ targetLcId, reason, participants: [{ participantId, sourceLcId }] })`.
3. On success, `succeeded` is taken from the response. A failed participant whose error matches `/already assigned/i` goes to `alreadyAssigned`, any other goes to `failed`, and its message goes into a `reasons` set.
4. If the call throws (including the 409), the counts are read from `error.data.result` when present. Otherwise every `movable` participant counts as failed, and `error.data.message` or `error.message` becomes the reason.
5. If `succeeded > 0`: `refreshLinkageChampions(programId, supervisorId)` reloads the Coaches. `setLcs`, `setReloadKey(k+1)`, `setSelected(new Set())`, `setFilterValues({})` and `setResetKey(k+1)` follow. So the user gets a clean screen with fresh counts.
6. Toast. `failed === 0 && succeeded === 0 && alreadyAssigned > 0` gives the warning "Already assigned…". `failed === 0` gives success (plus the skipped note). `succeeded > 0` gives the partial warning. Otherwise an error with the joined reasons.
7. It returns `failed === 0`. The modal uses that to decide whether to close.

**Selection and click handling.** The `Pressable` owns the click and the `Checkbox` only draws the state (`isChecked`, `pointerEvents="none"`). `markInnerPress()` sets a ref flag that clears on the next tick, so a click on the checkbox or the Reassign button does not also fire the row handler. Without this, the checkbox was toggled twice and ended unchecked.

**Proceed wiring.** `DestinationPolicy` receives `selectedCount`, `initialProvince`, `initialSite`, `refreshKey` and `onProceed`. `onProceed` calls `setBulkTarget({ id, name, reason, participants: participants.filter(p => selected.has(p.value)) })`.

#### 3.2.2 `DestinationPolicy/index.tsx` (Step 2)

- **State:** `targetLc`, `reason` (starts **empty**), `customReason`, `province`, `site`, `supervisor`, `supervisorLcIds`, `lcs`.
- An effect copies Step 1's Province and Site into Step 2 when they change. Edits in Step 2 do not flow back.
- `loadLinkageChampions` is called again. It is a cache hit and re-runs when `refreshKey` changes.
- **Supervisor lookup.** `getSupervisorLcIds(supId)` calls `getMappedLCsForSupervisor` once per supervisor and caches the promise. `prefetchSupervisorCoaches` resolves many supervisors in **one** `getParticipants` call (`userIds`, `searchType: 'tenant_admin,org_admin'`) and falls back to the single call if the batch fails.
- **Choose Supervisor modal** (`PaginatedSelect`) is hidden for supervisors (`{!isSupervisor && …}`). It lists supervisors from `getSupervisorsByProvince` (province and site aware, up to 10 pages of 100). A supervisor with **no mapped Coach is not listed**. If a destination Coach is already chosen, only supervisors that Coach belongs to are shown. The label's second line is "N assigned coaches".
- **Destination Coach modal.** Searches and pages locally over `visibleLcs` (Coaches filtered by Province, Site and the chosen supervisor). The label is "Name" with "N assigned participants" underneath.
- A chosen Coach that is no longer visible is cleared. Changing Province or Site clears the chosen supervisor.
- **Reason.** A `Select` with the seven reasons. For *Other* a text input appears (`maxLength={500}`) and `finalReason` is the trimmed text.
- **Clear** resets all Step 2 fields.
- **Validation:** `canProceed = selectedCount > 0 && !!targetLc && !!finalReason`.

#### 3.2.3 `ReassignParticipantModal.tsx`

Props: `participant` (single mode), `bulk` (bulk mode), `fetchLCs`, `onConfirm`, `onClose`. Open when either `participant` or `bulk` is set.

- **Bulk mode.** Shows "N Selected → Target Coach" and a View/Hide toggle for a list paged 5 per page. Target and reason come from `bulk`. `canConfirm = !submitting`.
- **Single mode.** Shows the current Coach with site and province and a "Transferring" badge. Then Province and Site, **New Linkage Champion** (`fetchTargetLCs` removes the participant's current Coach), and Reason. `canConfirm = !!participant && !!targetLc && !!finalReason && !submitting`.
- **`handleConfirm`:** it calls `onConfirm({ participants, targetLcId, reason: bulk?.reason || finalReason })`. When the result is not `false` it calls `onClose()`. `submitting` blocks double clicks.
- The form resets when a different participant is opened. Changing Province or Site clears the chosen Coach.

#### 3.2.4 `lcData.ts` (data loader)

- `LCItem = { id, name, site, province, count, participants: [{ userId, name }] }`.
- **`fetchLinkageChampions(programId, supervisorId)`**
  - Supervisor: `getMappedLCsForSupervisor` (`limit 500`). Admin: `getUsersList({ tenant_code:'brac', type:'org_admin', role:'org_admin', page, limit:100 })`, reading up to 20 pages.
  - Then the participants and counts of **all** those Coaches come from `getParticipants(programId, { excludeMapped:false, userIds:[…], searchType:'org_admin', limit:100, page })`, reading every page (up to 50). It uses `overview.assigned` and the `entities` of each Coach. There is no per-Coach fan-out.
  - `REASSIGNED` entries and ineligible participants are filtered out of both the count and the participant list. This is how reassigned people vanish from the old Coach's list in the UI.
- `loadLinkageChampions` has a module-level cache valid for 30 s, shared by Step 1, Step 2 and the modals. A rejected promise clears it.
- `refreshLinkageChampions` calls `invalidateLinkageChampions()` and reloads. It is a full re-read, not a patch.
- `formatLcLabel` / `formatLcCount` give the shared label and the "N assigned participants" line.

### 3.3 Service layer and API integration

**`services/apiEndpoints.ts`**

```ts
const prefix = '/api';
REASSIGN_PARTICIPANTS: `${prefix}/brac-utility/v1/reassignment/start`,
```

**`services/assignUsersService.ts` → `reassignParticipants(payload)`**

```ts
const sources = new Set(payload.participants.map(p => p.sourceLcId));
const common  = sources.size === 1 ? [...sources][0] : undefined;
api.post(API_ENDPOINTS.REASSIGN_PARTICIPANTS, {
  ...(common ? { sourceLcId: common } : {}),
  targetLcId: payload.targetLcId,
  reason: payload.reason,
  participants: payload.participants.map(p => (common ? { participantId: p.participantId } : p)),
});
```

- If every participant has the same source Coach, it is sent once at the top level. Otherwise each participant carries its own `sourceLcId`.
- If `result.status !== 'processing'` the result is returned as is.
- If the API answered 202 (`processing`), the function does **not poll**. Rows still `INITIATED` become `FAILED` with the error "Reassignment is still processing". If nothing succeeded it throws `Object.assign(new Error('REASSIGNMENT_FAILED'), { data: { result: summary } })`. That is the same shape as the 409 error, so `handleReassign` reads both the same way.
- Result type: `{ batchId, total, succeeded, failed, participants: [{ participantId, status: 'SUCCESS'|'FAILED', error }] }`.

**Existing APIs the screen reuses (not new)**

| Function | Endpoint | Used for |
|---|---|---|
| `getMappedLCsForSupervisor` | `GET /api/project/v1/programUsers/entities?userId=<supervisor>&type=org_admin&programId=…` | A supervisor's coaches |
| `getMappedParticipantsForLC` | `GET /api/project/v1/programUsers/entities?userId=<LC>&type=user&programId=…` | One Coach's participants |
| `getParticipants` | `POST /api/project/v1/programUsers/search` | Coaches' `overview.assigned` and `entities`, in bulk |
| `getSupervisorsByProvince` | `POST /api/user/v1/account/search?type=tenant_admin` | Supervisor list (now also by site via `meta.site`) |
| `getUsersList` | `POST /api/user/v1/account/search` (`type=org_admin`) | Admin's Coach list |

**Headers and errors.** The shared axios instance (`services/api.ts`) adds `Authorization: Bearer`, `x-auth-token` and the tenant headers. A 401 triggers a token refresh and a retry. Other errors become an `Error` whose `data` is the raw response body. That is why `handleReassign` can read `error.data.result`.

### 3.4 Role-based visibility

| Item | Admin | Supervisor | Coach |
|---|---|---|---|
| Reach `/assign-users` | Yes | Yes | No (route not registered for `lc`) |
| Starts on tab | *Coach to Supervisor* | *Participant to Coach* | n/a |
| *Coach to Supervisor* button | Shown | Hidden | n/a |
| *Participant Reassign* button | Shown | Shown | n/a |
| Coach list source | All Coaches (`getUsersList`) | Own coaches (`getMappedLCsForSupervisor`) | n/a |
| Choose Supervisor in Step 2 | Shown | Hidden | n/a |

### 3.5 Participant counts and how data looks after a reassignment

- The "N assigned participants" shown on every Coach label is `entities.length` after removing `REASSIGNED` and ineligible entries. It falls back to `overview.assigned` only if the entity list is unknown.
- After a successful move the whole list is re-read, so the **old Coach's count goes down and the new Coach's count goes up**. The moved participant now appears under the new Coach in the table.
- The new `REASSIGNED` status exists in the frontend (`STATUS.REASSIGNED`) but the reassign screen never displays it. Such entries are hidden. They are history.
- Other screens that read `programUsers/entities` also stop listing the participant under the old Coach, because the project service hides `REASSIGNED` entries by default (§5.1.4).

### 3.6 How duplicate requests and click problems were handled (CODE-REVIEWED)

| Problem | Fix |
|---|---|
| Many requests when the screen opened | One 30 s shared promise cache in `loadLinkageChampions`. One bulk `programUsers/search` call instead of one call per Coach. |
| Provinces and sites fetched by several components | `shareRecent()` in `usersService.ts`. |
| Participant details re-fetched on paging or filtering | `detailsRef` plus `detailsSigRef`. |
| Supervisor modal made one request per supervisor | `prefetchSupervisorCoaches` batches them into one call. |
| Checkbox click was swallowed | `Pressable` owns the click. `markInnerPress` blocks the row handler. |
| N participants cost N calls | A single request carries all participants, each with its own `sourceLcId`. |

None of these was measured in a browser network tab. They are code-reviewed only.

---

## 4. Backend implementation

### 4.1 Services involved, and why each one is needed

| Service | Role in this feature | Changed? | Store |
|---|---|---|---|
| **Gateway** (`interface-service`) | Single entry point for the browser. Forwards `/brac-utility/*` to the utility service. | Local proxy code only (§4.6) | none |
| **Utility service** (`brac-utility-service`) | Public reassignment API, role check, audit log, Kafka producer and consumer, call to the project service. | **Yes, main backend work** | **PostgreSQL** |
| **Project service** | Owns the participant ↔ Coach mapping. Has the internal endpoint that really moves participants. | **Yes** | **MongoDB** |
| **User service** | `GET /v1/user/read` tells the utility service who the caller is and their roles. `accountSearch` (called by the project service) proves the destination is an `org_admin`. | No | none touched |
| **Samiksha service** | Holds surveys, visits and check-ins. Edited so the new Coach can still see earlier submissions. | **Yes, uncommitted** | MongoDB `qa-samiksha` |
| **Entity-management** | Holds the participant entity (`entityId`). **Not changed.** The `entityId` stays the same, which is why history stays attached (§6). | No | MongoDB `brac-qa-entity` |

Why split it this way:

- The mapping lives in the project service's MongoDB, so only the project service may edit it.
- The audit trail and the asynchronous workflow live in the utility service, which already had PostgreSQL and a Kafka consumer.
- The portal talks to only one new endpoint, on the utility service.

### 4.2 Is it Kafka or direct HTTP? (verified)

**Both. Each hop uses a different one:**

| Hop | Transport | Evidence |
|---|---|---|
| Portal → gateway → utility service | **HTTP** | `API_ENDPOINTS.REASSIGN_PARTICIPANTS` |
| Utility service → user service (`/v1/user/read`) | **HTTP** (`fetch`) | `services/userService.js` |
| Utility service → **itself**, via a queue | **Kafka** topic `brac.participant.reassignment` | `services/reassignmentService.js` (`publish`), `configs/kafka.js` (consumer) |
| Utility service → project service | **HTTP** `POST /project/v1/programUsers/reassign` | `services/projectService.js` (`fetch`) |
| Project service → user service (`accountSearch`) | **HTTP** | `generics/services/users.js` |
| Project service → MongoDB | driver | `module/programUsers/helper.js` |

Kafka is used only **inside the utility service** (one producer and one consumer in the same process). It makes the work asynchronous and retryable. **The project service has no Kafka involvement in this feature.**

Kafka check I ran: topic `brac.participant.reassignment` exists, 1 partition, high offset **180**. Consumer group `brac-utility-service` has committed offset **180**, so every message was consumed (DB-VERIFIED).

### 4.3 Utility service

#### 4.3.1 Routing: `src/routes/index.js` (modified)

The generic router `/:version/:controller/:method` used to register only `APPLICATION_BASE_URL` (`/utility/` in the local `.env`). It now registers `[...new Set([APPLICATION_BASE_URL, '/brac-utility/'])]`. So the gateway can forward `/brac-utility/v1/reassignment/start` unchanged. Side effect: **every** utility controller is now also reachable under `/brac-utility/`.

Responses with status 200, 201 or 202 are sent directly. Any other status is passed to the global error handler, which writes the controller's `data` into the JSON field `result`. That is how the 409 body ends up in `result`.

#### 4.3.2 Controller: `src/controllers/v1/reassignment.js` (new)

- `ALLOWED_ROLES = ['admin', 'tenant_admin']` (`constants/roles.js`).
- `authorize(req)` reads the token from `x-auth-token`, with a fallback to `Authorization: Bearer`. Then:

| Case | Response |
|---|---|
| No token | 401 `UNAUTHORIZED_REQUEST` |
| `getCaller` throws | 502 `USER_SERVICE_UNAVAILABLE` |
| `getCaller` returns `null` | 401 `UNAUTHORIZED_REQUEST` |
| No role in `ALLOWED_ROLES` | 403 `FORBIDDEN_ROLE` |

- `start(req)`:
  1. `authorize`.
  2. Build `participants` from `participants:[{ participantId, sourceLcId? }]`, or from the older `participantIds:[…]` plus a common `sourceLcId`. A missing per-participant `sourceLcId` falls back to the top-level one.
  3. 400 if `targetLcId` is missing, the list is empty, or any entry lacks `participantId` or `sourceLcId`. 400 if `meta` is not a plain object.
  4. Call `reassignmentService.start(...)`. If the result is `pending`, call `waitForBatch(batchId, tenantCode, REASSIGNMENT_WAIT_MS || 20000)`.
  5. Map the result:

| Condition | Response |
|---|---|
| Still pending after the wait | **202** `REASSIGNMENT_QUEUED`, `result` |
| `succeeded == 0` | **409** `REASSIGNMENT_FAILED`, `data: result` (appears as `result`) |
| Otherwise | **200** `REASSIGNMENT_COMPLETED`, or `REASSIGNMENT_PARTIALLY_COMPLETED` if `failed > 0` |
| Service error with `statusCode >= 500` | `SERVER_ERROR` with that code |
| Service error with another `statusCode` | `CLIENT_ERROR` with that code (for example 400, 503) |
| Error without `statusCode` | re-thrown, the global handler answers 500 |

- There is no validator file for `reassignment`, so the generic validator lets the request through. Validation is inside the controller.
- There is no `list` method. `GET /brac-utility/v1/reassignment/list` returns 404 (I checked: `{"responseCode":"RESOURCE_ERROR","message":"Requested resource not found!"}`).

#### 4.3.3 Service: `src/services/reassignmentService.js` (new)

```js
STATUS = { INITIATED, SUCCESS, FAILED }
EVENT  = { REQUESTED: 'PARTICIPANT_REASSIGNMENT_REQUESTED', COMPLETED: 'PARTICIPANT_REASSIGNMENT_COMPLETED' }
topic  = process.env.REASSIGNMENT_KAFKA_TOPIC || 'brac.participant.reassignment'
```

- **`publish(event, key)`** uses the shared producer (`getProducer`, exported from `emailService.js`). The message key is the source Coach id, so events of one Coach stay ordered. It throws when Kafka is unavailable.
- **`summarise(batchId, tenantCode)`** reads the batch rows and returns `{ batchId, status: pending ? 'processing' : 'completed', total, succeeded, failed, pending, participants: [{ participantId, status, error }] }`.
- **`start({ caller, targetLcId, participants, reason, meta })`**
  1. De-duplicates participants. A participant listed twice moves once, and the first entry wins.
  2. If any participant's source equals the target, it throws 400 `Source and target Linkage Champion must differ`. The **whole request** is rejected.
  3. `batchId = randomUUID()`. All rows of the request share it, even across several source Coaches.
  4. `supervisorId = caller.roles includes 'tenant_admin' AND not 'admin' ? caller.id : undefined`. This is the backend scope switch.
  5. `meta = { ...meta, callerRoles: caller.roles }`.
  6. `ReassignmentLog.bulkCreate(...)` writes one row per participant with `status INITIATED`, `originalId` (its source), `targetId`, `createdBy = caller.id`, `reason`. This happens **before** publishing, so a crash still leaves a trace.
  7. Publishes the `REQUESTED` event with `eventId`, `eventType`, `entity: 'reassignment'`, `tenantCode`, `batchId`, `sourceLcId` (the common source, or `null` when the batch has several), `targetLcId`, `participantIds`, `reason`, `requestedBy`, `supervisorId`, `occurredAt`.
  8. If publishing fails, it updates the batch's `INITIATED` rows to `FAILED` with "Could not queue reassignment: …" and throws 503 `REASSIGNMENT_QUEUE_UNAVAILABLE`.
  9. Returns `summarise(...)`, with every row pending at this point.
- **`handleEvent(event)`** (run by the Kafka consumer)
  1. Ignores events other than `REQUESTED`.
  2. Loads rows with `{ batchId, tenantCode, status:'INITIATED' }`. If none, returns `skipped`. **Idempotent:** a redelivered event finds nothing to do once the rows are final.
  3. **The rows, not the message, decide what to move.** Rows are grouped by `originalId`.
  4. For **each source Coach** it calls `projectService.reassignParticipants(...)`. `moved` ids become `SUCCESS`. `failed` entries become `FAILED` with their `reason`. If the HTTP call **throws**, only that Coach's participants become `FAILED` with the error message. The other sources in the batch are still processed.
  5. Each row is updated with `status`, `error`, `updatedBy = requestedBy`. A row with no result becomes `FAILED` with "Participant was not processed".
  6. Publishes the `COMPLETED` event. If that fails it only logs, because the log rows are already final.
- **`waitForBatch(batchId, tenantCode, timeoutMs, intervalMs = 250)`** polls `summarise` until no row is `INITIATED` or the timeout passes.

#### 4.3.4 Other utility files

| File | Change |
|---|---|
| `services/projectService.js` | `request()` accepts a `body`. New `reassignParticipants()`: needs `GLOBAL_LC_PROGRAM_ID`; sends `POST /project/v1/programUsers/reassign` with `{ tenantId, programId, sourceLcId, targetLcId, participantIds, supervisorId, requestedBy }`; headers `tenantId` and `internal-access-token`; timeout `PROJECT_SERVICE_TIMEOUT_MS` (10 s). It fails if `!res.ok` **or** the body's `status >= 400`. It returns `json.result` (`{ moved, failed }`). |
| `services/userService.js` | New `getCaller(accessToken)`: `GET {USER_SERVICE_URL}/v1/user/read` with `x-auth-token` (the user service ignores `Authorization` for this). 401 or 403 gives `null`. Another non-OK status throws. Success gives `{ id, tenantCode: user.tenant_code, roles }`, where `roles` are all `organizations[].roles[].title`. |
| `configs/kafka.js` | The consumer subscribes to `KAFKA_TOPICS` plus the reassignment topic. A message on that topic goes to `reassignmentService.handleEvent` and then returns, skipping the sync-engine code. On error it logs and **re-throws**, so Kafka redelivers (the offset is not committed). |
| `services/emailService.js` | Now exports `getProducer` (one shared producer per process). |
| `envVariables.js` | Optional `REASSIGNMENT_KAFKA_TOPIC` (default `brac.participant.reassignment`) and `REASSIGNMENT_WAIT_MS` (default `20000`). |
| `database/models/reassignmentLog.js` + 3 migrations | See §5.2. |
| `test/reassignment.test.js` | 7 tests (§8.1). |
| `constants/roles.js` | Role-title constants. **See the commit warning in §10.** |

Local `.env` used for the verification (secrets omitted): `APPLICATION_PORT=4005`, `APPLICATION_BASE_URL=/utility/`, `KAFKA_URL=localhost:9092`, `REASSIGNMENT_KAFKA_TOPIC=brac.participant.reassignment`, `REASSIGNMENT_WAIT_MS=20000`, `PROJECT_SERVICE_URL=http://localhost:5003`, `USER_SERVICE_URL=http://localhost:7001/user`, `GLOBAL_LC_PROGRAM_ID=6952469bd9f179bdf8abe717`.

### 4.4 Project service

#### 4.4.1 Files changed (commit `5cc7124b`, plus `f1b015c5`)

| File | Change |
|---|---|
| `controllers/v1/programUsers.js` | **New** `reassign(req)`. Rejects with 400 on validation errors, calls `programUsersHelper.reassignParticipants(req.body)`, and rejects with `{status, message}` if `!result.success`. |
| `module/programUsers/validator/v1.js` | **New** rules `reassign`: `tenantId`, `sourceLcId`, `targetLcId` required; `participantIds` a non-empty array; `programId` **or** `programExternalId` required. `REASSIGNED` added to the valid status list. |
| `generics/middleware/authenticator.js` | `'/programUsers/reassign'` added to `internalAccessApiPaths`. The header `internal-access-token` must equal `INTERNAL_ACCESS_TOKEN`. So **no user token is needed or accepted here**. |
| `module/programUsers/helper.js` | **New** `reassignParticipants` (§4.4.2). `f1b015c5` changed the hierarchy rule (§4.4.2 step 8). |
| `models/programUsers.js` | `REASSIGNED` added to the `status` enum. |
| `generics/services/programUsers.js` | `REASSIGNED` entries are hidden from the entities list unless a status filter asks for them. `_updateOverviewAsync` counts `reassigned` separately and excludes `REASSIGNED` from `overview.assigned`. |
| `databaseQueries/programUsers.js` | `updateEntity` ignores `REASSIGNED` entries (`$elemMatch` with `status: { $ne: 'REASSIGNED' }`). History entries are never updated. |
| `module/userProjects/helper.js` | Progress update: if the matched entity is `REASSIGNED`, it finds the participant's current Coach (`hierarchy` level 0) and updates that Coach's entry instead. |

The route is the generic `/project/v1/programUsers/reassign`, so no route file changed. It is meant for the utility service only. The gateway config in this repo does not list it (§4.6).

#### 4.4.2 `ProgramUsersHelper.reassignParticipants`, in order

1. **Setup.** De-duplicate `participantIds` as strings.
2. **Same-Coach guard.** `sourceLcId === targetLcId` gives 400.
3. **Programme check.** `checkProgramExists`, else 404 `Program not found`.
4. **Source check.** The source Coach's `programUsers` document must exist, else 404 `Source Linkage Champion not found in the programme`.
5. **Target must be an LC.** `userService.accountSearch([targetLcId], tenantId, …)`. The user must have a role titled `org_admin`, else 404 `Target is not a Linkage Champion of the tenant`. The source is not role-checked.
6. **Empty target Coach.** If the target has no `programUsers` document, an empty one is created with `$setOnInsert` and `upsert`: `entities: []`, `overview: { assigned: 0 }`, `status: 'ACTIVE'`, and a **copy of the source Coach's `hierarchy`**. So a brand-new Coach is created under the same supervisor chain.
7. **Supervisor scope** (only when `supervisorId` is present, meaning the caller is a Supervisor and not an Admin). Level 0 of **both** Coaches' `hierarchy` must equal `supervisorId`. Otherwise 403 `Both Linkage Champions must be mapped to the supervisor`.
8. **New participant hierarchy.** (Changed by `f1b015c5`.) Only **level 0** changes to the target Coach. Levels `>= 1` that the participant already has are **kept exactly**. Only a participant with no upper level gets the target Coach's chain, shifted by +1.

   ```js
   const targetChain = (target.hierarchy || []).map(h => ({ level: h.level + 1, id: h.id }))
   const buildHierarchy = (current) => {
     const upper = (current || []).filter(h => h.level >= 1).map(h => ({ level: h.level, id: h.id }))
     return [{ level: 0, id: String(targetLcId) }, ...(upper.length ? upper : targetChain)]
   }
   ```
9. **Per participant**, sequentially. A failure is recorded per participant and the loop continues.
   1. Load the participant's own `programUsers` document.
   2. **Already in target?** If the target already holds a non-`REASSIGNED` entry for this participant: fail with `Participant is already assigned to the target Linkage Champion`.
   3. **Current entry.** Find the entry in the **source** Coach's `entities` with `status != 'REASSIGNED'` (projection `entities.$`). If the participant document or that entry is missing: fail with `Participant is not assigned to the source Linkage Champion`.
   4. **Add to target.** `$push` the whole entry object into the target's `entities`, guarded by `'entities.userId': { $ne: participantId }`. If nothing matched, the target may hold an older `REASSIGNED` entry (the participant is coming back). That entry is **overwritten in place** (`$set 'entities.$[e]'`, `arrayFilters` on `REASSIGNED`) and `revivedOnTarget = true`.
   5. **Mark source.** `$set 'entities.$[e].status': 'REASSIGNED'` (`arrayFilters`: same `userId` and status not `REASSIGNED`). The entry is **kept**, only its status changes.
   6. **Participant hierarchy.** `$set hierarchy: buildHierarchy(oldHierarchy)` on the participant's own document.
   7. `moved.push(participantId)`.
   8. `catch`: a compensating rollback for **this participant only**. It restores the source status to the saved `entity.status`, pulls (or re-marks) the target entry and restores `oldHierarchy`. Rollback errors are logged. The participant goes to `failed` with the error message.
10. **Recount.** If anyone moved, `_updateOverviewAsync` runs for the source and the target Coach documents.
11. **Return** `{ success: true, status: 200, message: 'Participants reassigned successfully' | 'Participants reassigned partially', result: { moved, failed } }`. An unexpected exception gives `fail(500, …)`.

The project service handles one `source → target` pair per call, for any number of participants. The utility service makes one call per distinct source Coach, so each participant's outcome is independent. A mixed batch can end `SUCCESS, SUCCESS, FAILED`.

The steps in 9 are **not one MongoDB transaction**. Consistency comes from the compensating rollback (§10).

#### 4.4.3 Related project-service edits that are **not committed**

`git diff HEAD` on `module/userProjects/helper.js` shows an unstaged change:

- New `isCurrentCoachOfProjectParticipant(project, userId)`: true when `userId` is the Coach at `hierarchy` level 0 of the project's participant (`entityInformation.externalId`).
- The project-update permission check (`acl.visibility` SELF or SPECIFIC) now lets the participant's **current** Coach edit a project that was created by a previous Coach. Nobody else gains access.
- `entityInformation.externalId` is added to the fields read.

Also staged (not committed): `constants/interface-routes/elevate-project/configs.json` adds a gateway route `/brac-utility/:version/:controller/:method` (GET and POST, `"service": "brac_utility"`). This is how a deployed gateway would forward to the utility service.

### 4.5 Samiksha service (uncommitted working-tree changes)

Branch `25nov-samiksha`, files `module/observationSubmissions/helper.js` and `module/observations/helper.js`. Purpose: a participant's **earlier** submissions belong to the previous Coach's observation. The changes read submissions by `solutionId + entityId` instead of only by the current Coach's `observationId`, so the new Coach also sees them.

- `observations/helper.js`: reads `solutionId` of the observation. Submissions are queried `{ solutionId, entityId }`. A participant who came from another Coach and has no submission under the new Coach's observation shows the latest earlier submission.
- `observationSubmissions/helper.js`: when listing, it sets `queryObject.solutionId` and removes `observationId`. When `filterAnswerValue` is set (group check-ins), it also removes `entityId`, because those are saved on the Coach's entity and name the participant in the answers (per the code comment).

### 4.6 Gateway (interface service)

Local-development edits, uncommitted:

- `src/app.js`: adds `app.use('/brac-utility', …)`, which forwards `/brac-utility/*` unchanged to `BRAC_UTILITY_SERVICE_BASE_URL` using Node `http`/`https`. A proxy error gives 502.
- `src/configs/routesConfigs/*.json` and `src/package.json`: staged local plumbing.

Observed on the running gateway (`:3567`): `POST /brac-utility/v1/reassignment/start` without a token returns **401 `UNAUTHORIZED_REQUEST`**, so the proxy reaches the utility service. `POST /api/brac-utility/...` returns `Cannot POST` on that process. The `/api` prefix is removed by whatever sits in front of the gateway in a deployed setup (reverse proxy). Neither `server.js` nor `webpack.config.js` in the portal proxies `/api`. How `/api` is stripped in **QA/production** is not defined in this repo, which makes it something to confirm before release.

### 4.7 Error handling summary

| Level | Mechanism |
|---|---|
| Request validation | Controller 400 before anything is written |
| Authorization | 401, 403 or 502 before anything is written |
| Same source and target | 400 from the service. The DB `CHECK` also rejects `original_id = target_id` |
| Queue unavailable | Rows closed `FAILED` with the error, API 503 |
| Project-service call throws | Only that source's participants `FAILED`, with the error text |
| Per-participant failure | Reason stored in `reassignment_logs.error` |
| MongoDB partial failure | Per-participant compensating rollback |
| Kafka redelivery | Only `INITIATED` rows are processed (idempotent) |
| Missing `COMPLETED` event | Logged only. Logs are already final |
| Wait timeout | 202. Rows stay `INITIATED` and the consumer finishes them later |

---

## 5. API reference

### 5.1 APIs involved

| # | API | Called by | Status |
|---|---|---|---|
| 1 | `POST /brac-utility/v1/reassignment/start` | Portal | **New, the only new browser-facing API** |
| 2 | `POST /project/v1/programUsers/reassign` | Utility Kafka consumer | **New, internal** |
| 3 | `GET {user}/v1/user/read` | Utility `getCaller` | Existing endpoint, new caller |
| 4 | `accountSearch` (user-service helper) | Project service | Existing |
| 5 | `GET /api/project/v1/programUsers/entities` | Portal loaders | Existing. Now hides `REASSIGNED` by default |
| 6 | `POST /api/project/v1/programUsers/search` | Portal `getParticipants` | Existing |
| 7 | `POST /api/user/v1/account/search` | Portal Coach and Supervisor lists | Existing |

#### 5.1.1 `POST /brac-utility/v1/reassignment/start`

| Item | Value |
|---|---|
| Portal URL | `{API_BASE_URL}/api/brac-utility/v1/reassignment/start` |
| Gateway (after `/api` removed) | `http://localhost:3567/brac-utility/v1/reassignment/start` |
| Direct to utility | `http://localhost:4005/brac-utility/v1/reassignment/start` (the old base `/utility/v1/reassignment/start` also works) |
| Frontend | `API_ENDPOINTS.REASSIGN_PARTICIPANTS` → `reassignParticipants()` → called by `handleReassign` |
| Backend | `controllers/v1/reassignment.js` → `start` → `reassignmentService.start` + `waitForBatch` |
| Auth | User token in `x-auth-token` (the portal also sends `Authorization: Bearer`). Role `admin` or `tenant_admin` |
| When called | Once per click on **Execute Reassignment** or **Confirm Reassignment**. Never on Proceed |

**Request body**

| Field | Type | Required | Meaning |
|---|---|---|---|
| `targetLcId` | string | yes | Destination Coach's user id |
| `participants` | array | yes, non-empty | `[{ participantId, sourceLcId? }]` |
| `participants[].participantId` | string | yes | Participant's user id |
| `participants[].sourceLcId` | string | yes (own or common) | Coach the participant moves from |
| `sourceLcId` | string | optional | Common source for entries without their own |
| `reason` | string | optional | The reason key (`workload_rebalancing`…) or the typed text for *Other* |
| `meta` | object | optional | Extra info, merged into `meta`. The portal does not send it |
| `participantIds` | string[] | legacy | Older shape, accepted with a common `sourceLcId`. The portal does not use it |

Example (one common source, the shape the portal sends when all selected people share a Coach):

```json
{
  "sourceLcId": "5182",
  "targetLcId": "3980",
  "reason": "workload_rebalancing",
  "participants": [ { "participantId": "4591" }, { "participantId": "4677" } ]
}
```

Example (several sources, each participant carries its own; this matches the structure of real batches in the log, which span up to 6 sources):

```json
{
  "targetLcId": "3980",
  "reason": "workload_rebalancing",
  "participants": [
    { "participantId": "4684", "sourceLcId": "3379" },
    { "participantId": "3186", "sourceLcId": "4972" },
    { "participantId": "4677", "sourceLcId": "5182" }
  ]
}
```

**Response `result` fields**

| Field | Meaning |
|---|---|
| `batchId` | UUID shared by every row of this request (= `batch_id` in PostgreSQL) |
| `status` | `processing` while any row is `INITIATED`, else `completed` |
| `total` | Unique participants after de-duplication |
| `succeeded` / `failed` | Rows `SUCCESS` / `FAILED` |
| `pending` | Rows still `INITIATED` (non-zero only with a 202) |
| `participants[]` | `{ participantId, status: INITIATED\|SUCCESS\|FAILED, error }` per participant, ordered by row id |

**200 success** (envelope built from the controller code; the participant outcomes mirror real DB rows):

```json
{
  "responseCode": "OK",
  "message": "REASSIGNMENT_COMPLETED",
  "result": {
    "batchId": "<uuid>", "status": "completed",
    "total": 2, "succeeded": 2, "failed": 0, "pending": 0,
    "participants": [
      { "participantId": "3836", "status": "SUCCESS", "error": null },
      { "participantId": "3837", "status": "SUCCESS", "error": null }
    ]
  }
}
```

**200 partial** (same shape; `message` is `REASSIGNMENT_PARTIALLY_COMPLETED`; `failed > 0` and `succeeded > 0`). This case is UNIT-TESTED with mocks, but no real partial batch exists in the log.

**409 all failed** (the error text is real: it is stored in 5 log rows):

```json
{
  "responseCode": "CLIENT_ERROR",
  "message": "REASSIGNMENT_FAILED",
  "result": {
    "batchId": "<uuid>", "status": "completed",
    "total": 1, "succeeded": 0, "failed": 1, "pending": 0,
    "participants": [
      { "participantId": "3466", "status": "FAILED",
        "error": "Participant is not assigned to the source Linkage Champion" }
    ]
  }
}
```

**Other responses**

| HTTP | `message` | When |
|---|---|---|
| 202 | `REASSIGNMENT_QUEUED` | Still `processing` after `REASSIGNMENT_WAIT_MS` (default 20 s) |
| 400 | text | Missing `targetLcId`, empty or invalid `participants`, `meta` not an object, or a participant whose source equals the target |
| 401 | `UNAUTHORIZED_REQUEST` | No token or invalid token. **Checked with curl: `{"responseCode":"UNAUTHORIZED","message":"UNAUTHORIZED_REQUEST","result":[]}`** |
| 403 | `FORBIDDEN_ROLE` | Role is not admin or supervisor |
| 502 | `USER_SERVICE_UNAVAILABLE` | User service unreachable |
| 503 | `REASSIGNMENT_QUEUE_UNAVAILABLE` | Kafka publish failed. Rows closed as `FAILED` |
| 500 | `Oops! Something went wrong.` or the error text | Unexpected error, for example a database error (see the reason length warning in §10) |

#### 5.1.2 Kafka events (internal contract)

Topic `brac.participant.reassignment`, key = source Coach id.

`PARTICIPANT_REASSIGNMENT_REQUESTED`:

```json
{
  "eventId": "reassignment:<batchId>:PARTICIPANT_REASSIGNMENT_REQUESTED",
  "eventType": "PARTICIPANT_REASSIGNMENT_REQUESTED",
  "entity": "reassignment",
  "tenantCode": "brac",
  "batchId": "<uuid>",
  "sourceLcId": "5182",
  "targetLcId": "3980",
  "participantIds": ["4591", "4677"],
  "reason": "workload_rebalancing",
  "requestedBy": "3078",
  "supervisorId": null,
  "occurredAt": "2026-12-03T10:14:09.563Z"
}
```

`sourceLcId` is `null` when the batch spans several source Coaches. `supervisorId` is only set for a Supervisor caller. `PARTICIPANT_REASSIGNMENT_COMPLETED` carries `batchId`, `sourceLcId`, `targetLcId`, `succeeded`, `failed` and `participants[]`. It is published for other services to react to. Nothing in this repo consumes it for logic.

#### 5.1.3 `POST /project/v1/programUsers/reassign` (internal)

| Item | Value |
|---|---|
| Auth | Header `internal-access-token` = `INTERNAL_ACCESS_TOKEN`, plus header `tenantId` |
| Body | `{ tenantId, programId, sourceLcId, targetLcId, participantIds[], supervisorId?, requestedBy }` |
| Success | `{ status: 200, message, result: { moved: ["…"], failed: [{ participantId, reason }] } }` |
| Errors (in body `status`) | 400 same-source or validation; 404 programme, source Coach or target-not-a-Coach; 403 supervisor scope; 500 unexpected |

The project service can answer HTTP 200 with the real status in the body. The utility service checks **both** (`!res.ok || body.status >= 400`).

#### 5.1.4 Behaviour change in the existing entities API

`GET /project/v1/programUsers/entities` and the search now **exclude `REASSIGNED` entries** unless the caller passes a `status` filter. This is why a moved participant disappears from the old Coach's list in every screen that uses these endpoints, without any change in those screens.

---

## 6. Database architecture

### 6.1 MongoDB

Databases on the local MongoDB (`localhost:27017`), used by the services as configured in `project-service/.env`:

| Database | Service | Used for |
|---|---|---|
| `qa-project` (`MONGODB_URL`) | project-service | `programUsers`, `projects`, `programs` |
| `brac-qa-entity` (`ENTITY_MONGODB_URL`) | entity-management | `entities` (the participant entity) |
| `qa-samiksha` | samiksha-service | `observationSubmissions`, `surveySubmissions`, `observations` |

#### 6.1.1 `qa-project.programUsers`: one collection, two kinds of document

The same collection holds a document for every Coach, every Supervisor **and every participant**, all inside one programme (`programId = 6952469bd9f179bdf8abe717`). 949 documents locally. Common fields: `_id`, `userId`, `programId`, `tenantId`, `orgId`, `hierarchy[]`, `entities[]`, `overview{}`, `status`, `createdAt`, `updatedAt`.

**A. A Coach's document** (example: Coach `5347`):

```js
{
  _id: ObjectId('6b11216c01ca3eb0e86c19bf'),
  userId: '5347',                       // the Coach
  programId: '6952469bd9f179bdf8abe717',
  hierarchy: [ { level: 0, id: '3168' } ],   // level 0 = this Coach's Supervisor
  overview: { assigned: 11, inprogress: 5, notonboarded: 6, onboarded: 0, completed: 0,
              graduated: 0, droppedout: 0, not_eligible: 0, reassigned: 1, lastModified: ISODate(...) },
  entities: [                            // the participants under this Coach
    { userId: '3191', name: '…', entityId: '698c579d8b68d700139d72cc',
      status: 'IN_PROGRESS',
      onBoardedProjectId: ObjectId('6b1136bcf7d78dd62295903c'),
      idpProjectId: ObjectId('…'), onBoardingProgress: {…}, idpProgress: {…}, metaInformation: {…} },
    { userId: '…', status: 'REASSIGNED', … }     // history: participant moved away
  ]
}
```

Meaning of the fields that matter here:

| Field path | Meaning |
|---|---|
| `userId` | User-service id of the Coach, as a string |
| `hierarchy[].level / .id` | Level 0 is the boss of this person. For a Coach: the Supervisor. For a participant: the Coach (level 0), then the Supervisor (level 1) |
| `entities[].userId` | The participant's user id |
| `entities[].entityId` | The participant's **entity** id in entity-management. **Never changed by a reassignment.** |
| `entities[].status` | `NOT_ONBOARDED`, `ONBOARDED`, `IN_PROGRESS`, `COMPLETED`, `GRADUATED`, `DROPPED_OUT`, `NOT_ELIGIBLE`, `ACTIVE`, and the new **`REASSIGNED`** |
| `overview.assigned` | Count of entries whose status is not `REASSIGNED` |
| `overview.reassigned` | New field: count of `REASSIGNED` entries |

**B. A participant's own document** (example: participant `3191`):

```js
{
  _id: ObjectId('6a6c4728293473001314f03b'),
  userId: '3191', programId: '6952469bd9f179bdf8abe717',
  hierarchy: [ { level: 0, id: '5347' },    // current Coach
               { level: 1, id: '4720' } ],  // Supervisor above (kept unchanged since f1b015c5)
  status: 'IN_PROGRESS', entities: [], overview: {…}
}
```

This is where "who is my Coach now" is recorded for a participant (`hierarchy` level 0).

#### 6.1.2 How a reassignment changes MongoDB

Moving participant **P** from Coach **A** to Coach **B**:

| Document | Before | After |
|---|---|---|
| Coach **A**, `entities` | `{ userId: P, status: S, …all data… }` | The **same entry kept**, only `status: 'REASSIGNED'`. All its data stays |
| Coach **B**, `entities` | no entry for P | A **full copy** of the entry is pushed, with the original status `S` and all data. If B already had an old `REASSIGNED` entry for P, it is overwritten in place |
| Participant P's own document | `hierarchy: [{0:A},{1:Sup}]` | `hierarchy: [{0:B},{1:Sup}]`. Only level 0 changes |
| Coach A and B `overview` | `assigned` counts P on A | Both recalculated: A's `assigned` −1 and `reassigned` +1, B's `assigned` +1 |

The MongoDB operations (from the helper):

```js
// B: add the copy (guarded so it never duplicates)
updateOne({ _id: B._id, 'entities.userId': { $ne: P } }, { $push: { entities: entity } })
// A: keep the entry as history, flip only the status
updateOne({ _id: A._id },
  { $set: { 'entities.$[e].status': 'REASSIGNED' } },
  { arrayFilters: [{ 'e.userId': P, 'e.status': { $ne: 'REASSIGNED' } }] })
// P: only the coach level changes
updateOne({ _id: P._id }, { $set: { hierarchy: [{ level: 0, id: B }, ...existingUpperLevels] } })
```

#### 6.1.3 How history is preserved (DB-VERIFIED example)

Participant `3191` was moved **9 times** during manual testing. Chain from PostgreSQL: `4890 → 3733 → 4763 → 5348 → 5347 → 5348 → 5345 → 5347 → 5348 → 5347`. Where it is now in MongoDB (`entities` entries for `userId '3191'`):

| Coach document | Entry status | Has onboarding/IDP data? |
|---|---|---|
| 3733 | `REASSIGNED` | no (a thin entry: `userId,name,entityId,status`) |
| 4890 | `REASSIGNED` | no (thin) |
| 4763 | `REASSIGNED` | no (thin) |
| 5345 | `REASSIGNED` | yes |
| 5348 | `REASSIGNED` | yes |
| **5347** | **`IN_PROGRESS`** (live) | yes, same `onBoardedProjectId` as the others |

Participant `3191`'s own document has `hierarchy: [{0:'5347'},{1:'4720'}]`, matching the last move. Every entry carries the same `entityId` `698c579d8b68d700139d72cc`.

The three "thin" entries (only `userId`, `name`, `entityId`, `status`) most likely date from when the participant had not been onboarded yet, so there was no onboarding or IDP data to copy. That is my reading of the data. I did not confirm it by re-running those tests.

#### 6.1.4 Other collections

| Collection | Reassignment impact |
|---|---|
| `qa-project.projects` | **Not modified** by the move. Each project keeps `userId`/`createdBy` (the Coach who created it) and `entityInformation.externalId` (the participant). Participant `3191` has 4 projects, owned by `3129`, `3191`, `5347` and `3191`. |
| `brac-qa-entity.entities` | **Not touched.** Entity `698c579d8b68d700139d72cc` (`entityType: 'participant'`, `metaInformation.externalId: '3191'`) has `updatedAt` 2026-04-13, long before the reassignment tests. |
| `qa-samiksha.observationSubmissions` | **Not modified** by the move. See §7. |

### 6.2 PostgreSQL

Database `brac_utility_local` (local `DATABASE_URL=postgres://…/brac_utility_local`). Owned by the utility service. Tables in the database: `nudge_logs`, `reassignment_logs`, `sequelize_meta`, `sync_logs`. Only `reassignment_logs` belongs to this feature.

#### 6.2.1 Migrations (tracked in `sequelize_meta`)

| Migration file | Purpose |
|---|---|
| `20261127000000-create-reassignment-logs.js` | Creates the table, check constraints and five indexes. Original status values were lowercase |
| `20261201000000-add-reason-to-reassignment-logs.js` | Adds `reason varchar(100)`. Makes `meta` nullable (default `NULL`). Backfills `reason` from `meta->>'reason'` and removes it from `meta` |
| `20261201010000-uppercase-reassignment-log-status.js` | Drops the status check, upper-cases existing rows, sets the default to `'INITIATED'`, re-creates the check as `IN ('INITIATED','SUCCESS','FAILED')` |

All three rows exist in `sequelize_meta` locally (DB-VERIFIED). Sequelize model: `database/models/reassignmentLog.js` (`ReassignmentLog`, `tableName: 'reassignment_logs'`).

#### 6.2.2 Why this table exists

MongoDB shows only the **current** state plus `REASSIGNED` markers. It does not say who moved someone, when, why, in which request, or why a move failed. `reassignment_logs` is the **audit trail and the work queue state**:

- **Audit:** who asked (`created_by`), what moved (`participant_id`, `original_id`, `target_id`), why (`reason`), when (`created_at`/`updated_at`).
- **Workflow:** `INITIATED → SUCCESS | FAILED`. The Kafka consumer decides what is left to do by reading rows still `INITIATED`.
- **Idempotency:** redelivered Kafka messages do nothing once rows are final.
- **Failure reporting:** `error` holds the reason shown to the user.
- **Batching:** one request is one `batch_id`, however many participants and source Coaches.

#### 6.2.3 Columns (verified with `\d reassignment_logs`)

| Column | Type | Null? | Default | Purpose |
|---|---|---|---|---|
| `id` | `bigint` (sequence) | NOT NULL | `nextval(...)` | Primary key. Ordering of rows within a batch |
| `batch_id` | `uuid` | NOT NULL | none | One value per API request. Groups all its participants |
| `tenant_code` | `varchar(100)` | NOT NULL | none | Tenant of the caller (`brac`) |
| `original_id` | `varchar(100)` | NOT NULL | none | **Source Coach** user id (where the participant was) |
| `target_id` | `varchar(100)` | NOT NULL | none | **Destination Coach** user id |
| `participant_id` | `varchar(100)` | NOT NULL | none | The participant's user id |
| `event_type` | `varchar(50)` | NOT NULL | `'PARTICIPANT_REASSIGNMENT'` | Kind of record. Always the default today |
| `status` | `varchar(20)` | NOT NULL | `'INITIATED'` | `INITIATED`, `SUCCESS` or `FAILED` |
| `error` | `text` | NULL | none | Failure reason. NULL on success |
| `created_by` | `varchar(100)` | NOT NULL | none | User id of the Admin or Supervisor who requested it |
| `updated_by` | `varchar(100)` | NULL | none | User id of the requester, set when the row is finalised |
| `meta` | `jsonb` | NULL | `NULL` | Extra info. Today only `{"callerRoles": [...]}` |
| `created_at` | `timestamptz` | NOT NULL | `now()` | When the request was logged |
| `updated_at` | `timestamptz` | NOT NULL | `now()` | When the row last changed (final status time) |
| `reason` | `varchar(100)` | NULL | none | The reason key (or the typed text for *Other*) |

Constraints and indexes (verified):

| Name | Definition |
|---|---|
| `reassignment_logs_pkey` | PRIMARY KEY (`id`) |
| `reassignment_logs_status_check` | `CHECK (status IN ('INITIATED','SUCCESS','FAILED'))` |
| `reassignment_logs_lc_differs_check` | `CHECK (original_id <> target_id)` |
| `reassignment_logs_batch_idx` | (`batch_id`). Used by `summarise` and `handleEvent` |
| `reassignment_logs_participant_idx` | (`tenant_code`, `participant_id`, `created_at`). A participant's history |
| `reassignment_logs_original_idx` | (`tenant_code`, `original_id`) |
| `reassignment_logs_target_idx` | (`tenant_code`, `target_id`) |
| `reassignment_logs_status_idx` | (`status`, `created_at`) |

There are **no foreign keys.** User ids come from another service's database, and MongoDB holds the participant data.

#### 6.2.4 Status tracking, batches and audit

- A row is created `INITIATED` **before** the Kafka event is published.
- The consumer sets it to `SUCCESS` (and `updated_by`) or `FAILED` (plus `error`).
- `batch_id` is shared across all participants of one request, even when they come from several source Coaches. In the local data, batch `cce67f8a` has 25 rows from 6 source Coaches into 1 target.
- `meta` is `{"callerRoles": ["admin"]}` in all 142 local rows. Supervisor rows would show `["tenant_admin"]`, but none exist yet.
- There is no soft-delete and no update of old rows. A participant moved twice has two rows.

#### 6.2.5 Real data (read-only queries run in this session)

Totals:

```sql
SELECT count(*) FILTER (WHERE status='SUCCESS') ok,
       count(*) FILTER (WHERE status='FAILED')  bad,
       count(DISTINCT participant_id) participants,
       count(DISTINCT batch_id) batches
FROM reassignment_logs;
--  ok  | bad | participants | batches
-- -----+-----+--------------+--------
--  137 |   5 |           41 |      81
```

Reason breakdown (`SELECT reason, count(*) … GROUP BY 1`): `workload_rebalancing` 87, `performance_realignment` 16, `coaching_fit` 14, `program_restructuring` 12, `participant_relocation` 8, `lc_leave_resignation` 2, `other` 2, and one typed free-text value (`ff`).

Example rows (a successful batch, abbreviated; `batch` is the first 8 characters of the UUID):

| id | batch | original_id | target_id | participant_id | status | error | created_by | updated_by | reason | meta |
|---|---|---|---|---|---|---|---|---|---|---|
| 224 | 6c134ff9 | 3843 | 5347 | 3836 | SUCCESS | | 3078 | 3078 | coaching_fit | `{"callerRoles": ["admin"]}` |
| 225 | 6c134ff9 | 3843 | 5347 | 3837 | SUCCESS | | 3078 | 3078 | coaching_fit | same |
| 226 | 6c134ff9 | 3843 | 5347 | 3833 | SUCCESS | | 3078 | 3078 | coaching_fit | same |

A failed row:

| id | batch | original_id | target_id | participant_id | status | error | reason |
|---|---|---|---|---|---|---|---|
| 94 | 57f87d95 | 5182 | 5345 | 3466 | FAILED | Participant is not assigned to the source Linkage Champion | workload_rebalancing |

All 5 failed rows have this same error, for participant `3466`.

One participant's full history (`WHERE participant_id = '3191' ORDER BY id`): 9 rows, all `SUCCESS`, and each row's `target_id` equals the next row's `original_id`.

Useful queries:

```sql
-- Everything in one request
SELECT participant_id, original_id, target_id, status, error
FROM reassignment_logs WHERE batch_id = '<uuid>' ORDER BY id;

-- A participant's movement history
SELECT id, original_id AS from_lc, target_id AS to_lc, status, reason, created_at
FROM reassignment_logs WHERE participant_id = '<id>' ORDER BY id;

-- Anything stuck (the consumer did not finish it)
SELECT batch_id, count(*) FROM reassignment_logs
WHERE status = 'INITIATED' AND created_at < now() - interval '5 minutes' GROUP BY 1;

-- Failure reasons
SELECT error, count(*) FROM reassignment_logs WHERE status = 'FAILED' GROUP BY 1;
```

---

## 7. Participant data preservation

### 7.1 The principle

A participant's records are **not stored under their Coach**. They are tied to the **participant**, through the participant's `entityId` (entity-management) and the participant's `userId`. Reassignment changes only **who the Coach is**:

- Coach `entities` entries (one flips to `REASSIGNED`, a copy appears under the new Coach),
- the participant's `hierarchy` level 0,
- the two overview counts.

It never edits, copies or deletes the records below. The `entityId` and `userId` stay the same, so every record stays attached to the same person.

### 7.2 Record by record

| Record | Where it lives | What reassignment does | Evidence |
|---|---|---|---|
| **Onboarding and forms** (onboarding project, consent files, Household Profile) | `projects` (`onBoardedProjectId`) and the entry inside the Coach's `entities` (`onBoardingProgress`, `consentFiles`, …). Household Profile is an observation in `qa-samiksha` | The **whole entry is copied** to the new Coach, so `onBoardedProjectId`, `onBoardingProgress` and consent files go with it. The project document itself is untouched | DB-VERIFIED: entries for `3191` under 5345, 5348 and 5347 all hold `onBoardedProjectId 6b1136bc…903c` |
| **IDP** | `projects` (`idpProjectId`), entry holds `idpProjectId`, `idpProgress` | Same: copied with the entry, project untouched | DB-VERIFIED (`idpProjectId` present on the copied entries). IDP project `6b1137ce…9117` has `userId: '3191'`, `createdBy: '5347'` |
| **Progress updates to onboarding/IDP** | `programUsers` entry | Updates after a move go to the participant's **current** Coach entry (committed in `5cc7124b`). `REASSIGNED` entries are never updated | CODE-REVIEWED |
| **Edit access to projects** | `projects.acl` | The new Coach can edit a project created by the old Coach (uncommitted change) | CODE-REVIEWED, uncommitted |
| **Log Visit** | `qa-samiksha.observationSubmissions` (`observationInformation.name = 'Log Visit'`) | Not modified. Submission keeps `entityId` (participant) and `createdBy` (the Coach who recorded it) | DB-VERIFIED: participant `3191` has 3 Log Visit submissions, all created by Coach `5347` |
| **Individual/Enterprise Visit** | same collection | Not modified | DB-VERIFIED: 2 submissions for `3191` |
| **Midline Survey**, **Endline Survey** | same collection (names `Midline Survey`, `Endline Survey`, plus `… 2` variants) | Not modified | DB-VERIFIED: `3191` has a draft Midline (Coach `5347`) and Endline submissions created by two different Coaches (`5347` and `5348`) |
| **Group Check-Ins** | same collection, but **saved on the Coach's entity** (`entityType: 'linkageChampion'`, `entityExternalId` = Coach id), naming the participant in the answers | Not modified. Old check-ins stay under the old Coach's entity. The new Coach sees them through the answer filter in the uncommitted samiksha change | DB-VERIFIED for the entity type. The visibility to the new Coach is CODE-REVIEWED, uncommitted |
| **Intervention Completion Survey** | Named in `app.constant.ts` (`solutionNamesOrder`). **No submission with this name exists in the local `qa-samiksha`** | Expected to behave like the other submissions (keyed by participant), but I could not verify it | **UNVERIFIED** |
| **All other history** | `projects`, `observationSubmissions`, `surveySubmissions` | Nothing in the reassignment code writes to them | CODE-REVIEWED: I read the reassignment helper end to end. It writes only to `programUsers` |

### 7.3 Evidence for "history under more than one Coach"

Query on `qa-samiksha.observationSubmissions`, grouping by `entityId` and collecting distinct `createdBy`: several participants have submissions from **two different Coaches**. For example the entity `6a59f07bd8b9a10014ceca37` has 21 submissions with `createdBy` `5345` and `4836`. Those are records that stayed in place after the participant changed Coach.

I cannot prove from the data alone that every such pair came from a reassignment. A `createdBy` can also be a participant or another user. I give it as supporting evidence, not as proof.

### 7.4 Plain-language version

Think of the participant as a folder in a filing cabinet, and the Coach as a name written on the folder's tab. Reassignment crosses out the old name and writes the new one. It also leaves a photocopy of the "this participant belongs to me" slip in the old Coach's drawer, stamped "Reassigned". Nothing inside the folder is touched.

---

## 8. Testing and verification

### 8.1 Automated tests that exist and that I ran

`brac-utility-service/src/test/reassignment.test.js`, result **7 passed, 0 failed** (0.176 s), using mocked Sequelize, Kafka and project service:

| # | Test | Covers |
|---|---|---|
| 1 | `start` logs INITIATED rows and publishes a REQUESTED event, without moving anyone | De-duplication (10 listed twice gives 2 rows), event content, `supervisorId` for a Supervisor caller |
| 2 | `start` closes the rows as failed when the event cannot be published | Kafka down: 503 and `FAILED` rows |
| 3 | `handleEvent` moves participants and sets success / failed per row, then publishes COMPLETED | **Partial success** (one moved, one failed with "not in source") |
| 4 | `handleEvent` marks every row failed when the project service call throws | HTTP failure to the project service |
| 5 | A redelivered event does nothing once rows are final | Idempotency: project service called once |
| 6 | One batch can span several source LCs | One `batchId`, one project-service call per source, mixed outcome |
| 7 | Rejects a participant whose source LC is the target LC | 400 for same source and target |

**Not covered by any automated test (PENDING):** the controller (auth, 401/403/409/202 mapping), the project-service `reassignParticipants` (hierarchy rules, rollback), the samiksha changes, and the whole frontend. No frontend test file mentions reassignment.

### 8.2 API tests I ran with curl (no valid token)

| Call | Result |
|---|---|
| `POST :4005/brac-utility/v1/reassignment/start`, `x-auth-token: bad` | `{"responseCode":"UNAUTHORIZED","message":"UNAUTHORIZED_REQUEST","result":[]}` (401) |
| `POST :3567/brac-utility/v1/reassignment/start`, no token | HTTP **401** (so the gateway proxy reaches the utility service) |
| `POST :3567/api/brac-utility/…` | `Cannot POST …` (the running gateway process does not strip `/api`) |
| `GET :4005/brac-utility/v1/reassignment/list` | `{"responseCode":"RESOURCE_ERROR","message":"Requested resource not found!"}` (404; no list API exists) |

A **successful** API call with a real Admin or Supervisor token was **not made by me**. The successful behaviour is proven by the database rows in §8.3.

### 8.3 What the earlier manual runs proved (database evidence)

| Case | Evidence | Verdict |
|---|---|---|
| **Single and small bulk moves, Admin role** | 81 batches, 142 rows, all with `meta.callerRoles = ["admin"]`, `created_by = 3078`. Example batch of 3 (`6c134ff9`) and batch of 1 (`9af3c202`) | DB-VERIFIED |
| **Large bulk, many sources into one target** | Batch `cce67f8a`: 25 participants, 6 source Coaches, 1 target, all `SUCCESS` | DB-VERIFIED |
| **Several participants from several sources in one request** | Batches `0af182a8` (8 rows, 3 sources), `aea25722` (5 rows, 3 sources), `1145db51` (2 rows, 2 sources) | DB-VERIFIED |
| **Participant moved repeatedly, and back** | Participant `3191`: 9 successful moves, returns to Coaches 5347 and 5348 more than once | DB-VERIFIED. Shows the "revive old `REASSIGNED` entry" path works |
| **Failure: participant not under the source Coach** | 5 `FAILED` rows with the exact text, participant `3466` | DB-VERIFIED |
| **Each reason in the list** | All six fixed reasons plus `other` and one custom text appear in `reason` | DB-VERIFIED |
| **Different participant statuses** | The `entities` statuses present locally include `NOT_ONBOARDED`, `IN_PROGRESS`, `ONBOARDED`, `ACTIVE`, `DROPPED_OUT`, `NOT_ELIGIBLE`. Reassigned entries keep their original status on the target (`3191` is `IN_PROGRESS` under 5347). I did not record, per log row, the status each participant had at the time | Partly DB-VERIFIED (see note) |
| **Partial success (some fail, some pass)** | UNIT-TESTED only. No real batch in the log has both `SUCCESS` and `FAILED` | **Not DB-verified** |
| **Already-assigned participant** | Frontend skip logic and the backend message exist. No log row has this error | CODE-REVIEWED only |
| **Supervisor role** | `callerRoles` shows only `admin`. No `tenant_admin` row exists | **Not DB-verified** |

Note on statuses: the frontend hides `DROPPED_OUT`, `NOT_ELIGIBLE`, deactivated and similar participants from the table, so they are normally not selectable. The backend does not block them (§10).

### 8.4 Before/after verification (reconciliation I ran)

For each of the 41 participants in the log, take the **latest** `SUCCESS` row's `target_id` and compare it with MongoDB:

```
For each participant P with last SUCCESS target T:
  A) programUsers{userId:P}.hierarchy[level 0].id == T
  B) exactly ONE Coach document has a non-REASSIGNED entry for P, and it is T
```

Result: `{"participants":41,"consistent":41,"hierarchyMismatch":0,"entityMismatch":0,"inMoreThanOneLC":0}`.

So for all 41 participants, PostgreSQL and MongoDB agree, and nobody sits live under two Coaches.

Overview consistency across every Coach document that has entities (75 documents): `overview.assigned` equals the count of non-`REASSIGNED` entries and `overview.reassigned` equals the count of `REASSIGNED` entries. **0 mismatches.** There are 105 `REASSIGNED` entries in total.

Manual before/after check for one participant (what to run yourself):

```js
// MongoDB shell, db = qa-project
// BEFORE and AFTER: where is participant P live, and where is the history?
db.programUsers.find(
  { 'entities.userId': 'P' },
  { userId: 1, 'entities.$': 1 }
)
// the participant's own current Coach:
db.programUsers.findOne({ userId: 'P' }, { hierarchy: 1 })
// counts on both Coaches:
db.programUsers.find({ userId: { $in: ['A', 'B'] } }, { userId: 1, overview: 1 })
```

Expected after moving P from A to B: A's entry for P has `status: 'REASSIGNED'`, B has a live entry with the old status, P's `hierarchy` level 0 is B, A's `overview.assigned` is down 1, `overview.reassigned` is up 1, B's `assigned` is up 1.

### 8.5 Frontend testing

I did **not** drive the UI. No frontend automated test exists. Behaviour in §3 is **CODE-REVIEWED**, with the following end results visible in the database because the UI produced them: bulk requests with participants from several Coaches, single moves, and the reasons list.

A manual UI test plan that matches the code, for the demo or QA:

| # | Test | Expected |
|---|---|---|
| 1 | Admin opens Participant Reassign | Coaches and counts load. Supervisor filter visible |
| 2 | Supervisor opens it | Only their Coaches. Supervisor filter hidden |
| 3 | Coach tries `/assign-users` | Not reachable |
| 4 | Filter by Province, Site, Coach, name | Table narrows, page resets to 1 |
| 5 | Select 3 rows across 2 pages | "Clear Selection (3)". Proceed says "…3 Participants…" |
| 6 | Proceed without a reason | Button disabled |
| 7 | Single reassign via row button | Single modal. Current Coach not in the destination list |
| 8 | Bulk execute, all succeed | Success toast. Modal closes. Counts change. Filters reset |
| 9 | Choose a destination that is also the source of some rows | Those rows are skipped, toast shows "(N already assigned, skipped)" |
| 10 | Everyone already with the destination | Warning toast, no request sent |
| 11 | Stop the project service, then execute | Error toast with the reason. Modal stays open. Rows `FAILED` |
| 12 | *Other* with a typed reason | Stored in `reason` (up to 100 characters, see §10) |

### 8.6 Known limitations, pending work and risks

| # | Item | Level |
|---|---|---|
| 1 | **Custom reason longer than 100 characters will fail.** The input allows 500 (`maxLength={500}`). The database column is `varchar(100)`. The insert would raise a database error, and the controller re-throws errors without `statusCode`, so the user gets a 500. Not executed, so this is a reading of the code | CODE-REVIEWED risk |
| 2 | **Uncommitted work.** Samiksha edits, the project-service `isCurrentCoachOfProjectParticipant` edit and `configs.json` gateway route, and the gateway proxy in `interface-service` are not committed. Without the samiksha edits the new Coach does not see earlier visits and surveys | PENDING |
| 3 | **`roles.js` was removed in the last utility commit** (`f6219b5` "not part of PR #4") but the controller and service `require` it. The file is staged again locally. If it is not committed, the service fails to start with "Cannot find module" | **Must fix before merge** |
| 4 | **Eligibility is only a display rule.** The backend will move a dropped-out, deactivated or ineligible participant if someone calls the API directly | PENDING decision |
| 5 | **Selected but filtered-out participants.** Step 2's count uses `selected.size`, but the bulk list uses `participants.filter(selected)`, the currently filtered list. A participant selected earlier and then hidden by a new filter is shown in the count but missing from the confirm list and from the request | CODE-REVIEWED gap |
| 6 | **202 handling.** If the consumer takes longer than 20 s, the UI reports unfinished rows as failed ("still processing") even though they may succeed a moment later. The UI does not poll. The list is not refreshed in that case unless something else succeeded | Known behaviour |
| 7 | **No MongoDB transaction.** The per-participant steps are separate writes, with a compensating rollback. A crash between steps could leave one participant half-moved. Overview recount is also done once at the end | Design risk |
| 8 | **Sequential processing.** One Coach pair is processed participant by participant. Very large batches may exceed 20 s and return 202 | Design limit |
| 9 | **Single Kafka partition.** One consumer processes events in order. Fine for one instance, a bottleneck at scale | Design limit |
| 10 | **Supervisor path never run.** The 403 rule ("Both Linkage Champions must be mapped to the supervisor") and the Supervisor UI were not exercised in the logged data | PENDING test |
| 11 | **Destination list can include source Coaches.** Handled by skipping, not by hiding | Minor UX |
| 12 | **Admin Coach list is capped** at 20 pages × 100 Coaches in `lcData.ts` | Minor limit |
| 13 | **`/api` prefix handling in deployed environments** is not defined in these repos (§4.6) | To confirm |
| 14 | **No notification consumer** for `PARTICIPANT_REASSIGNMENT_COMPLETED`. The event is published but nothing acts on it. No email or push goes to the participant or Coaches | PENDING (future) |
| 15 | **Intervention Completion Survey preservation** not verifiable locally | UNVERIFIED |
| 16 | **`webpack.config.js` port change 3000 → 3008** is in the feature commits but unrelated to the feature | Cleanup |
| 17 | **No automated tests** for the controller, the project-service helper, the samiksha edits or the frontend | PENDING |

---

## 9. File and endpoint index (quick reference)

| Layer | File | Purpose |
|---|---|---|
| Frontend | `src/screens/AssignUsers/ParticipantReassign/index.tsx` | Step 1, selection, `handleReassign` |
| Frontend | `…/DestinationPolicy/index.tsx` | Step 2 |
| Frontend | `…/ReassignParticipantModal.tsx` | Confirm modal |
| Frontend | `…/lcData.ts` | Data loader and cache |
| Frontend | `src/services/assignUsersService.ts` | `reassignParticipants()` |
| Utility | `src/controllers/v1/reassignment.js` | `POST …/reassignment/start` |
| Utility | `src/services/reassignmentService.js` | Log rows, Kafka, per-source processing |
| Utility | `src/services/projectService.js`, `userService.js` | HTTP clients |
| Utility | `src/configs/kafka.js` | Consumer |
| Utility | `src/database/models/reassignmentLog.js` + 3 migrations | Table |
| Project | `controllers/v1/programUsers.js`, `module/programUsers/helper.js` | Internal move |
| Project | `generics/services/programUsers.js`, `databaseQueries/programUsers.js` | Hide `REASSIGNED`, recount |
| Samiksha | `module/observations/helper.js`, `module/observationSubmissions/helper.js` | History visibility (uncommitted) |
| Database | PostgreSQL `brac_utility_local.reassignment_logs` | Audit and workflow |
| Database | MongoDB `qa-project.programUsers` | Mapping |
