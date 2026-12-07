import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { VStack, HStack, Text, Button, ButtonIcon, ButtonText, useAlert } from '@ui';
import { LucideIcon } from '@ui/index';
import TitleHeader from '@components/TitleHeader';
import FilterButton from '@components/Filter';
import { TabButton } from '@components/Tabs';
import DataTable from '@components/DataTable';
import NotFound from '@components/NotFound';
import { useLanguage } from '@contexts/LanguageContext';
import { useAuth } from '@contexts/AuthContext';
import { TYPOGRAPHY } from '@constants/TYPOGRAPHY';
import { templateManagementStyles as styles } from '../TemplateManagement/Styles';
import {
  ProvinceRow,
  SiteRow,
  createProvince,
  createSite,
  deleteLocation,
  getLocations,
  updateProvince,
  updateSite,
} from '../../services/locationService';
import ProvinceModal, { ModalMode, ProvinceFormValues } from './ProvinceModal';
import SiteModal, { SiteFormValues } from './SiteModal';
import DeleteLocationModal, { DeleteTarget } from './DeleteLocationModal';
import { getProvinceColumns, getSiteColumns } from './TableConfig';

type TabKey = 'provinces' | 'sites';

const ALL_STATUS = 'all-status';
const ALL_PROVINCES = 'all-provinces';

// Compact rows with subtle separators (overrides DataTable's roomier defaults)
const tableCss = {
  _row: { py: '$2.5', px: '$4' },
  _header: { _tableHeader: { py: '$3', borderBottomWidth: 1 } },
};

const tablePagination = {
  enabled: true,
  pageSize: 10,
  showPageSizeSelector: true,
  pageSizeOptions: [10, 25, 50, 100],
  maxPageNumbers: 5,
};

// Compact underline tabs; the active/inactive colours come from TabButton itself
const tabContainer = {
  paddingHorizontal: '$4',
  paddingVertical: '$2.5',
  borderBottomWidth: 3,
  $web: { cursor: 'pointer', transition: 'background-color 0.15s ease, border-color 0.15s ease' },
};

