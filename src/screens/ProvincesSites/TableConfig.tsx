import React from 'react';
import { Pressable, Text, LucideIcon, Menu } from '@ui';
import { ColumnDef } from '@app-types/components';
import { TYPOGRAPHY } from '@constants/TYPOGRAPHY';
import { theme } from '@config/theme';
import { styles as dataTableStyles } from '@components/DataTable/Styles';
import { MenuItemData } from '@components/ui/Menu';
import { StatusBadge } from '../TemplateManagement/TemplatesTableConfig';
import { ProvinceRow, SiteRow } from '../../services/locationService';

export interface LocationActionHandlers<T> {
  onView: (row: T) => void;
  onEdit: (row: T) => void;
  onDelete: (row: T) => void;
}

const cellText = { ...TYPOGRAPHY.paragraph, fontSize: '$sm', color: '$textForeground' } as const;

const trigger = (triggerProps: any) => (
  <Pressable {...triggerProps} {...dataTableStyles.customTrigger}>
    <LucideIcon name="MoreVertical" size={20} color={theme.tokens.colors.textForeground} />
  </Pressable>
);

const MENU_ITEMS: MenuItemData[] = [
  {
    key: 'view',
    label: 'admin.locations.actionMenu.view',
    textValue: 'View',
    iconName: 'Eye',
    iconColor: theme.tokens.colors.textMutedForeground,
    iconSizeValue: 16,
  },
  {
    key: 'edit',
    label: 'admin.locations.actionMenu.edit',
    textValue: 'Edit',
    iconName: 'Pencil',
    iconColor: theme.tokens.colors.textMutedForeground,
    iconSizeValue: 16,
  },
  {
    key: 'delete',
    label: 'admin.locations.actionMenu.delete',
    textValue: 'Delete',
    iconName: 'Trash2',
    iconColor: theme.tokens.colors.error600,
    iconSizeValue: 16,
  },
];

const ActionsMenu = <T,>({ row, handlers }: { row: T; handlers: LocationActionHandlers<T> }) => (
  <Menu
    items={MENU_ITEMS}
    placement="bottom right"
    offset={5}
    trigger={trigger}
    onSelect={(key: string) => {
      if (key === 'view') handlers.onView(row);
      else if (key === 'edit') handlers.onEdit(row);
      else if (key === 'delete') handlers.onDelete(row);
    }}
  />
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
    render: row => <ActionsMenu row={row} handlers={handlers} />,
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
    render: row => <ActionsMenu row={row} handlers={handlers} />,
    mobileConfig: { rightRank: 2, showLabel: false },
  },
];
