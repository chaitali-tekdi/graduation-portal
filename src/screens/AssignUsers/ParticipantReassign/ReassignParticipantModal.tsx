import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { VStack, HStack, Text, Box, Button, ButtonText, Heading, Badge, BadgeText, LucideIcon, Pressable, Input, InputField } from '@ui';
import Modal from '@components/ui/Modal';
import PaginationControls from '@components/DataTable/PaginationControls';
import Select from '@components/ui/Inputs/Select';
import PaginatedSelect from '@components/PaginatedSelect';
import { useLanguage } from '@contexts/LanguageContext';
import { useParticipantFilterOptions } from '@constants/ASSIGN_USERS_FILTERS';
import { theme } from '@config/theme';
import { filterStyles } from '@components/Filter/Styles';
import { REASSIGNMENT_REASONS } from './DestinationPolicy/constants';
import { DestinationPolicyStyles } from './DestinationPolicy/Styles';

export type ReassignParticipant = {
  id: string;
  name: string;
  currentLc: string;
  currentLcId?: string;
  province: string;
  site: string;
};

type Props = {
  participant: ReassignParticipant | null;
  /** Bulk confirmation (Step 2 Proceed): participants selected in Step 1 and the target LC */
  bulk?: { id: string; name: string; reason?: string; participants: ReassignParticipant[] } | null;
  onClose: () => void;
  /** The same paged Linkage Champion fetch the "From Current Linkage Champion" filter uses */
  fetchLCs: (params: { page: number; limit: number; search?: string }, province?: any, site?: any) => Promise<{ data: any[]; total: number }>;
  /** Called with the participants, destination LC id and reason once the user confirms. Resolve `false` to keep the modal open. */
  onConfirm?: (data: { participants: ReassignParticipant[]; targetLcId: string; reason: string }) => boolean | void | Promise<boolean | void>;
};

// White fields with the same border as the Step 2 filters (defined once, in the Step 2 styles)
const whiteInput = DestinationPolicyStyles.input;

const K = 'admin.assignUsers.participantReassign.reassignModal';

