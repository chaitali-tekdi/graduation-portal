import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ViewProps, TextProps } from 'react-native';
import {
  VStack,
  HStack,
  Text,
  Card,
  Box,
  LucideIcon,
  Heading,
  Button,
  ButtonText,
  Badge,
  BadgeText,
  Checkbox,
  CheckboxIndicator,
  CheckboxIcon,
  CheckIcon,
  Pressable,
  useToast,
  Toast,
  ToastTitle,
} from '@ui';
import DataTable from '@components/DataTable';
import PaginationControls from '@components/DataTable/PaginationControls';
import FilterButton from '@components/Filter';
import { AssignUsersStyles as CardStyles } from '@components/UserAvatarCard/Styles';
import { styles as tableStyles } from '@components/DataTable/Styles';
import type { ColumnDef } from '@app-types/components';
import { useLanguage } from '@contexts/LanguageContext';
import { useAuth, useIsSupervisor } from '@contexts/AuthContext';
import { theme } from '@config/theme';
import { TYPOGRAPHY } from '@constants/TYPOGRAPHY';
import { getInitials } from '@utils/helper';
import { ENTITY_TYPE } from '@constants/app.constant';
import { useParticipantFilterOptions } from '@constants/ASSIGN_USERS_FILTERS';
import { loadLinkageChampions, refreshLinkageChampions, fetchLcParticipants, formatLcCount, isIneligibleParticipant, type LCItem } from './lcData';
import { reassignParticipants, getMappedLCsForSupervisor } from '../../../services/assignUsersService';
import { getUsersList } from '../../../services/usersService';
import { ParticipantReassignStyles as styles } from './Styles';
import DestinationPolicy from './DestinationPolicy';
import { DestinationPolicyStyles } from './DestinationPolicy/Styles';
import ReassignParticipantModal, { type ReassignParticipant } from './ReassignParticipantModal';

declare const process: { env: { [key: string]: string | undefined } } | undefined;


const ALL_LCS = 'all-lcs';

