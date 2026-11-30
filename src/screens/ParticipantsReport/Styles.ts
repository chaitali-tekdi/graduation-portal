const cardBase = {
  bg: '$white',
  borderRadius: '$xl',
  borderWidth: 1,
  borderColor: '$borderColor',
  p: '$4',
} as const;

const textMuted = {
  fontSize: '$sm',
  color: '$textMutedForeground',
} as const;

export const participantsReportStyles = {
  container: {
    space: 'md',
    width: '100%',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: '$3',
    width: '100%',
  },
  filterCard: {
    ...cardBase,
    space: 'md',
    width: '100%',
  },
  filterItem: {
    minWidth: 180,
    maxWidth: 280,
    flexGrow: 1,
    flexBasis: 180,
  },
  filterLabel: {
    fontSize: '$xs',
    fontWeight: '$semibold',
    color: '$textMutedForeground',
    mb: '$1',
  },
  pageTitle: {
    fontSize: '$xl',
    fontWeight: '$semibold',
    color: '$textForeground',
  },
  sectionCard: {
    ...cardBase,
    space: 'md',
    width: '100%',
  },
  // Two per row on wide screens, one per row on narrow ones.
  halfWidth: {
    width: 'auto',
    minWidth: 320,
    flexGrow: 1,
    flexBasis: '45%',
  },
  sectionTitle: {
    fontSize: '$md',
    fontWeight: '$semibold',
    color: '$textForeground',
  },
  mutedText: textMuted,
  emptyText: {
    ...textMuted,
    py: '$4',
    textAlign: 'center',
  },
  statCard: {
    ...cardBase,
    space: 'xs',
    minWidth: 220,
    flexGrow: 1,
    flexBasis: '22%',
  },
  statLabel: {
    fontSize: '$xs',
    fontWeight: '$semibold',
    color: '$textMutedForeground',
  },
  statValue: {
    fontSize: '$2xl',
    fontWeight: '$bold',
    color: '$textForeground',
  },
  statUnavailable: {
    fontSize: '$md',
    fontWeight: '$semibold',
    color: '$textMutedForeground',
  },
  heroValue: {
    fontSize: '$3xl',
    fontWeight: '$bold',
    color: '$textForeground',
  },
  rowLabel: {
    fontSize: '$sm',
    fontWeight: '$medium',
    color: '$textForeground',
    flex: 1,
  },
  rowValue: {
    fontSize: '$sm',
    fontWeight: '$semibold',
    color: '$textForeground',
  },
  barTrack: {
    height: 8,
    width: '100%',
    bg: '$backgroundLight100',
    borderRadius: '$full',
    overflow: 'hidden',
  },
  linkCard: {
    ...cardBase,
    gap: '$3',
    minWidth: 260,
    flexGrow: 1,
    flexBasis: '30%',
    '$web-cursor': 'pointer',
  },
  linkIcon: {
    p: '$2',
    borderRadius: '$lg',
    bg: '$backgroundLight100',
  },
  badge: {
    alignSelf: 'flex-start',
    fontSize: '$xs',
    fontWeight: '$semibold',
    color: '$textForeground',
    bg: '$backgroundLight100',
    borderRadius: '$md',
    px: '$2',
    py: '$1',
  },
  chip: {
    px: '$4',
    py: '$2',
    borderRadius: '$lg',
    borderWidth: 1,
  },
  chipActive: {
    bg: '$primary500',
    borderColor: '$primary500',
  },
  chipInactive: {
    bg: '$white',
    borderColor: '$borderColor',
  },
  chipTextActive: {
    fontSize: '$sm',
    fontWeight: '$semibold',
    color: '$white',
  },
  chipTextInactive: {
    fontSize: '$sm',
    fontWeight: '$semibold',
    color: '$textForeground',
  },
  searchInput: {
    bg: '$white',
    maxWidth: 360,
  },
  tableCard: {
    ...cardBase,
    p: '$0',
    width: '100%',
    overflow: 'hidden',
  },
  tableHeader: {
    bg: '$backgroundLight50',
    borderBottomWidth: 1,
    borderColor: '$borderColor',
    px: '$4',
    py: '$3',
    space: 'md',
  },
  tableRow: {
    borderBottomWidth: 1,
    borderColor: '$borderColor',
    px: '$4',
    py: '$3',
    space: 'md',
  },
  headerCell: {
    fontSize: '$xs',
    fontWeight: '$semibold',
    color: '$textMutedForeground',
  },
  cell: {
    fontSize: '$sm',
    color: '$textForeground',
  },
  pagination: {
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '$3',
    p: '$4',
  },
  checklistRow: {
    borderBottomWidth: 1,
    borderColor: '$borderColor',
    pb: '$2',
  },
} as const;
