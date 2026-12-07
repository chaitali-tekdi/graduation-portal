import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { VStack, HStack, Box, Text, Button, ButtonIcon, ButtonText, useAlert } from '@ui';
import { LucideIcon } from '@ui/index';
import TitleHeader from '@components/TitleHeader';
import FilterButton from '@components/Filter';
import { TabButton } from '@components/Tabs';
import DataTable from '@components/DataTable';
import NotFound from '@components/NotFound';
import { useLanguage } from '@contexts/LanguageContext';
import { useAuth } from '@contexts/AuthContext';
import { TYPOGRAPHY } from '@constants/TYPOGRAPHY';
import { ColumnDef } from '@app-types/components';
import { StatusBadge } from '../TemplateManagement/TemplatesTableConfig';
import { templateManagementStyles as styles } from '../TemplateManagement/Styles';
import {
  CreateProvinceInput,
  CreateSiteInput,
  ProvinceRow,
  SiteRow,
  createProvince,
  createSite,
  getProvinceRows,
  getSiteRows,
} from '../../services/locationService';
import AddProvinceModal from './AddProvinceModal';
import AddSiteModal from './AddSiteModal';

type TabKey = 'provinces' | 'sites';

const ALL_STATUS = 'all-status';
const ALL_PROVINCES = 'all-provinces';

const cellText = { ...TYPOGRAPHY.paragraph, fontSize: '$sm', color: '$textForeground' } as const;

