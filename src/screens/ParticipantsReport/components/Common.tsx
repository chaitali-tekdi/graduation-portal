import React from 'react';
import { Box, Button, ButtonText, HStack, LucideIcon, Pressable, Text, VStack } from '@ui';
import { participantsReportStyles as styles } from '../Styles';

export const SectionCard = ({
  title,
  subtitle,
  children,
  half,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  half?: boolean;
}) => (
  <VStack {...styles.sectionCard} {...(half ? styles.halfWidth : {})}>
    <VStack>
      <Text {...styles.sectionTitle}>{title}</Text>
      {!!subtitle && <Text {...styles.mutedText}>{subtitle}</Text>}
    </VStack>
    {children}
  </VStack>
);

export const StatCard = ({
  label,
  value,
  detail,
  muted,
}: {
  label: string;
  value: string;
  detail?: string;
  muted?: boolean;
}) => (
  <VStack {...styles.statCard}>
    <Text {...styles.statLabel}>{label}</Text>
    <Text {...(muted ? styles.statUnavailable : styles.statValue)}>{value}</Text>
    {!!detail && <Text {...styles.mutedText}>{detail}</Text>}
  </VStack>
);

/** A labelled horizontal bar; `ratio` (0 to 1) sets its length. */
export const ProgressRow = ({
  label,
  value,
  ratio,
  color = '$primary500',
}: {
  label: string;
  value: string;
  ratio: number;
  color?: string;
}) => (
  <VStack space="xs">
    <HStack justifyContent="space-between" space="md">
      <Text {...styles.rowLabel}>{label}</Text>
      <Text {...styles.rowValue}>{value}</Text>
    </HStack>
    <Box {...styles.barTrack}>
      <Box
        height="100%"
        borderRadius="$full"
        bg={color as any}
        width={`${Math.max(0, Math.min(1, ratio)) * 100}%` as any}
      />
    </Box>
  </VStack>
);

export const LinkCard = ({
  title,
  description,
  icon,
  badge,
  onPress,
}: {
  title: string;
  description: string;
  icon: string;
  badge?: string;
  onPress: () => void;
}) => (
  <Pressable {...styles.linkCard} onPress={onPress} accessibilityRole="button">
    <HStack justifyContent="space-between" alignItems="center">
      <HStack space="sm" alignItems="center" flex={1}>
        <Box {...styles.linkIcon}>
          <LucideIcon name={icon} size={18} />
        </Box>
        <Text {...styles.sectionTitle} flex={1}>
          {title}
        </Text>
      </HStack>
      <LucideIcon name="ChevronRight" size={18} />
    </HStack>
    <Text {...styles.mutedText}>{description}</Text>
    {!!badge && <Text {...styles.badge}>{badge}</Text>}
  </Pressable>
);

export const Chip = ({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) => (
  <Pressable
    onPress={onPress}
    accessibilityRole="button"
    {...styles.chip}
    {...(active ? styles.chipActive : styles.chipInactive)}
  >
    <Text {...(active ? styles.chipTextActive : styles.chipTextInactive)}>{label}</Text>
  </Pressable>
);

/** Loading and error states shared by every view; renders `children` once data is ready. */
export const ReportState = ({
  loading,
  error,
  onRetry,
  children,
}: {
  loading: boolean;
  error?: string;
  onRetry: () => void;
  children: React.ReactNode;
}) => {
  if (loading) return <Text {...styles.emptyText}>Loading reporting data…</Text>;
  if (error) {
    return (
      <VStack alignItems="center" space="sm" py="$6">
        <Text color="$error600">{error}</Text>
        <Button size="sm" variant="outline" onPress={onRetry}>
          <ButtonText>Try again</ButtonText>
        </Button>
      </VStack>
    );
  }
  return <>{children}</>;
};
