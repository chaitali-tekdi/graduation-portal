import { getUsersList } from '../../../services/usersService';
import { getMappedParticipantsForLC, getParticipants, getMappedLCsForSupervisor } from '../../../services/assignUsersService';

export type LCItem = {
  id: string;
  name: string;
  site: string;
  province: string;
  /** Participants currently assigned (program-level count) */
  count: number;
  /** Participants currently mapped to this LC, from the LC's program-user record (id + name only) */
  participants: Array<{ userId: string; name: string }>;
};

/**
 * Dropped-out or deactivated participants are not eligible for reassignment: hidden from every list and count.
 * Display-only; assignments and records are never changed. `status` is the participant status, `userDetails.status`
 * the account status.
 */
export const isIneligibleParticipant = (e: any): boolean => {
  const norm = (v: any) => String(v ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  const st = norm(e?.status);
  const acct = norm(e?.userDetails?.status ?? e?.accountUserStatus);
  return (
    st === 'DROPPED_OUT' || st === 'DROPOUT' || st === 'DEACTIVATED' || st === 'INACTIVE' ||
    st === 'NOT_ELIGIBLE' || st === 'INELIGIBLE' ||
    acct === 'INACTIVE' || acct === 'DEACTIVATED'
  );
};

const CACHE_TTL_MS = 30_000;
let cache: { key: string; at: number; promise: Promise<LCItem[]> } | null = null;

/** One LC from the account-search / mapped-LC row. No per-LC request: the count comes from the program-level overview. */
const toLcItem = (lc: any, assignedByLc: Map<string, number>, entitiesByLc: Map<string, any[]>): LCItem => {
  const id = String(lc.id || '');
  return {
    id,
    name: lc.name || lc.full_name || lc.email || '',
    site:
      lc.site?.label ||
      lc.userDetails?.site?.label ||
      lc.userDetails?.district?.label ||
      lc.userDetails?.local_municipality?.label ||
      '',
    province: lc.province?.label || lc.userDetails?.province?.label || '',
    // Count only eligible participants when the entity list is known; otherwise fall back to the program-level count
    count: entitiesByLc.has(id) ? (entitiesByLc.get(id) || []).length : assignedByLc.get(id) ?? 0,
    participants: (entitiesByLc.get(id) || []).map((e: any) => ({ userId: String(e.userId), name: e.name || '' })),
  };
};

/**
 * Participants currently mapped to one LC (always a fresh request, never cached, so the table reflects the latest
 * assignment data). Used only for the LC(s) whose participants are actually shown.
 */
export const fetchLcParticipants = async (programId: string, lcId: string): Promise<any[]> => {
  const res: any = await getMappedParticipantsForLC({
    userId: lcId,
    programId,
    type: 'user',
    page: 1,
    limit: 500,
    search: '',
  });
  return (res.result?.data || []).filter((r: any) => r?.status !== 'REASSIGNED' && !isIneligibleParticipant(r));
};

const fetchLinkageChampions = async (programId: string, supervisorId?: string): Promise<LCItem[]> => {
  let lcRows: any[];
  if (supervisorId) {
    // Supervisor / tenant admin: only the LCs mapped to them (same call Assign Users makes)
    const mapped = await getMappedLCsForSupervisor({
      userId: supervisorId,
      programId,
      type: 'org_admin',
      page: 1,
      limit: 500,
    });
    lcRows = (mapped.result?.data || []).map((r: any) => ({
      ...r,
      id: r.userId || r.userDetails?.id,
      name: r.name || r.userDetails?.name,
    }));
  } else {
    // Same call User Management makes for All Roles -> Linkage Champion
    // The account search is paged (sorted by name, 100 per page): read every page, otherwise Coaches past the first
    // 100 never reach the destination list / Supervisor filter
    lcRows = [];
    for (let page = 1; page <= 20; page++) {
      const lcResponse = await getUsersList({
        tenant_code: 'brac',
        type: 'org_admin',
        role: 'org_admin',
        page,
        limit: 100,
      });
      const rows = lcResponse.result?.data || [];
      lcRows.push(...rows);
      const total = lcResponse.result?.total ?? lcResponse.result?.count;
      if (rows.length < 100 || (typeof total === 'number' && lcRows.length >= total)) break;
    }
  }

  // Program-level assigned count per LC (same source as User Management: overview.assigned)
  const assignedByLc = new Map<string, number>();
  const entitiesByLc = new Map<string, any[]>();
  try {
    const programRes = await getParticipants(programId, {
      excludeMapped: false,
      limit: Math.max(lcRows.length, 100),
      userIds: lcRows.map((lc) => lc.id).filter(Boolean),
      searchType: 'org_admin',
    });
    (programRes.result?.data || []).forEach((row: any) => {
      const key = String(row.userId ?? row.userDetails?.id ?? row.id ?? '');
      if (key) {
        assignedByLc.set(key, Number(row.overview?.assigned ?? 0));
        entitiesByLc.set(
          key,
          // REASSIGNED entries are history of participants that moved to another LC
          Array.isArray(row.entities)
            ? row.entities.filter((e: any) => e?.status !== 'REASSIGNED' && !isIneligibleParticipant(e))
            : []
        );
      }
    });
  } catch (e) {
    console.warn('Could not load program-level LC assigned counts', e);
  }

  return lcRows.map((lc: any) => toLcItem(lc, assignedByLc, entitiesByLc)).filter((lc) => lc.id);
};

/** Secondary line shown under a Coach's name in every LC modal: "N assigned participants" (same count as the LC list) */
export const formatLcCount = (count: number, t: (key: string) => string): string =>
  t('admin.assignUsers.participantReassign.assignedCount').replace('{{count}}', String(count));

/** The one LC label used by every LC modal: "Name — Site (N active participants)" (no site: "Name (N active participants)") */
export const formatLcLabel = (lc: Pick<LCItem, 'name' | 'site' | 'count'>, t: (key: string) => string): string =>
  t(
    lc.site
      ? 'admin.assignUsers.participantReassign.step2.lcOption'
      : 'admin.assignUsers.participantReassign.step2.lcOptionNoSite'
  )
    .replace('{{name}}', lc.name)
    .replace('{{site}}', lc.site)
    .replace('{{count}}', String(lc.count));

/** Drop the shared LC cache so the next load reflects the latest assignment counts. */
export const invalidateLinkageChampions = () => {
  cache = null;
};

/**
 * After a reassignment reload the LC list (a couple of requests, no per-LC participant fan-out) so the per-LC counts
 * are current.
 */
export const refreshLinkageChampions = (programId: string, supervisorId?: string): Promise<LCItem[]> => {
  invalidateLinkageChampions();
  return loadLinkageChampions(programId, supervisorId);
};

/** Shared, de-duplicated LC loader: both Reassign steps reuse one set of requests. */
export const loadLinkageChampions = (programId: string, supervisorId?: string): Promise<LCItem[]> => {
  const now = Date.now();
  const key = `${programId}|${supervisorId || ''}`;
  if (cache && cache.key === key && now - cache.at < CACHE_TTL_MS) return cache.promise;
  const promise = fetchLinkageChampions(programId, supervisorId);
  cache = { key, at: now, promise };
  promise.catch(() => {
    if (cache?.promise === promise) cache = null;
  });
  return promise;
};