const ReassignParticipantModal = ({ participant, bulk, onClose, fetchLCs, onConfirm }: Props) => {
  const { t } = useLanguage();
  const [targetLc, setTargetLc] = useState('');
  const [targetLcName, setTargetLcName] = useState('');
  const [province, setProvince] = useState('all-provinces');
  const [site, setSite] = useState('all-sites');
  const [reason, setReason] = useState<string>('');
  const [customReason, setCustomReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showList, setShowList] = useState(false);
  const [listPage, setListPage] = useState(1);

  const isOpen = !!participant || !!bulk;

  // Reset the form every time a different participant is opened
  useEffect(() => {
    setTargetLc('');
    setTargetLcName('');
    setProvince('all-provinces');
    setSite('all-sites');
    setReason('');
    setCustomReason('');
  }, [participant?.id]);

  // Keep the selected list collapsed (and on page 1) each time the modal opens
  useEffect(() => {
    setShowList(false);
    setListPage(1);
  }, [bulk]);

  // Same Province/Site options as the other Reassign steps
  const { filters: [provinceFilter, siteFilter] } = useParticipantFilterOptions(province, !!participant);
  const toOptions = (filter: any) =>
    (filter?.data || []).map((o: any) => ({ value: o.value, label: o.label ?? t(o.labelKey) }));
  const provinceOptions = useMemo(() => toOptions(provinceFilter), [provinceFilter, t]);
  const siteOptions = useMemo(() => toOptions(siteFilter), [siteFilter, t]);

  // Same LC modal as the "From Current Linkage Champion" filter; the current LC can't be the destination
  // A chosen LC may no longer match the Province/Site scope: clear it, as the filters change
  useEffect(() => {
    setTargetLc('');
    setTargetLcName('');
  }, [province, site]);

  const fetchTargetLCs = useCallback(
    async (params: { page: number; limit: number; search?: string }) => {
      const res = await fetchLCs(params, province, site);
      // Each row carries the name and the assigned participant count (secondary line)
      return {
        ...res,
        data: res.data.filter((lc: any) => lc.value !== participant?.currentLcId),
      };
    },
    [fetchLCs, province, site, participant?.currentLcId]
  );

  const reasonOptions = useMemo(
    () => REASSIGNMENT_REASONS.map((r) => ({ value: r.value, label: t(r.labelKey) })),
    [t]
  );

  const hasFilters = province !== 'all-provinces' || site !== 'all-sites' || !!targetLc || !!reason;
  const clearAll = () => {
    setProvince('all-provinces');
    setSite('all-sites');
    setTargetLc('');
    setTargetLcName('');
    setReason('');
    setCustomReason('');
  };

  const finalReason = reason === 'other' ? customReason.trim() : reason;
  const canConfirm = bulk ? !submitting : !!participant && !!targetLc && !!finalReason && !submitting;

  const handleConfirm = async () => {
    if (!bulk && (!participant || !targetLc)) return;
    try {
      setSubmitting(true);
      const ok = await onConfirm?.({
        participants: bulk ? bulk.participants : [participant!],
        targetLcId: bulk ? bulk.id : targetLc,
        reason: bulk?.reason || finalReason,
      });
      if (ok !== false) onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const LIST_PAGE_SIZE = 5;
  const bulkTotal = bulk?.participants.length ?? 0;
  const listRows = (bulk?.participants ?? []).slice((listPage - 1) * LIST_PAGE_SIZE, listPage * LIST_PAGE_SIZE);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="md"
      maxWidth={500}
      headerProps={{ padding: '$5', paddingBottom: '$3' }}
      bodyProps={{ padding: '$5', paddingTop: '$1', paddingBottom: '$0' }}
      contentProps={{ borderRadius: '$xl', borderWidth: 1, borderColor: '$borderLight200' }}
      headerAlignment="flex-start"
      headerContent={
        <VStack flex={1} space="xs">
          <HStack space="sm" alignItems="center">
            <LucideIcon name="ArrowLeftRight" size={20} color={theme.tokens.colors.primary500} />
            <Heading size="lg" color="$textForeground">
              {bulk ? t(`${K}.bulkTitle`) : `${t(`${K}.title`)}: ${participant?.name || ''}`}
            </Heading>
          </HStack>
          <Text size="sm" color="$textLight500" mt="$2">
            {bulk ? t(`${K}.bulkDescription`) : t(`${K}.description`)}
          </Text>
          {!bulk && (participant?.province || participant?.site) && (
            <HStack space="xs" flexWrap="wrap">
              {!!participant?.province && <Text size="sm" color="$textLight500">{participant.province}</Text>}
              {!!participant?.site && (
                <Text size="sm" color="$textLight500">
                  {participant?.province ? '• ' : ''}
                  {participant.site}
                </Text>
              )}
            </HStack>
          )}
        </VStack>
      }
      footerContent={
        <HStack space="sm" width="$full" justifyContent="flex-end" pt="$4">
          <Button
            variant="outline"
            action="secondary"
            size="sm"
            h={40}
            px="$4"
            borderRadius="$lg"
            borderWidth={1}
            borderColor="$borderLight200"
            bg="$white"
            $hover-bg="$backgroundLight100"
            $active-bg="$backgroundLight200"
            onPress={onClose}
            isDisabled={submitting}
          >
            <ButtonText color="$textForeground" fontWeight="$medium">{t(`${K}.cancel`)}</ButtonText>
          </Button>
          <Button
            size="sm"
            h={40}
            px="$4"
            borderRadius="$lg"
            borderWidth={0}
            bg={theme.tokens.colors.primary500}
            $hover-bg={theme.tokens.colors.primary500}
            isDisabled={!canConfirm}
            opacity={canConfirm ? 1 : 0.5}
            onPress={handleConfirm}
          >
            <ButtonText color="$white">{bulk ? t(`${K}.execute`) : t(`${K}.confirm`)}</ButtonText>
          </Button>
        </HStack>
      }
    >
      {bulk ? (
        <VStack space="md">
          <HStack
            borderWidth={1}
            borderColor="$borderLight200"
            backgroundColor="$backgroundLight50"
            borderRadius="$lg"
            px="$4"
            py="$3"
            justifyContent="space-between"
            alignItems="center"
          >
            <VStack space="xs">
              <Text size="xs" fontWeight="$medium" color="$textLight500" textTransform="uppercase">
                {t(`${K}.participants`)}
              </Text>
              <Text fontWeight="$bold" color={theme.tokens.colors.primary500}>
                {t(`${K}.selectedCount`).replace('{{count}}', String(bulk.participants.length))}
              </Text>
              <Button
                variant="link"
                size="xs"
                h="$5"
                px="$0"
                mt="$1"
                alignSelf="flex-start"
                onPress={() => setShowList((v) => !v)}
              >
                <ButtonText size="xs" fontWeight="$normal" color="$textLight500" textDecorationLine="underline">
                  {t(`${K}.${showList ? 'hideSelected' : 'viewSelected'}`)}
                </ButtonText>
              </Button>
            </VStack>
            <LucideIcon name="ArrowRight" size={18} color={theme.tokens.colors.textMutedForeground} />
            <VStack space="xs" alignItems="flex-end">
              <Text size="xs" fontWeight="$medium" color="$textLight500" textTransform="uppercase">
                {t(`${K}.targetLC`)}
              </Text>
              <Text fontWeight="$bold" color="$textForeground">{bulk.name || '-'}</Text>
            </VStack>
          </HStack>

          {showList && (
          <VStack space="xs">
            <Text size="sm" fontWeight="$medium" color="$textForeground">{t(`${K}.selectedList`)}</Text>
            <VStack borderWidth={1} borderColor="$borderLight200" borderRadius="$lg" px="$3">
              {listRows.map((p, i) => (
                <HStack
                  key={p.id}
                  justifyContent="space-between"
                  py="$2"
                  borderTopWidth={i ? 1 : 0}
                  borderColor="$borderLight100"
                >
                  <Text size="sm" fontWeight="$medium" color="$textForeground">
                    {p.name}{' '}
                    <Text size="xs" color="$textLight500">({`PAR-${String(p.id).padStart(3, '0')}`})</Text>
                  </Text>
                  <Text size="xs" color="$textLight500">
                    {t(`${K}.from`)} <Text size="xs" fontWeight="$medium" color="$textForeground">{p.currentLc || '-'}</Text>
                  </Text>
                </HStack>
              ))}
            </VStack>
            {bulkTotal > LIST_PAGE_SIZE && (
              <PaginationControls
                currentPage={listPage}
                totalPages={Math.ceil(bulkTotal / LIST_PAGE_SIZE)}
                pageSize={LIST_PAGE_SIZE}
                totalItems={bulkTotal}
                startIndex={(listPage - 1) * LIST_PAGE_SIZE}
                endIndex={Math.min(listPage * LIST_PAGE_SIZE, bulkTotal)}
                onPageChange={setListPage}
                config={{ enabled: true, maxPageNumbers: 3 }}
              />
            )}
          </VStack>
          )}
        </VStack>
      ) : (
      <VStack space="md">
        <Box
          borderWidth={1}
          borderColor="$borderLight200"
          backgroundColor="$backgroundLight50"
          borderRadius="$lg"
          px="$3"
          py="$3"
        >
          <HStack justifyContent="space-between" alignItems="flex-start">
            <VStack space="xs" flex={1}>
              <Text size="xs" fontWeight="$medium" color="$textLight500" textTransform="uppercase">
                {t(`${K}.currentLC`)}
              </Text>
              <Text fontWeight="$bold" color="$textForeground">
                {participant?.currentLc || '-'}
              </Text>
            </VStack>
            <Badge variant="outline" action="warning" borderRadius="$md">
              <BadgeText textTransform="none">{t(`${K}.transferring`)}</BadgeText>
            </Badge>
          </HStack>
        </Box>

        {hasFilters && (
          <HStack justifyContent="flex-end">
            <Pressable onPress={clearAll}>
              <Text size="sm" color="$textLight500" $hover-color="$textForeground">{t('common.clear', 'Clear')}</Text>
            </Pressable>
          </HStack>
        )}

        <HStack space="md">
          <VStack space="xs" flex={1}>
            <Text size="sm" fontWeight="$medium" color="$textForeground">
              {t('admin.assignUsers.participantReassign.province')}
            </Text>
            <Select
              value={province}
              onChange={(v: string) => {
                setProvince(v);
                setSite('all-sites');
              }}
              options={provinceOptions}
              {...whiteInput}
            />
          </VStack>

          <VStack space="xs" flex={1}>
            <Text size="sm" fontWeight="$medium" color="$textForeground">
              {t('admin.assignUsers.participantReassign.site')}
            </Text>
            <Select value={site} onChange={(v: string) => setSite(v)} options={siteOptions} {...whiteInput} />
          </VStack>
        </HStack>

        <VStack space="xs">
          <Text size="sm" fontWeight="$medium" color="$textForeground">
            {t(`${K}.newLC`)} <Text color="$error500">*</Text>
          </Text>
          <PaginatedSelect
            fetchFn={fetchTargetLCs}
            value={targetLc}
            displayValue={targetLcName}
            onChange={(v: string, label: string) => {
              setTargetLc(v);
              setTargetLcName(label);
            }}
            placeholder={t(`${K}.newLCPlaceholder`)}
            modalTitle={t('admin.assignUsers.participantReassign.allLCs')}
            size="sm"
            bg={whiteInput.bg}
            borderColor={whiteInput.borderColor}
            borderRadius={filterStyles.input.borderRadius}
            pageSize={20}
            showSearch
            dependencyKey={`${province}|${site}`}
          />
        </VStack>

        <VStack space="xs">
          <Text size="sm" fontWeight="$medium" color="$textForeground">
            {t(`${K}.reason`)} <Text color="$error500">*</Text>
          </Text>
          <Select
            value={reason}
            onChange={(v: string) => {
              setReason(v);
              if (v !== 'other') setCustomReason('');
            }}
            options={reasonOptions}
            placeholder={t('admin.assignUsers.participantReassign.step2.reasonPlaceholder')}
            {...whiteInput}
          />
          {reason === 'other' && (
            <Input {...(whiteInput as any)} size="sm" borderWidth={1} mt="$2" mb="5px">
              <InputField
                value={customReason}
                onChangeText={setCustomReason}
                fontSize="$sm"
                fontFamily="Inter"
                color="$textForeground"
                placeholderTextColor="$text500"
                placeholder={t('admin.assignUsers.participantReassign.step2.customReasonPlaceholder')}
                maxLength={100}
              />
            </Input>
          )}
        </VStack>
      </VStack>
      )}
    </Modal>
  );
};

export default ReassignParticipantModal;