interface ModalState {
  kind: 'province' | 'site';
  mode: ModalMode;
  id?: string;
}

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
  const [modal, setModal] = useState<ModalState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setLoadError(false);
    try {
      const { provinces: provinceRows, sites: siteRows } = await getLocations();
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

  const closeModal = useCallback(() => setModal(null), []);

  // Errors are surfaced as alerts, except duplicate-code which the modal shows inline (rethrown)
  const runSave = async (action: () => Promise<unknown>, successMessage: string) => {
    try {
      await action();
    } catch (error: any) {
      if (error?.code !== 'DUPLICATE_CODE') {
        showAlert('error', error?.message || t('admin.locations.saveError', 'Could not save. Please try again.'));
      }
      throw error;
    }
    showAlert('success', successMessage);
    setModal(null);
    await loadData();
  };

  const handleSaveProvince = (values: ProvinceFormValues) =>
    modal?.mode === 'edit' && modal.id
      ? runSave(
          () => updateProvince(modal.id as string, { name: values.name, description: values.description }),
          t('admin.locations.provinceUpdated', 'Province updated successfully.'),
        )
      : runSave(() => createProvince(values), t('admin.locations.provinceCreated', 'Province created successfully.'));

  const handleSaveSite = (values: SiteFormValues) =>
    modal?.mode === 'edit' && modal.id
      ? runSave(
          () =>
            updateSite(modal.id as string, { name: values.name, status: values.status, address: values.address }),
          t('admin.locations.siteUpdated', 'Site updated successfully.'),
        )
      : runSave(() => createSite(values), t('admin.locations.siteCreated', 'Site created successfully.'));

  const handleDelete = async (target: DeleteTarget) => {
    try {
      await deleteLocation(target.id);
      showAlert(
        'success',
        target.kind === 'site'
          ? t('admin.locations.siteDeleted', 'Site deleted successfully.')
          : t('admin.locations.provinceDeleted', 'Province deleted successfully.'),
      );
      setDeleteTarget(null);
      await loadData();
    } catch (error: any) {
      showAlert('error', error?.message || t('admin.locations.deleteError', 'Could not delete. Please try again.'));
    }
  };

  const provinceColumns = useMemo(
    () =>
      getProvinceColumns({
        onView: row => setModal({ kind: 'province', mode: 'view', id: row.id }),
        onEdit: row => setModal({ kind: 'province', mode: 'edit', id: row.id }),
        onDelete: row =>
          setDeleteTarget({ kind: 'province', id: row.id, name: row.name, totalSites: row.totalSites }),
      }),
    [],
  );
  const siteColumns = useMemo(
    () =>
      getSiteColumns({
        onView: row => setModal({ kind: 'site', mode: 'view', id: row.id }),
        onEdit: row => setModal({ kind: 'site', mode: 'edit', id: row.id }),
        onDelete: row => setDeleteTarget({ kind: 'site', id: row.id, name: row.name }),
      }),
    [],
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

  // Defense in depth: the sidebar entry and route are admin-only, guard direct URL access too
  if (!isAdmin) {
    return <NotFound message={t('admin.locations.accessDenied', 'You do not have permission to view this page.')} />;
  }

  const tabs = [
    { key: 'provinces', label: t('admin.locations.tabProvinces', 'Provinces') },
    { key: 'sites', label: t('admin.locations.tabSites', 'Sites') },
  ];
  const isProvincesTab = activeTab === 'provinces';

  return (
    <VStack space="md" width="100%">
      <TitleHeader
        title="admin.locations.title"
        right={
          <Button variant={'solid' as any} onPress={() => setModal({ kind: isProvincesTab ? 'province' : 'site', mode: 'create' })}>
            <ButtonIcon as={LucideIcon} name="Plus" size={16} />
            <ButtonText {...TYPOGRAPHY.bodySmall}>
              {isProvincesTab
                ? t('admin.locations.addProvince', 'Add Province')
                : t('admin.locations.addSite', 'Add Site')}
            </ButtonText>
          </Button>
        }
        bottom={
          <HStack alignItems="center" flexWrap="wrap" borderBottomWidth={1} borderColor="$borderLight200">
            {tabs.map(tab => {
              const isActive = activeTab === tab.key;
              return (
                <TabButton
                  key={tab.key}
                  tab={tab as any}
                  isActive={isActive}
                  onPress={handleTabChange}
                  iconSize={16}
                  _container={{
                    ...tabContainer,
                    marginBottom: -1, // active underline overlaps the row's bottom border
                    $hover: isActive ? {} : { bg: '$backgroundLight50', borderBottomColor: '$borderLight300' },
                  }}
                />
              );
            })}
          </HStack>
        }
      />

      <FilterButton key={activeTab} data={filterOptions} onFilterChange={setFilters} />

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
          pagination={tablePagination}
          _css={tableCss}
        />
      ) : (
        <DataTable
          data={filteredSites}
          columns={siteColumns}
          getRowKey={row => row.id}
          isLoading={isLoading}
          emptyMessage={t('admin.locations.noSites', 'No sites found')}
          pagination={tablePagination}
          _css={tableCss}
        />
      )}

      <ProvinceModal
        isOpen={modal?.kind === 'province'}
        mode={modal?.mode ?? 'create'}
        locationId={modal?.id}
        onClose={closeModal}
        onSave={handleSaveProvince}
      />
      <SiteModal
        isOpen={modal?.kind === 'site'}
        mode={modal?.mode ?? 'create'}
        locationId={modal?.id}
        provinces={provinces}
        onClose={closeModal}
        onSave={handleSaveSite}
      />
      <DeleteLocationModal target={deleteTarget} onClose={() => setDeleteTarget(null)} onConfirm={handleDelete} />
    </VStack>
  );
};

export default ProvincesSitesScreen;
