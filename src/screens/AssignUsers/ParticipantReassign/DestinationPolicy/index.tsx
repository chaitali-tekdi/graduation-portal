import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ViewProps, TextProps } from 'react-native';
import { VStack, HStack, Text, Card, Heading, Button, ButtonText, LucideIcon, Pressable, Input, InputField } from '@ui';
import { filterStyles } from '@components/Filter/Styles';
import Select from '@components/ui/Inputs/Select';
import PaginatedSelect from '@components/PaginatedSelect';
import { useLanguage } from '@contexts/LanguageContext';
import { useAuth, useIsSupervisor } from '@contexts/AuthContext';
import { useParticipantFilterOptions } from '@constants/ASSIGN_USERS_FILTERS';
import { loadLinkageChampions, formatLcCount } from '../lcData';
import { getSupervisorsByProvince, getMappedLCsForSupervisor, getParticipants } from '../../../../services/assignUsersService';
import { REASSIGNMENT_REASONS } from './constants';
import { DestinationPolicyStyles as styles } from './Styles';

declare const process: { env: { [key: string]: string | undefined } } | undefined;

type Props = {
  /** Number of participants selected in Step 1 */
  selectedCount: number;
  /** Called when Proceed is pressed, with the chosen destination LC and reason */
  /** Province/Site chosen in Step 1 (ids); pre-populate Step 2, which can then change them independently */
  initialProvince?: string;
  initialSite?: string;
  /** Bump to re-read the (already refreshed) LC data after a reassignment. */
  refreshKey?: number;
  onProceed?: (data: { targetLcId: string; targetLcName: string; reason: string }) => void;
};

