import React, { useEffect, useState } from 'react';
import { HStack, LucideIcon, Pressable, Select, Text, VStack } from '@ui';
import DatePicker from '@components/ui/Inputs/DatePicker';
import { getProvincesList, getSitesByProvince } from '../../../services/usersService';
import type { FilterOptions, ReportFilters } from '../types';
import { participantsReportStyles as styles } from '../Styles';

const ALL = 'all';
const SITE_PAGE_SIZE = 100;

type Option = { label: string; value: string };

const toOption = (entity: any): Option => ({
  label: entity.name || entity.metaInformation?.name || entity._id,
  value: entity._id,
});

const loadSites = async (provinceId: string) => {
  const sites: any[] = [];
  for (let page = 1; ; page++) {
    const response = await getSitesByProvince({ provinceId, page, limit: SITE_PAGE_SIZE });
    const batch = response.result?.data || [];
    sites.push(...batch);
    if (batch.length < SITE_PAGE_SIZE) return sites;
  }
};

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <VStack {...styles.filterItem}>
    <Text {...styles.filterLabel}>{label}</Text>
    {children}
  </VStack>
);

const FilterSelect = ({
  label,
  allLabel,
  options,
  value,
  onChange,
  disabled,
}: {
  label: string;
  allLabel: string;
  options: Option[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) => (
  <Field label={label}>
    <Select
      options={[{ label: allLabel, value: ALL }, ...options]}
      value={value || ALL}
      onChange={(next: string) => onChange(next === ALL ? '' : next)}
      placeholder={allLabel}
      disabled={disabled}
    />
  </Field>
);

const FilterBar = ({
  filters,
  options,
  showPathway,
  onChange,
  onClear,
}: {
  filters: ReportFilters;
  options?: FilterOptions;
  showPathway: boolean;
  onChange: (changes: Partial<ReportFilters>) => void;
  onClear: () => void;
}) => {
  const [provinces, setProvinces] = useState<Option[]>([]);
  const [sites, setSites] = useState<Option[]>([]);
  const [listError, setListError] = useState('');

  const locked = !!options?.provinceLocked;
  const provinceId = locked ? options?.province?.id || '' : filters.provinceId;

  useEffect(() => {
    getProvincesList()
      .then(list => setProvinces(list.map(toOption)))
      .catch(() => setListError('Unable to load provinces.'));
  }, []);

  useEffect(() => {
    setSites([]);
    if (!provinceId) return;
    let cancelled = false;
    loadSites(provinceId)
      .then(list => {
        if (!cancelled) setSites(list.map(toOption));
      })
      .catch(() => {
        if (!cancelled) setListError('Unable to load sites.');
      });
    return () => {
      cancelled = true;
    };
  }, [provinceId]);

  const lockedProvince = options?.province
    ? [{ label: options.province.name, value: options.province.id }]
    : [];

  return (
    <VStack {...styles.filterCard}>
      <HStack alignItems="center" justifyContent="space-between">
        <HStack alignItems="center" space="sm">
          <LucideIcon name="Filter" size={18} />
          <Text {...styles.sectionTitle}>Filters</Text>
        </HStack>
        <Pressable onPress={onClear} accessibilityRole="button">
          <Text {...styles.mutedText}>Clear</Text>
        </Pressable>
      </HStack>

      <HStack {...styles.grid}>
        <Field label="Enrolled from">
          <DatePicker
            value={filters.dateFrom}
            onChange={dateFrom => onChange({ dateFrom })}
            placeholder="From date"
            valueFormat="YYYY-MM-DD"
            maximumDate={filters.dateTo ? new Date(`${filters.dateTo}T00:00:00`) : undefined}
          />
        </Field>
        <Field label="Enrolled to">
          <DatePicker
            value={filters.dateTo}
            onChange={dateTo => onChange({ dateTo })}
            placeholder="To date"
            valueFormat="YYYY-MM-DD"
            minimumDate={filters.dateFrom ? new Date(`${filters.dateFrom}T00:00:00`) : undefined}
          />
        </Field>
        <FilterSelect
          label="Province"
          allLabel="All Provinces"
          options={locked ? lockedProvince : provinces}
          value={provinceId}
          // A different province invalidates the selected site and coach.
          onChange={next => onChange({ provinceId: next, siteId: '', coachId: '' })}
          disabled={locked}
        />
        <FilterSelect
          label="Site"
          allLabel="All Sites"
          options={sites}
          value={filters.siteId}
          onChange={siteId => onChange({ siteId, coachId: '' })}
          disabled={!provinceId}
        />
        <FilterSelect
          label="Coach"
          allLabel="All Coaches"
          options={(options?.coaches || []).map(coach => ({ label: coach.name, value: coach.id }))}
          value={filters.coachId}
          onChange={coachId => onChange({ coachId })}
        />
        <FilterSelect
          label="Gender"
          allLabel="All Genders"
          options={[
            { label: 'Female', value: 'female' },
            { label: 'Male', value: 'male' },
            { label: 'Other', value: 'other' },
          ]}
          value={filters.gender}
          onChange={gender => onChange({ gender })}
        />
        {showPathway && (
          <FilterSelect
            label="Pathway"
            allLabel="All Pathways"
            options={[
              { label: 'Employment', value: 'employment' },
              { label: 'Entrepreneurship', value: 'entrepreneurship' },
            ]}
            value={filters.pathway}
            onChange={pathway => onChange({ pathway })}
          />
        )}
      </HStack>
      {!!listError && <Text color="$error600">{listError}</Text>}
    </VStack>
  );
};

export default FilterBar;