const ParticipantReassign = () => {
  const { t } = useLanguage();
  const { user } = useAuth();
  const isSupervisor = useIsSupervisor();
  // Supervisor / tenant admin only works with their own mapped LCs
  const supervisorId = isSupervisor ? String((user as any)?.id || (user as any)?._id || '') : undefined;
  const [filterValues, setFilterValues] = useState<Record<string, any>>({});
  const [lcs, setLcs] = useState<LCItem[]>([]);
  const [participants, setParticipants] = useState<any[]>([]);
    const [lcsLoaded, setLcsLoaded] = useState(false);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [reassignTarget, setReassignTarget] = useState<ReassignParticipant | null>(null);
  const [bulkTarget, setBulkTarget] = useState<{ id: string; name: string; reason: string; participants: ReassignParticipant[] } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // Participants the API rejected as ineligible (dropped out, deactivated, ...): removed from the table at once, so the
  // UI follows the server even when the status is not yet known from the loaded data (e.g. a deactivated account)
  const [rejectedIds, setRejectedIds] = useState<Set<string>>(new Set());
  // Bumped after a successful reassignment to remount Step 1 / Step 2 filters with no previous values
  const [resetKey, setResetKey] = useState(0);
  // Static participant details (province, site, pathway) by id: they don't change on reassignment, so they are
  // read once from the entities API of an LC the user picks and then reused (no per-participant / per-LC refetch)
  const detailsRef = useRef<Record<string, any>>({});
  const [detailsVersion, setDetailsVersion] = useState(0);
  // Which LC + participant set the details were last read for (one read per LC / membership change)
  const detailsSigRef = useRef('');
  const selectedLcRef = useRef('');
  // The selected LC when it isn't part of the loaded LC list (that list is capped)
  const [extraScope, setExtraScope] = useState<{ lc: LCItem; rows: any[] } | null>(null);
  // id -> name of LCs seen in the filter (the filter value is just the id)
  const lcNamesRef = useRef<Map<string, string>>(new Map());
  const toast = useToast();

  const { filterByProvince, site, search, fromLC } = filterValues;
  const selectedLcId = fromLC && fromLC !== ALL_LCS ? String(fromLC) : '';

  const { filters: provinceSiteFilters } = useParticipantFilterOptions(filterByProvince, true);

  // Feeds the shared "choose LC" modal with one account-search call per page (same approach as Choose Supervisor),
  // so opening the filter never depends on / triggers the per-LC participant requests.
  // Province/site are parameters so the Reassign modal's "New Linkage Champion" uses this exact same fetch.
  const fetchLCs = useCallback(
    async (
      { page, limit, search }: { page: number; limit: number; search?: string },
      filterByProvince?: any,
      site?: any
    ) => {
      const isAll = (v: any) => !v || String(v).startsWith('all-');
      let rows: any[];
      let count: number | undefined;
      // The backend caps a page at 100 rows and silently ignores a larger `limit`: read several pages when asked for more
      const SERVER_PAGE = 100;
      const readRows = async (
        read: (p: number, size: number) => Promise<{ rows: any[]; total?: number }>
      ): Promise<{ rows: any[]; total?: number }> => {
        if (limit <= SERVER_PAGE) return read(page, limit);
        const all: any[] = [];
        let total: number | undefined;
        for (let p = 1; all.length < limit; p++) {
          const r = await read(p, SERVER_PAGE);
          all.push(...r.rows);
          total = r.total ?? total;
          if (r.rows.length < SERVER_PAGE || (typeof total === 'number' && all.length >= total)) break;
        }
        return { rows: all.slice(0, limit), total };
      };
      if (supervisorId) {
        // Supervisor / tenant admin: only the LCs mapped to them (same call Assign Users makes)
        // @ts-ignore - injected by webpack DefinePlugin / available in React Native
        const programId = process.env.GLOBAL_LC_PROGRAM_ID as string;
        const res = await readRows(async (p, size) => {
          const r: any = await getMappedLCsForSupervisor({
            userId: supervisorId,
            programId,
            type: 'org_admin',
            page: p,
            limit: size,
            search: search || '',
          });
          return { rows: r.result?.data || [], total: r.result?.total ?? r.result?.count ?? r.total };
        });
        rows = res.rows.map((r: any) => ({
          ...r,
          id: r.userId || r.userDetails?.id,
          name: r.name || r.userDetails?.name,
        }));
        count = res.total;
      } else {
        const res = await readRows(async (p, size) => {
          const r: any = await getUsersList({
            tenant_code: 'brac', // explicit: getUsersList's default reads `process`, which does not exist in the browser
            type: 'org_admin',
            role: 'org_admin',
            page: p,
            limit: size,
            search: search || undefined,
            province: isAll(filterByProvince) ? undefined : String(filterByProvince),
            site: isAll(site) ? undefined : String(site),
          });
          return { rows: r.result?.data || [], total: r.result?.total ?? r.result?.count };
        });
        rows = res.rows;
        count = res.total;
      }
      // Same label + active-participant count as the Select Destination LC modal: counts come from the shared,
      // cached LC list (no extra requests)
      let countsById = new Map<string, LCItem>();
      try {
        // @ts-ignore - injected by webpack DefinePlugin / available in React Native
        const programId = process.env.GLOBAL_LC_PROGRAM_ID as string;
        if (programId) countsById = new Map((await loadLinkageChampions(programId, supervisorId)).map((lc) => [lc.id, lc]));
      } catch (e) {
        console.warn('Could not load LC participant counts', e);
      }
      rows.forEach((r: any) => r.id && lcNamesRef.current.set(String(r.id), r.name || r.full_name || r.email || ''));
      return {
        data: rows
          .filter((r: any) => r.id)
          .map((r: any) => {
            const name = r.name || r.full_name || r.email || '';
            const known = countsById.get(String(r.id));
            return {
              ...r,
              value: String(r.id),
              // Name on the first line, assigned participant count on the secondary line (the modal shows `status`)
              label: name,
              status: formatLcCount(known?.count ?? 0, t),
              count: known?.count ?? 0,
              name,
            };
          }),
        total: count ?? rows.length,
      };
    },
    [supervisorId, t]
  );
  // "From Current Linkage Champion" filter modal: every Coach in the logged-in user's scope (Admin: all, Supervisor: their
  // mapped LCs), each with its actual assigned participant count (Coaches with 0 participants are hidden). Fetches the scope once and pages
  // client-side.
  const fetchLCsForSelect = useCallback(
    async ({ page, limit, search }: { page: number; limit: number; search?: string }) => {
      const all = await fetchLCs({ page: 1, limit: 2000, search }, filterByProvince, site);
      // Hide Coaches with 0 assigned participants
      const rows = all.data.filter((r: any) => (r.count ?? 0) > 0);
      return {
        data: rows.slice((page - 1) * limit, page * limit),
        total: rows.length,
      };
    },
    [fetchLCs, filterByProvince, site, reloadKey]
  );

  const filterOptions = useMemo(() => {
    const [provinceFilter, siteFilter] = provinceSiteFilters;
    return [
      provinceFilter && { ...provinceFilter, nameKey: 'admin.assignUsers.participantReassign.province' },
      siteFilter && { ...siteFilter, nameKey: 'admin.assignUsers.participantReassign.site' },
      {
        nameKey: 'admin.assignUsers.participantReassign.fromCurrentLC',
        attr: 'fromLC',
        // Opens the shared paginated "choose LC" modal; its title comes from placeholderKey
        type: 'paginated-select' as const,
        bg: DestinationPolicyStyles.input.bg,
        placeholderKey: 'admin.assignUsers.participantReassign.allLCs',
        fetchFn: fetchLCsForSelect,
        // Re-query only when the scope changes (not when the per-LC participant data loads)
        dependencyKey: `${filterByProvince ?? ''}|${site ?? ''}|${supervisorId ?? ''}|${reloadKey}`,
        pageSize: 20,
        showSearch: true,
      },
      {
        nameKey: 'admin.assignUsers.participantReassign.searchLabel',
        attr: 'search',
        type: 'search' as const,
        data: [],
        placeholderKey: 'admin.assignUsers.participantReassign.searchPlaceholder',
      },
    ].filter(Boolean);
  }, [provinceSiteFilters, fetchLCsForSelect, filterByProvince, site, supervisorId, reloadKey]);

  // Fetch all LCs with the participants currently assigned to each
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      // @ts-ignore - injected by webpack DefinePlugin / available in React Native
      const programId = process.env.GLOBAL_LC_PROGRAM_ID;
      if (!programId) {
        console.error('GLOBAL_LC_PROGRAM_ID is not defined in environment variables');
        setLcsLoaded(true);
        return;
      }
      try {
        // Always read fresh when the tab opens: assignments made elsewhere (e.g. Participant to LC) must show up
        // immediately instead of waiting for the 30 s cache to expire
        const list = await refreshLinkageChampions(programId, supervisorId);
        if (!cancelled) setLcs(list);
      } catch (error) {
        console.error('Error fetching linkage champions:', error);
        if (!cancelled) setLcs([]);
      } finally {
        if (!cancelled) setLcsLoaded(true);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [supervisorId]);

  // The ONE entities request: the selected Linkage Champion (userId = the LC, never a participant), limit 500, so a
  // single response carries every participant with userDetails (province, site, pathway). It runs only when an LC is
  // selected and some of its participants have no details yet: not on paging, filtering or opening the section, and
  // not after a reassignment unless the selected LC received participants it hasn't read yet.
  selectedLcRef.current = selectedLcId;
  // The entities endpoint reports the latest status of each participant (entity status, account status, pending
  // dropout request): anyone it reports as ineligible is removed from the table
  const hideIneligible = (rows: any[]) => {
    const ids = rows.filter((r) => isIneligibleParticipant(r)).map((r) => String(r.userId || r.userDetails?.id || ''));
    if (ids.length) setRejectedIds((prev) => new Set([...prev, ...ids.filter(Boolean)]));
  };
  useEffect(() => {
    if (!lcsLoaded || !selectedLcId) {
      setExtraScope(null);
      return;
    }
    const lc = lcs.find((l) => l.id === selectedLcId);
    if (lc && lc.participants.every((p) => detailsRef.current[p.userId])) return;
    const sig = `${selectedLcId}|${lc ? lc.participants.map((p) => p.userId).join(',') : 'unlisted'}`;
    if (detailsSigRef.current === sig) return;
    detailsSigRef.current = sig;
    // @ts-ignore - injected by webpack DefinePlugin / available in React Native
    const programId = process.env.GLOBAL_LC_PROGRAM_ID as string;
    fetchLcParticipants(programId, selectedLcId, true)
      .then((rows) => {
        rows.forEach((r: any) => {
          const id = String(r.userId || r.userDetails?.id || '');
          if (id) detailsRef.current[id] = r.userDetails || {};
        });
        hideIneligible(rows);
        setDetailsVersion((v) => v + 1);
        // The selected LC isn't in the (capped) loaded LC list: its response also supplies the rows
        if (!lc && selectedLcRef.current === selectedLcId) {
          setExtraScope({
            lc: { id: selectedLcId, name: lcNamesRef.current.get(selectedLcId) || '', site: '', province: '', count: rows.length, participants: [] },
            rows,
          });
        }
      })
      .catch((error) => console.warn(`Could not load participants mapped to LC ${selectedLcId}`, error));
  }, [lcsLoaded, selectedLcId, lcs]);

  // LC(s) in scope with their participants, built from the bulk LC data (no per-LC requests)
  const scopeData = useMemo(() => {
    const toRow = (p: { userId: string; name: string }) => ({
      userId: p.userId,
      name: p.name,
      userDetails: detailsRef.current[p.userId],
    });
    // Details load lazily; once known, hide deactivated accounts (dropouts are already excluded at source)
    const eligible = (rows: any[]) => rows.filter((r) => !isIneligibleParticipant(r));
    if (selectedLcId) {
      const lc = lcs.find((l) => l.id === selectedLcId);
      if (lc) return [{ lc, rows: eligible(lc.participants.map(toRow)) }];
      return extraScope && extraScope.lc.id === selectedLcId ? [{ ...extraScope, rows: eligible(extraScope.rows) }] : [];
    }
    return lcs.filter((l) => l.participants.length > 0).map((l) => ({ lc: l, rows: eligible(l.participants.map(toRow)) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lcs, selectedLcId, extraScope, detailsVersion]);

  // Participants of the LC(s) in scope. Province, site and search are applied on those rows, so the table always
  // matches the filters.
  useEffect(() => {
    if (!lcsLoaded) return;
    const all: any[] = [];
    const seen = new Set<string>();
    scopeData.forEach(({ lc, rows }) =>
      rows.forEach((r: any) => {
        const id = String(r.userId || r.userDetails?.id || '');
        if (!id || seen.has(id) || rejectedIds.has(id)) return;
        seen.add(id);
        const d = r.userDetails || {};
        all.push({
          id,
          value: id,
          name: d.name || r.name || d.email || '',
          email: d.email || '',
          currentLc: lc.name,
          currentLcId: lc.id,
          pathway: d.pathway?.label || d.pathway || r.pathway?.label || r.pathway || '',
          // Participant's own location; until their details are read, the coach's location stands in for it
          province: d.province?.label || lc.province || '',
          lcProvince: lc.province,
          lcSite: lc.site,
          site: d.site?.label || d.district?.label || d.local_municipality?.label || lc.site || '',
        });
      })
    );

    // Province/site filter values are ids; rows carry labels, so compare via the option labels
    const norm = (v: any) => String(v ?? '').trim().toLowerCase();
    const labelOf = (filter: any, value: any) =>
      value && !String(value).startsWith('all-')
        ? norm(filter?.data?.find((o: any) => o.value === value)?.label)
        : '';
    const provinceLabel = labelOf(provinceSiteFilters[0], filterByProvince);
    const siteLabel = labelOf(provinceSiteFilters[1], site);
    const q = norm(search);

    const rows = all.filter(
      (p) =>
        (!provinceLabel || norm(p.province || p.lcProvince) === provinceLabel) &&
        (!siteLabel || norm(p.site || p.lcSite) === siteLabel) &&
        (!q || norm(p.name).includes(q) || norm(p.email).includes(q) || norm(p.id).includes(q))
    );
    setTotal(rows.length);
    setParticipants(rows);
  }, [lcsLoaded, scopeData, filterByProvince, site, search, provinceSiteFilters, rejectedIds]);

  // Selection only keeps participants that are still in the filtered list, so the count shown in Step 2 always
  // equals what the bulk confirmation sends
  useEffect(() => {
    setSelected((prev) => {
      if (!prev.size) return prev;
      const visible = new Set(participants.map((p) => p.value));
      const next = new Set([...prev].filter((id) => visible.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [participants]);

  // Back to page 1 whenever the filtered result set changes
  useEffect(() => {
    setPage(1);
  }, [selectedLcId, filterByProvince, site, search]);

  // Keep the page valid when the total shrinks (e.g. after a reassignment) instead of showing an empty page
  useEffect(() => {
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    setPage((p) => (p > totalPages ? totalPages : p));
  }, [total, pageSize]);

  const showToast = (title: string, action: 'success' | 'error' | 'warning') =>
    toast.show({
      placement: 'top right',
      render: ({ id }) => (
        <Toast nativeID={`toast-${id}`} action={action} variant="outline" bg="$white" hardShadow="5" borderColor="$gray300">
          <ToastTitle color="$textPrimary" fontSize="$sm" fontWeight="$bold">
            {title}
          </ToastTitle>
        </Toast>
      ),
    });

  // Moves the participants (grouped by their current LC, the API takes one source LC per call), then refreshes
  const handleReassign = async ({
    participants: toMove,
    targetLcId,
    reason,
  }: {
    participants: ReassignParticipant[];
    targetLcId: string;
    reason: string;
  }): Promise<boolean> => {
    // Participants already with the target LC are not sent; everyone else goes in ONE request (one batch)
    const movable = toMove.filter((p) => p.currentLcId && p.currentLcId !== targetLcId);
    let succeeded = 0;
    // "Already assigned" is not an error: those participants are skipped, not counted as failed
    let alreadyAssigned = toMove.length - movable.length;
    let failed = 0;
    // Still queued on the server (HTTP 202): not failed, they may still be moved
    let pending = 0;
    const reasons = new Set<string>();
    const movedIds = new Set<string>();
    const isAlreadyAssigned = (msg?: string | null) => /already assigned/i.test(msg || '');
    const isNotEligible = (msg?: string | null) => /not eligible for reassignment/i.test(msg || '');
    const ineligibleIds = new Set<string>();
    if (movable.length) {
      try {
        const res = await reassignParticipants({
          targetId: targetLcId,
          entityType: ENTITY_TYPE.PARTICIPANT,
          reason,
          participants: movable.map((p) => ({ userId: p.id, sourceId: p.currentLcId as string })),
        });
        succeeded += res.succeeded;
        pending += res.pending ?? 0;
        let skippedByServer = 0;
        res.participants.forEach((p: { userId: string; status: string; error?: string | null }) => {
          if (p.status === 'SUCCESS') movedIds.add(String(p.userId));
          else if (isAlreadyAssigned(p.error)) skippedByServer += 1;
          else if (p.error) {
            reasons.add(p.error);
            if (isNotEligible(p.error)) ineligibleIds.add(String(p.userId));
          }
        });
        alreadyAssigned += skippedByServer;
        failed += Math.max(0, res.failed - skippedByServer);
      } catch (error: any) {
        const res = error?.data?.result ?? error?.data;
        const list: Array<{ userId?: string; error?: string }> = res?.participants || [];
        const skippedByServer = list.filter((p) => isAlreadyAssigned(p.error)).length;
        alreadyAssigned += skippedByServer;
        failed += Math.max(0, (typeof res?.failed === 'number' ? res.failed : movable.length) - skippedByServer);
        succeeded += typeof res?.succeeded === 'number' ? res.succeeded : 0;
        list.forEach((p) => {
          if (p.error && !isAlreadyAssigned(p.error)) reasons.add(p.error);
          if (isNotEligible(p.error) && p.userId) ineligibleIds.add(String(p.userId));
        });
        const msg = error?.data?.message || error?.message;
        if (!list.length && msg) {
          if (isAlreadyAssigned(msg)) {
            // Whole request rejected only because everyone is already with the target LC
            alreadyAssigned += failed;
            failed = 0;
          } else reasons.add(msg);
        }
        if (failed > 0) console.error('Participant reassignment failed:', error?.message || error);
      }
    }

    if (ineligibleIds.size) setRejectedIds((prev) => new Set([...prev, ...ineligibleIds]));
    const base = 'admin.assignUsers.participantReassign.reassignResult';
    if (succeeded > 0 || pending > 0) {
      // Re-read the LCs (counts + who is mapped to whom) with the same bulk call used on open; the table derives from it
      try {
        // @ts-ignore - injected by webpack DefinePlugin / available in React Native
        const programId = process.env.GLOBAL_LC_PROGRAM_ID as string;
        setLcs(await refreshLinkageChampions(programId, supervisorId));
        setReloadKey((k) => k + 1); // Step 2 re-reads the (now fresh) shared LC list
      } catch (error) {
        console.error('Could not refresh linkage champions after reassignment:', error);
      }
      pageDetailsFetchedRef.current.clear();
      // Fresh start: no filters, dropdown values or selection carried over
      setSelected(new Set());
      setFilterValues({});
      setResetKey((k) => k + 1);
    }
    const skippedNote = alreadyAssigned > 0 ? t(`${base}.skippedNote`).replace('{{skipped}}', String(alreadyAssigned)) : '';
    if (pending > 0) {
      // The consumer has not finished: say so instead of reporting a failure; the lists were refreshed above
      showToast(
        t(`${base}.processing`)
          .replace('{{pending}}', String(pending))
          .replace('{{succeeded}}', String(succeeded))
          .replace('{{failed}}', String(failed)),
        'warning'
      );
    } else if (failed === 0 && succeeded === 0 && alreadyAssigned > 0) {
      // Nothing to do: everyone is already with the selected Linkage Champion (not an error)
      showToast(t(`${base}.allAlreadyAssigned`), 'warning');
    } else if (failed === 0) {
      showToast(t(`${base}.success`).replace('{{count}}', String(succeeded)) + skippedNote, 'success');
    } else if (succeeded > 0) {
      showToast(
        t(`${base}.partial`).replace('{{succeeded}}', String(succeeded)).replace('{{failed}}', String(failed)) + skippedNote,
        'warning'
      );
    } else {
      // Say why nothing moved instead of a generic error
      const reason = [...reasons].join('; ');
      showToast(reason ? t(`${base}.failedReason`).replace('{{reason}}', reason) : t(`${base}.failed`), 'error');
    }
    return failed === 0;
  };

  const pageRows = useMemo(
    () => participants.slice((page - 1) * pageSize, page * pageSize),
    [participants, page, pageSize]
  );
  // Province / site / pathway / account status of the participants on the visible page: one entities request per LC
  // that has a visible participant without details (not per participant, not for rows on other pages)
  const pageDetailsFetchedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!lcsLoaded) return;
    // @ts-ignore - injected by webpack DefinePlugin / available in React Native
    const programId = process.env.GLOBAL_LC_PROGRAM_ID as string;
    const lcIds = new Set<string>(
      pageRows.filter((p) => !detailsRef.current[p.id] && p.currentLcId).map((p) => String(p.currentLcId))
    );
    lcIds.forEach((lcId) => {
      // The selected LC is read by the effect above
      if (lcId === selectedLcRef.current || pageDetailsFetchedRef.current.has(lcId)) return;
      pageDetailsFetchedRef.current.add(lcId);
      fetchLcParticipants(programId, lcId, true)
        .then((rows) => {
          rows.forEach((r: any) => {
            const id = String(r.userId || r.userDetails?.id || '');
            if (id) detailsRef.current[id] = r.userDetails || {};
          });
          hideIneligible(rows);
          setDetailsVersion((v) => v + 1);
        })
        .catch(() => pageDetailsFetchedRef.current.delete(lcId));
    });
  }, [lcsLoaded, pageRows]);

  const allOnPageSelected = pageRows.length > 0 && pageRows.every((p) => selected.has(p.value));

  const toggle = (ids: string[], checked: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (checked ? next.add(id) : next.delete(id)));
      return next;
    });

  // Row click toggles the participant; the checkbox and the Reassign button flag their own press so the same click
  // never also reaches the row handler (the flag is cleared right after the click has finished bubbling)
  const innerPressRef = useRef(false);
  const markInnerPress = () => {
    innerPressRef.current = true;
    setTimeout(() => {
      innerPressRef.current = false;
    }, 0);
  };
  const handleRowClick = (item: any) => {
    if (innerPressRef.current) return;
    toggle([item.value], !selected.has(item.value));
  };

  // The Pressable owns the click and the Checkbox only draws the state from `checked`, so a click on the checkbox
  // changes the selection exactly once (the Checkbox's own change event used to fire after the row handler and
  // flip the state back, leaving the box unchecked)
  const renderCheckbox = (value: string, checked: boolean, onChange: (c: boolean) => void) => (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      onPress={() => {
        markInnerPress();
        onChange(!checked);
      }}
    >
      <Checkbox value={value} isChecked={checked} pointerEvents="none">
        <CheckboxIndicator borderWidth={1} borderColor="$textForeground">
          <CheckboxIcon as={CheckIcon} color="$modalBackground" />
        </CheckboxIndicator>
      </Checkbox>
    </Pressable>
  );

  // Shared column layout so the custom header row lines up with the table rows
  const columnLayout = {
    select: { width: 32 },
    participant: { flex: 2 },
    currentLc: { flex: 2 },
    siteProvince: { flex: 2 },
    pathway: { flex: 1.5 },
    action: { width: 120 },
  } as const;

  const columns: ColumnDef<any>[] = useMemo(
    () => [
      {
        key: 'select',
        label: '',
        ...columnLayout.select,
        render: (item: any) =>
          renderCheckbox(item.value, selected.has(item.value), (c) => toggle([item.value], c)),
      },
      {
        key: 'participant',
        label: 'admin.assignUsers.participantReassign.participant',
        align: 'left',
        ...columnLayout.participant,
        render: (item: any) => (
          <HStack {...(styles.avatarHStack as ViewProps)}>
            <Box {...(styles.avatarBgStyles as ViewProps)}>
              <Text {...(styles.avatarFallbackTextStyles as TextProps)}>{getInitials(item.name)}</Text>
            </Box>
            <VStack space="xs">
              <Text {...(styles.tableRowNameText as TextProps)}>{item.name}</Text>
              <Text {...(styles.tableRowIdText as TextProps)}>
                PAR-{String(item.id).padStart(3, '0')}
              </Text>
            </VStack>
          </HStack>
        ),
      },
      {
        key: 'currentLc',
        label: 'admin.assignUsers.participantReassign.currentLC',
        align: 'left',
        ...columnLayout.currentLc,
        render: (item: any) => (
          <HStack {...(styles.locationHStack as ViewProps)}>
            <LucideIcon name="UserCheck" size={14} color={theme.tokens.colors.primary500} />
            <Text {...(styles.tableRowNameText as TextProps)}>{item.currentLc || '-'}</Text>
          </HStack>
        ),
      },
      {
        key: 'siteProvince',
        label: 'admin.assignUsers.participantReassign.siteAndProvince',
        align: 'left',
        ...columnLayout.siteProvince,
        render: (item: any) => (
          <Text {...(styles.tableRowDataText as TextProps)}>
            {[item.site, item.province].filter(Boolean).join(' • ') || '-'}
          </Text>
        ),
      },
      {
        key: 'pathway',
        label: 'admin.assignUsers.participantReassign.pathway',
        align: 'left',
        ...columnLayout.pathway,
        render: (item: any) =>
          item.pathway ? (
            <Badge variant="outline" bg="$backgroundLight100" borderColor="$backgroundLight100" borderRadius="$md">
              <BadgeText color="$textForeground" fontSize="$xs" textTransform="none">
                {item.pathway}
              </BadgeText>
            </Badge>
          ) : (
            <Text {...(styles.tableRowDataText as TextProps)}>-</Text>
          ),
      },
      {
        key: 'action',
        label: 'admin.assignUsers.participantReassign.quickAction',
        align: 'right',
        ...columnLayout.action,
        render: (item: any) => (
          <Button
            size="xs"
            variant="outline"
            action="secondary"
            h={32}
            px="$3"
            borderRadius="$md"
            borderWidth={1}
            borderColor="$borderLight200"
            bg="$white"
            $hover-bg="$backgroundLight50"
            $hover-borderColor={theme.tokens.colors.primary500}
            onPress={() => {
              markInnerPress();
              setReassignTarget(item);
            }}
          >
            <LucideIcon name="ArrowLeftRight" size={14} color={theme.tokens.colors.primary500} />
            <ButtonText ml="$1.5" size="sm" fontWeight="$normal" color="$textForeground" $hover-color={theme.tokens.colors.primary500}>{t('admin.assignUsers.participantReassign.reassign')}</ButtonText>
          </Button>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selected, t]
  );

  const headerCells: Array<{ key: string; label?: string; align?: 'right'; checkbox?: boolean }> = [
    { key: 'select', checkbox: true },
    { key: 'participant', label: 'admin.assignUsers.participantReassign.participant' },
    { key: 'currentLc', label: 'admin.assignUsers.participantReassign.currentLC' },
    { key: 'siteProvince', label: 'admin.assignUsers.participantReassign.siteAndProvince' },
    { key: 'pathway', label: 'admin.assignUsers.participantReassign.pathway' },
    { key: 'action', label: 'admin.assignUsers.participantReassign.quickAction', align: 'right' },
  ];

  return (
    <>
    <Card {...(CardStyles.coverCardStyles as ViewProps)} borderWidth={1} borderColor="$borderLight200">
      <Heading {...(CardStyles.headingStyles as any)}>{t('admin.assignUsers.participantReassign.step1Title')}</Heading>
      <Text {...(CardStyles.descriptionTextStyles as TextProps)}>
        {t('admin.assignUsers.participantReassign.step1Description')}
      </Text>

      <FilterButton
        key={`filters-${resetKey}`}
        data={filterOptions}
        showLabels
        searchAtEnd
        _container={{ bg: '$backgroundLight50', borderRadius: '$xl', p: '$4' }}
        _input={{ bg: '$white' }}
        onFilterChange={setFilterValues}
      />

      <HStack justifyContent="space-between" alignItems="center" mt="$5" mb="$3">
        <Text {...(styles.tableSubtitleText as TextProps)} fontSize="$sm">
          {t('admin.assignUsers.participantReassign.showingAssigned').replace('{{count}}', String(pageRows.length))}
        </Text>
        {selected.size > 0 && (
          <Pressable onPress={() => setSelected(new Set())}>
            <Text fontSize="$sm" color="$textLight500" $hover-color="$textForeground">
              {t('admin.assignUsers.participantReassign.clearSelection').replace('{{count}}', String(selected.size))}
            </Text>
          </Pressable>
        )}
      </HStack>

      <Box borderWidth={1} borderColor="$borderLight300" borderRadius="$2xl" overflow="hidden">
        <HStack {...tableStyles.tableHeader} minWidth={800}>
          {headerCells.map((cell) => (
            <Box
              key={cell.key}
              {...(columnLayout as any)[cell.key]}
              alignItems={cell.align === 'right' ? 'flex-end' : 'flex-start'}
            >
              {cell.checkbox ? (
                renderCheckbox('all', allOnPageSelected, (c) =>
                  toggle(pageRows.map((p) => p.value), c)
                )
              ) : (
                <Text {...TYPOGRAPHY.label} color="$textForeground">
                  {t(cell.label as string)}
                </Text>
              )}
            </Box>
          ))}
        </HStack>
        <DataTable
          data={pageRows}
          columns={columns}
          showHeader={false}
          _css={{ _table: { borderWidth: 0, borderRadius: 0 } }}
          getRowKey={(item: any) => item.value}
          onRowClick={handleRowClick}
          isLoading={!lcsLoaded}
          emptyMessage="common.noDataFound"
          responsive={false}
          minWidth={800}
        />
        {/* Same shared pagination controls, rendered here so only this screen gets 10px side padding */}
        <Box px={10}>
          <PaginationControls
            currentPage={page}
            totalPages={Math.max(1, Math.ceil(total / pageSize))}
            pageSize={pageSize}
            totalItems={total}
            startIndex={(page - 1) * pageSize}
            endIndex={Math.min(page * pageSize, total)}
            onPageChange={setPage}
            onPageSizeChange={(size: number) => {
              setPageSize(size);
              setPage(1);
            }}
            config={{
              enabled: true,
              pageSize,
              maxPageNumbers: 5,
              showPageSizeSelector: true,
              pageSizeOptions: [5, 10, 25, 50],
            }}
          />
        </Box>
      </Box>
    </Card>
    <DestinationPolicy
      key={`policy-${resetKey}`}
      selectedCount={selected.size}
      initialProvince={filterByProvince}
      initialSite={site}
      refreshKey={reloadKey}
      onProceed={({ targetLcId, targetLcName, reason }) =>
        setBulkTarget({
          id: targetLcId,
          name: targetLcName,
          reason,
          participants: participants.filter((p) => selected.has(p.value)),
        })
      }
    />
    <ReassignParticipantModal
      participant={reassignTarget}
      bulk={bulkTarget}
      fetchLCs={fetchLCs}
      onConfirm={handleReassign}
      onClose={() => {
        setReassignTarget(null);
        setBulkTarget(null);
      }}
    />
    </>
  );
};

export default ParticipantReassign;