const DestinationPolicy = ({ selectedCount, initialProvince, initialSite, refreshKey, onProceed }: Props) => {
  const { t } = useLanguage();
  const { user } = useAuth();
  const isSupervisor = useIsSupervisor();
  const supervisorId = isSupervisor ? String((user as any)?.id || (user as any)?._id || '') : undefined;
  const [targetLc, setTargetLc] = useState('');
  const [reason, setReason] = useState<string>('');
  const [customReason, setCustomReason] = useState('');
  const [province, setProvince] = useState('all-provinces');
  const [site, setSite] = useState('all-sites');
  // Follow Step 1's Province/Site whenever they change there (Step 2 edits never flow back)
  useEffect(() => {
    setProvince(initialProvince || 'all-provinces');
    setSite(initialSite || 'all-sites');
  }, [initialProvince, initialSite]);
  const [supervisor, setSupervisor] = useState<{ id: string; label: string } | null>(null);
  // LC ids mapped to the chosen supervisor (null = no supervisor filter)
  const [supervisorLcIds, setSupervisorLcIds] = useState<Set<string> | null>(null);
  // supervisorId -> mapped LC ids (same API Assign Users uses); each supervisor is fetched at most once
  const supLcCache = useRef(new Map<string, Promise<{ ids: Set<string>; activeCoaches: number }>>());
  const [lcs, setLcs] = useState<Array<{ id: string; name: string; site: string; province: string; count: number }>>([]);

  // All eligible Linkage Champions (not limited to the LC chosen in Step 1)
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      // @ts-ignore - injected by webpack DefinePlugin / available in React Native
      const programId = process.env.GLOBAL_LC_PROGRAM_ID;
      if (!programId) return;
      try {
        const list = await loadLinkageChampions(programId, supervisorId);
        if (!cancelled) setLcs(list);
      } catch (error) {
        console.error('Error fetching destination linkage champions:', error);
        if (!cancelled) setLcs([]);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [supervisorId, refreshKey]);

  type SupCoaches = { ids: Set<string>; activeCoaches: number };
  const toSupCoaches = (rows: any[]): SupCoaches => ({
    // Only real coach entries count as assigned (an entry without a userId is not a coach)
    ids: new Set<string>(rows.map((lc: any) => String(lc.userId || '')).filter(Boolean)),
    // Coaches (LCs) mapped to the supervisor that are not inactive
    activeCoaches: rows.filter((lc: any) => String(lc.status || 'ACTIVE') !== 'INACTIVE').length,
  });

  // Single-supervisor lookup (fallback only): one programUsers/entities request
  const fetchOneSupervisor = (supId: string): Promise<SupCoaches> => {
    // @ts-ignore - injected by webpack DefinePlugin / available in React Native
    const programId = process.env.GLOBAL_LC_PROGRAM_ID as string;
    return getMappedLCsForSupervisor({ userId: supId, programId, type: 'org_admin', page: 1, limit: 500 }).then((res) =>
      toSupCoaches(res.result?.data || [])
    );
  };

  const getSupervisorLcIds = useCallback((supId: string) => {
    let p = supLcCache.current.get(supId);
    if (!p) {
      p = fetchOneSupervisor(supId).catch((e) => {
        supLcCache.current.delete(supId);
        throw e;
      });
      supLcCache.current.set(supId, p);
    }
    return p;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Resolve ALL supervisors of a list with ONE batched program-users request (userIds in the body) instead of one
  // programUsers/entities request per supervisor. The cache entries are registered synchronously, so concurrent
  // fetches share the same request. A supervisor the batch does not return keeps the single-supervisor lookup.
  const prefetchSupervisorCoaches = useCallback((supIds: string[]) => {
    const missing = Array.from(new Set(supIds.filter((id) => id && !supLcCache.current.has(id))));
    if (!missing.length) return;
    // @ts-ignore - injected by webpack DefinePlugin / available in React Native
    const programId = process.env.GLOBAL_LC_PROGRAM_ID as string;
    const batch = getParticipants(programId, {
      excludeMapped: false,
      limit: Math.max(missing.length, 100),
      userIds: missing,
      searchType: 'tenant_admin,org_admin',
    })
      .then((res) => res.result?.data || [])
      .catch(() => null as any[] | null);
    missing.forEach((id) => {
      const p = batch
        .then((rows) => {
          if (!rows) return fetchOneSupervisor(id); // batch request failed
          const row = rows.find((r: any) => String(r.userId ?? r.userDetails?.id ?? r.id ?? '') === id);
          // No program user for this supervisor (the entities API answers 404 for it) = no mapped coaches
          if (!row) return toSupCoaches([]);
          return Array.isArray(row.entities) ? toSupCoaches(row.entities) : fetchOneSupervisor(id);
        })
        .catch((e) => {
          supLcCache.current.delete(id);
          throw e;
        });
      supLcCache.current.set(id, p);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Province/Site changed -> the chosen supervisor may no longer be eligible
  useEffect(() => {
    setSupervisor(null);
  }, [province, site]);

  // Supervisor selected -> the LCs mapped to them
  useEffect(() => {
    if (!supervisor) {
      setSupervisorLcIds(null);
      return;
    }
    let cancelled = false;
    getSupervisorLcIds(supervisor.id)
      .then(({ ids }) => !cancelled && setSupervisorLcIds(ids))
      .catch(() => !cancelled && setSupervisorLcIds(new Set()));
    return () => {
      cancelled = true;
    };
  }, [supervisor, getSupervisorLcIds]);

  // Same Province/Site options as Step 1
  const { filters: [provinceFilter, siteFilter] } = useParticipantFilterOptions(province, true);
  const toOptions = (filter: any) =>
    (filter?.data || []).map((o: any) => ({ value: o.value, label: o.label ?? t(o.labelKey) }));
  const provinceOptions = useMemo(() => toOptions(provinceFilter), [provinceFilter, t]);
  const siteOptions = useMemo(() => toOptions(siteFilter), [siteFilter, t]);

  // LC province/site are labels; filter values are ids, so compare via the option labels
  const visibleLcs = useMemo(() => {
    const norm = (v: any) => String(v ?? '').trim().toLowerCase();
    const labelOf = (opts: any[], value: string) =>
      value.startsWith('all-') ? '' : norm(opts.find((o) => o.value === value)?.label);
    const pl = labelOf(provinceOptions, province);
    const sl = labelOf(siteOptions, site);
    return lcs.filter(
      (lc) =>
        (!pl || norm(lc.province) === pl) &&
        (!sl || norm(lc.site) === sl) &&
        (!supervisorLcIds || supervisorLcIds.has(lc.id))
    );
  }, [lcs, province, site, provinceOptions, siteOptions, supervisorLcIds]);

  // Drop a chosen LC that the filters no longer show
  useEffect(() => {
    if (targetLc && !visibleLcs.some((lc) => lc.id === targetLc)) setTargetLc('');
  }, [visibleLcs, targetLc]);

  // Feeds the shared LC modal from the (province/site filtered) LC options; search/paging local
  const fetchLCsForSelect = useCallback(
    async ({ page, limit, search }: { page: number; limit: number; search?: string }) => {
      const q = (search || '').trim().toLowerCase();
      const items = visibleLcs
        .map((lc) => ({ value: lc.id, label: lc.name, name: lc.name, status: formatLcCount(lc.count, t) }))
        .filter((o) => !q || o.name.toLowerCase().includes(q));
      return { data: items.slice((page - 1) * limit, page * limit), total: items.length };
    },
    [visibleLcs, t]
  );

  // Supervisors for the shared modal. Same API as Assign Users -> Participant to Coach.
  // With a destination LC chosen, only supervisors that LC is mapped to are listed.
  const fetchSupervisorsForSelect = useCallback(
    async ({ page, limit, search }: { page: number; limit: number; search?: string }) => {
      const supId = (s: any) => String(s.id || s._id || '');
      const toItem = (s: any, coachCount: number) => {
        const name = s.name || s.full_name || s.email || 'Unknown';
        // Secondary line under the name (the modal shows `status`): number of Coaches mapped to this Supervisor
        return {
          label: name,
          name,
          value: String(s.id || s._id || s.email || ''),
          status: t('admin.assignUsers.participantReassign.step2.assignedCoaches').replace('{{count}}', String(coachCount)),
        };
      };
      // A supervisor whose lookup failed counts as having no coaches
      const coachesOf = (s: any) =>
        getSupervisorLcIds(supId(s)).catch(() => ({ ids: new Set<string>(), activeCoaches: 0 }));
      // Supervisors with no mapped coach are not listed, so every supervisor has to be checked before paging
      const all: any[] = [];
      for (let pg = 1; pg <= 10; pg++) {
        const res = await getSupervisorsByProvince({
          provinceId: province,
          siteId: site,
          page: pg,
          limit: 100,
          search: targetLc ? undefined : search,
        });
        const data = res.result?.data || [];
        all.push(...data);
        if (!data.length || all.length >= (res.result?.total ?? res.result?.count ?? data.length)) break;
      }
      prefetchSupervisorCoaches(all.map(supId));
      const coaches = await Promise.all(all.map(coachesOf));
      const q = targetLc ? (search || '').trim().toLowerCase() : '';
      const items = all
        .map((s, i) => ({ s, c: coaches[i] }))
        .filter(({ c }) => c.ids.size > 0 && (!targetLc || c.ids.has(targetLc)))
        .map(({ s, c }) => toItem(s, c.ids.size))
        .filter((o) => !q || o.name.toLowerCase().includes(q));
      return { data: items.slice((page - 1) * limit, page * limit), total: items.length };
    },
    [targetLc, province, site, getSupervisorLcIds, prefetchSupervisorCoaches, t]
  );

  const reasonOptions = useMemo(
    () => REASSIGNMENT_REASONS.map((r) => ({ value: r.value, label: t(r.labelKey) })),
    [t]
  );

  // One common Clear for every Step 2 filter (Province, Site, Supervisor, Destination LC, Reason)
  const hasFilters =
    province !== 'all-provinces' || site !== 'all-sites' || !!supervisor || !!targetLc || !!reason;
  const clearAll = () => {
    setProvince('all-provinces');
    setSite('all-sites');
    setSupervisor(null);
    setTargetLc('');
    setReason('');
    setCustomReason('');
  };

  const finalReason = reason === 'other' ? customReason.trim() : reason;
  const canProceed = selectedCount > 0 && !!targetLc && !!finalReason;

  return (
    <Card {...(styles.card as ViewProps)}>
      <Heading {...(styles.heading as any)}>{t('admin.assignUsers.participantReassign.step2.title')}</Heading>
      <Text {...(styles.description as TextProps)}>
        {t('admin.assignUsers.participantReassign.step2.description')}
      </Text>

      {hasFilters && (
        <HStack justifyContent="flex-end" mb="$2">
          <Pressable onPress={clearAll}>
            <Text fontSize="$sm" color="$textLight500" $hover-color="$textForeground">{t('common.clear', 'Clear')}</Text>
          </Pressable>
        </HStack>
      )}

      <VStack {...(styles.fieldsRow as any)}>
        <VStack {...(styles.field as ViewProps)}>
          <Text {...(styles.label as TextProps)}>{t('admin.assignUsers.participantReassign.province')}</Text>
          <Select
            value={province}
            onChange={(v: string) => {
              setProvince(v);
              setSite('all-sites');
            }}
            options={provinceOptions}
            {...styles.input}
          />
        </VStack>
        <VStack {...(styles.field as ViewProps)}>
          <Text {...(styles.label as TextProps)}>{t('admin.assignUsers.participantReassign.site')}</Text>
          <Select value={site} onChange={(v: string) => setSite(v)} options={siteOptions} {...styles.input} />
        </VStack>
        {!isSupervisor && (
        <VStack {...(styles.field as ViewProps)}>
          <HStack justifyContent="space-between" alignItems="center">
            <Text {...(styles.label as TextProps)}>{t('admin.filters.selectSupervisor')}</Text>
          </HStack>
          <PaginatedSelect
            value={supervisor?.id || ''}
            displayValue={supervisor?.label || ''}
            onChange={(v: string, label: string) => setSupervisor(v ? { id: v, label } : null)}
            fetchFn={fetchSupervisorsForSelect}
            placeholder={t('admin.filters.chooseSupervisor')}
            modalTitle={t('admin.filters.chooseSupervisor')}
            size="sm"
            bg={styles.input.bg}
            borderColor={styles.input.borderColor}
            borderRadius={styles.input.borderRadius}
            pageSize={20}
            showSearch
          />
        </VStack>
        )}
      </VStack>

      <VStack {...(styles.fieldsRow as any)}>
        <VStack {...(styles.field as ViewProps)}>
          <HStack justifyContent="space-between" alignItems="center">
            <Text {...(styles.label as TextProps)}>
              {t('admin.assignUsers.participantReassign.step2.targetLC')}{' '}
              <Text {...(styles.required as TextProps)}>*</Text>
            </Text>
          </HStack>
          <PaginatedSelect
            value={targetLc}
            displayValue={lcs.find((lc) => lc.id === targetLc)?.name || ''}
            onChange={(v: string) => setTargetLc(v)}
            fetchFn={fetchLCsForSelect}
            placeholder={t('admin.assignUsers.participantReassign.step2.targetLCPlaceholder')}
            modalTitle={t('admin.assignUsers.participantReassign.step2.targetLCPlaceholder')}
            dependencyKey={`${province}|${site}|${lcs.length}|${supervisor?.id || ''}`}
            size="sm"
            bg={styles.input.bg}
            borderColor={styles.input.borderColor}
            borderRadius={styles.input.borderRadius}
            pageSize={20}
            showSearch
          />
        </VStack>
        <VStack {...(styles.field as ViewProps)}>
          <HStack justifyContent="space-between" alignItems="center">
            <Text {...(styles.label as TextProps)}>
              {t('admin.assignUsers.participantReassign.step2.reason')}{' '}
              <Text {...(styles.required as TextProps)}>*</Text>
            </Text>
          </HStack>
          <Select
            value={reason}
            onChange={(v: string) => {
              setReason(v);
              if (v !== 'other') setCustomReason('');
            }}
            options={reasonOptions}
            placeholder={t('admin.assignUsers.participantReassign.step2.reasonPlaceholder')}
            {...styles.input}
          />
          {reason === 'other' && (
            <Input {...(styles.input as any)} size="sm" bg="#FFFFFF" borderWidth={1} borderColor="#D4D4D4" mt="$2">
              <InputField
                value={customReason}
                onChangeText={setCustomReason}
                fontSize="$sm"
                fontFamily="Inter"
                color="$textForeground"
                placeholderTextColor="$text500"
                placeholder={t('admin.assignUsers.participantReassign.step2.customReasonPlaceholder')}
                maxLength={500}
              />
            </Input>
          )}
        </VStack>
      </VStack>

      <Button
        {...(styles.proceedButton as any)}
        onPress={() =>
          onProceed?.({
            targetLcId: targetLc,
            targetLcName: lcs.find((lc) => lc.id === targetLc)?.name || '',
            reason: finalReason,
          })
        }
        isDisabled={!canProceed} opacity={canProceed ? 1 : 0.5}>
        <HStack space="sm" alignItems="center">
          <LucideIcon name="ArrowLeftRight" size={14} color="white" />
          <ButtonText {...(styles.proceedButtonText as TextProps)}>
            {t('admin.assignUsers.participantReassign.step2.proceed').replace('{{count}}', String(selectedCount))}
          </ButtonText>
        </HStack>
      </Button>
    </Card>
  );
};

export default DestinationPolicy;
