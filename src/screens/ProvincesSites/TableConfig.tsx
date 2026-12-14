import React from 'react';
import { Pressable, Text, LucideIcon } from '@ui';
import { ColumnDef } from '@app-types/components';
import { TYPOGRAPHY } from '@constants/TYPOGRAPHY';
import { theme } from '@config/theme';
import { StatusBadge } from '../TemplateManagement/TemplatesTableConfig';
import { ProvinceRow, SiteRow } from '../../services/locationService';

export interface LocationActionHandlers<T> {
  onEdit: (row: T) => void;
}

const cellText = { ...TYPOGRAPHY.paragraph, fontSize: '$sm', color: '$textForeground' } as const;

const ActionsMenu = <T,>({
  row,
  handlers,
  kind,
}: {
  row: T;
  handlers: LocationActionHandlers<T>;
  kind: 'province' | 'site';
}) => (
  <Pressable
    onPress={() => handlers.onEdit(row)}
    flexDirection="row"
    alignItems="center"
    justifyContent="center"
    accessibilityLabel={kind === 'province' ? 'Edit Province' : 'Edit Site'}>
    <LucideIcon name="Pencil" size={16} color={theme.tokens.colors.textMutedForeground} />
  </Pressable>
);

const statusOf = (status: string) => (status === 'ACTIVE' ? 'Active' : 'Inactive');

const textCell = (value: string) => (
  <Text {...cellText} numberOfLines={1}>
    {value || '—'}
  </Text>
);

export const getProvinceColumns = (handlers: LocationActionHandlers<ProvinceRow>): ColumnDef<ProvinceRow>[] => [
  {
    key: 'name',
    label: 'admin.locations.provinceName',
    flex: 1.5,
    render: row => textCell(row.name),
    mobileConfig: { leftRank: 1, showLabel: false },
  },
  {
    key: 'code',
    label: 'admin.locations.code',
    flex: 1,
    render: row => textCell(row.code),
    mobileConfig: { leftRank: 2, showLabel: true },
  },
  {
    key: 'totalSites',
    label: 'admin.locations.totalSites',
    flex: 1,
    render: row => textCell(String(row.totalSites)),
    mobileConfig: { leftRank: 4, showLabel: true },
  },
  {
    key: 'status',
    label: 'admin.locations.status',
    flex: 1,
    render: row => <StatusBadge status={statusOf(row.status)} />,
    mobileConfig: { rightRank: 1, showLabel: false },
  },
  {
    key: 'actions',
    label: 'admin.locations.actions',
    flex: 0.7,
    align: 'center',
    render: row => <ActionsMenu row={row} handlers={handlers} kind="province" />,
    mobileConfig: { rightRank: 2, showLabel: false },
  },
];

export const getSiteColumns = (handlers: LocationActionHandlers<SiteRow>): ColumnDef<SiteRow>[] => [
  {
    key: 'name',
    label: 'admin.locations.siteName',
    flex: 1.5,
    render: row => textCell(row.name),
    mobileConfig: { leftRank: 1, showLabel: false },
  },
  {
    key: 'code',
    label: 'admin.locations.code',
    flex: 1,
    render: row => textCell(row.code),
    mobileConfig: { leftRank: 2, showLabel: true },
  },
  {
    key: 'province',
    label: 'admin.locations.province',
    flex: 1.5,
    render: row => textCell(row.provinceName),
    mobileConfig: { leftRank: 3, showLabel: true },
  },
  {
    key: 'status',
    label: 'admin.locations.status',
    flex: 1,
    render: row => <StatusBadge status={statusOf(row.status)} />,
    mobileConfig: { rightRank: 1, showLabel: false },
  },
  {
    key: 'actions',
    label: 'admin.locations.actions',
    flex: 0.7,
    align: 'center',
    render: row => <ActionsMenu row={row} handlers={handlers} kind="site" />,
    mobileConfig: { rightRank: 2, showLabel: false },
  },
];