const ProvincesSitesScreen = () => {
  const { t } = useLanguage();
  const { showAlert } = useAlert();
  const { user } = useAuth();
  const isAdmin = user?.role?.toLowerCase() === 'admin';

  const [activeTab, setActiveTab] = useState<TabKey>('provinces');
  const [provinces, setProvinces] = useState<ProvinceRow[]>([]);
  const [sites, setSites] = useState<SiteRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [filters, setFilters] = useState<Record<string, any>>({});
  const [isProvinceModalOpen, setProvinceModalOpen] = useState(false);
  const [isSiteModalOpen, setSiteModalOpen] = useState(false);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setLoadError(false);
    try {
      const [provinceRows, siteRows] = await Promise.all([getProvinceRows(), getSiteRows()]);
      setProvinces(provinceRows);
      setSites(siteRows);
    } catch {
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) loadData();
  }, [isAdmin, loadData]);

  // Filters are per tab
  const handleTabChange = useCallback((key: string) => {
    setActiveTab(key as TabKey);
    setFilters({});
  }, []);

  const handleCreateProvince = useCallback(
    async (data: CreateProvinceInput) => {
      try {
        await createProvince(data);
        showAlert('success', t('admin.locations.provinceCreated', 'Province created successfully.'));
        setProvinceModalOpen(false);
        await loadData();
      } catch (error: any) {
        showAlert('error', error?.message || t('admin.locations.createError', 'Could not save. Please try again.'));
      }
    },
    // showAlert/t are not memoized by their hooks; see ReviewRequests for the same note
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loadData],
  );

  const handleCreateSite = useCallback(
    async (data: CreateSiteInput) => {
      try {
        await createSite(data);
        showAlert('success', t('admin.locations.siteCreated', 'Site created successfully.'));
        setSiteModalOpen(false);
        await loadData();
      } catch (error: any) {
        showAlert('error', error?.message || t('admin.locations.createError', 'Could not save. Please try again.'));
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loadData],
  );

  const statusFilter = useMemo(
    () => ({
      nameKey: 'admin.filters.status',
      attr: 'status',
      type: 'select' as const,
      data: [
        { labelKey: 'admin.filters.allStatus', value: ALL_STATUS },
        { label: t('admin.locations.statusActive', 'Active'), value: 'ACTIVE' },
        { label: t('admin.locations.statusInactive', 'Inactive'), value: 'INACTIVE' },
      ],
    }),
    [t],
  );
  const searchFilter = useMemo(
    () => ({
      nameKey: 'common.search',
      attr: 'search',
      type: 'search' as const,
      data: [],
      placeholderKey: 'admin.filters.searchPlaceholder',
    }),
    [],
  );
  const filterOptions = useMemo(
    () =>
      activeTab === 'provinces'
        ? [searchFilter, statusFilter]
        : [
            searchFilter,
            {
              nameKey: 'admin.filters.province',
              attr: 'province',
              type: 'select' as const,
              data: [
                { labelKey: 'admin.filters.allProvinces', value: ALL_PROVINCES },
                ...provinces.map(province => ({ label: province.name, value: province.id })),
              ],
            },
            statusFilter,
          ],
    [activeTab, provinces, searchFilter, statusFilter],
  );

  const matches = (row: { name: string; code: string; status: string }) => {
    const search = String(filters.search || '').trim().toLowerCase();
    if (search && !`${row.name} ${row.code}`.toLowerCase().includes(search)) return false;
    if (filters.status && filters.status !== ALL_STATUS && row.status !== filters.status) return false;
    return true;
  };
  const filteredProvinces = useMemo(
    () => provinces.filter(matches),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [provinces, filters],
  );
  const filteredSites = useMemo(
    () =>
      sites.filter(
        site =>
          matches(site) &&
          (!filters.province || filters.province === ALL_PROVINCES || site.provinceId === filters.province),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sites, filters],
  );

  const provinceColumns: ColumnDef<ProvinceRow>[] = useMemo(
    () => [
      {
        key: 'name',
        label: 'admin.locations.provinceName',
        flex: 2,
        render: row => <Text {...cellText}>{row.name}</Text>,
        mobileConfig: { leftRank: 1, showLabel: false },
      },
      {
        key: 'code',
        label: 'admin.locations.code',
        flex: 1,
        render: row => <Text {...cellText}>{row.code}</Text>,
        mobileConfig: { leftRank: 2, showLabel: true },
      },
      {
        key: 'totalSites',
        label: 'admin.locations.totalSites',
        flex: 1,
        render: row => <Text {...cellText}>{row.totalSites}</Text>,
        mobileConfig: { leftRank: 3, showLabel: true },
      },
      {
        key: 'status',
        label: 'admin.locations.status',
        flex: 1,
        render: row => <StatusBadge status={row.status === 'ACTIVE' ? 'Active' : 'Inactive'} />,
        mobileConfig: { rightRank: 1, showLabel: false },
      },
    ],
    [],
  );

  const siteColumns: ColumnDef<SiteRow>[] = useMemo(
    () => [
      {
        key: 'name',
        label: 'admin.locations.siteName',
        flex: 2,
        render: row => <Text {...cellText}>{row.name}</Text>,
        mobileConfig: { leftRank: 1, showLabel: false },
      },
      {
        key: 'code',
        label: 'admin.locations.code',
        flex: 1,
        render: row => <Text {...cellText}>{row.code}</Text>,
        mobileConfig: { leftRank: 2, showLabel: true },
      },
      {
        key: 'province',
        label: 'admin.locations.province',
        flex: 1.5,
        render: row => <Text {...cellText}>{row.provinceName || '--'}</Text>,
        mobileConfig: { leftRank: 3, showLabel: true },
      },
      {
        key: 'status',
        label: 'admin.locations.status',
        flex: 1,
        render: row => <StatusBadge status={row.status === 'ACTIVE' ? 'Active' : 'Inactive'} />,
        mobileConfig: { rightRank: 1, showLabel: false },
      },
    ],
    [],
  );

  // Defense in depth: the sidebar entry and route are admin-only, guard direct URL access too
  if (!isAdmin) {
    return <NotFound message={t('admin.locations.accessDenied', 'You do not have permission to view this page.')} />;
  }

  const tabs = [
    { key: 'provinces', label: t('admin.locations.tabProvinces', 'Provinces') },
    { key: 'sites', label: t('admin.locations.tabSites', 'Sites') },
  ];
  const isProvincesTab = activeTab === 'provinces';
  const rowCount = isProvincesTab ? filteredProvinces.length : filteredSites.length;
  const totalCount = isProvincesTab ? provinces.length : sites.length;

  return (
    <VStack space="md" width="100%">
      <TitleHeader
        title="admin.locations.title"
        description="admin.locations.description"
        right={
          <Button variant={'solid' as any} onPress={() => (isProvincesTab ? setProvinceModalOpen(true) : setSiteModalOpen(true))}>
            <ButtonIcon as={LucideIcon} name="Plus" size={16} />
            <ButtonText {...TYPOGRAPHY.bodySmall}>
              {isProvincesTab
                ? t('admin.locations.addProvince', 'Add Province')
                : t('admin.locations.addSite', 'Add Site')}
            </ButtonText>
          </Button>
        }
        bottom={
          <HStack space="md" alignItems="center" flexWrap="wrap" gap="$2">
            {tabs.map(tab => (
              <TabButton
                key={tab.key}
                tab={tab as any}
                isActive={activeTab === tab.key}
                onPress={handleTabChange}
                iconSize={16}
              />
            ))}
          </HStack>
        }
      />

      <FilterButton key={activeTab} data={filterOptions} onFilterChange={setFilters} />

      <Box {...styles.tableContainer}>
        <HStack justifyContent="space-between" alignItems="center" mb="$4">
          <Text {...styles.tableHeaderTitle}>
            {isProvincesTab ? t('admin.locations.allProvinces', 'All Provinces') : t('admin.locations.allSites', 'All Sites')}
          </Text>
          <Text {...TYPOGRAPHY.bodySmall} color="$textMutedForeground">
            {t('admin.locations.showing', { count: rowCount, total: totalCount })}
          </Text>
        </HStack>

        {loadError ? (
          <HStack space="md" alignItems="center" flexWrap="wrap">
            <Text {...styles.errorText}>{t('admin.locations.loadError', 'Could not load data.')}</Text>
            <Button variant={'outlineghost' as any} onPress={loadData}>
              <ButtonText {...TYPOGRAPHY.bodySmall}>{t('admin.templates.retry', 'Retry')}</ButtonText>
            </Button>
          </HStack>
        ) : isProvincesTab ? (
          <DataTable
            data={filteredProvinces}
            columns={provinceColumns}
            getRowKey={row => row.id}
            isLoading={isLoading}
            emptyMessage={t('admin.locations.noProvinces', 'No provinces found')}
            pagination={{ enabled: true, pageSize: 10, maxPageNumbers: 5 }}
          />
        ) : (
          <DataTable
            data={filteredSites}
            columns={siteColumns}
            getRowKey={row => row.id}
            isLoading={isLoading}
            emptyMessage={t('admin.locations.noSites', 'No sites found')}
            pagination={{ enabled: true, pageSize: 10, maxPageNumbers: 5 }}
          />
        )}
      </Box>

      <AddProvinceModal
        isOpen={isProvinceModalOpen}
        onClose={() => setProvinceModalOpen(false)}
        onSave={handleCreateProvince}
      />
      <AddSiteModal
        isOpen={isSiteModalOpen}
        onClose={() => setSiteModalOpen(false)}
        provinces={provinces}
        onSave={handleCreateSite}
      />
    </VStack>
  );
};

export default ProvincesSitesScreen;
