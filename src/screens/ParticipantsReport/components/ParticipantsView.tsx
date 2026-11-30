import React from 'react';
import { ScrollView } from 'react-native';
import { Button, ButtonText, HStack, Input, InputField, Pressable, Text, VStack } from '@ui';
import type { ParticipantDetailReport, ParticipantPage, ParticipantRow } from '../types';
import { PARTICIPANT_METRICS, formatLabel, formatMetric, formatValue } from '../utils/format';
import { participantsReportStyles as styles } from '../Styles';
import { ReportState, SectionCard, StatCard } from './Common';

const COLUMNS: { label: string; width: number; value: (row: ParticipantRow) => string }[] = [
  { label: 'Name', width: 200, value: row => row.name },
  { label: 'Gender', width: 90, value: row => formatLabel(row.gender) },
  { label: 'Pathway', width: 140, value: row => formatLabel(row.pathway) },
  { label: 'Status', width: 140, value: row => formatLabel(row.status) },
  { label: 'Province', width: 140, value: row => formatLabel(row.province) },
  { label: 'Site', width: 180, value: row => formatLabel(row.site) },
  { label: 'Coach', width: 160, value: row => formatLabel(row.coach) },
  { label: 'Enrolled', width: 110, value: row => formatLabel(row.enrollmentDate) },
  { label: 'Criteria', width: 80, value: row => String(row.achievedCount) },
  { label: 'Readiness', width: 150, value: row => formatLabel(row.readinessBand) },
];

export const ParticipantTable = ({
  search,
  onSearch,
  page,
  onPage,
  report,
  loading,
  error,
  onRetry,
  onSelect,
}: {
  search: string;
  onSearch: (value: string) => void;
  page: number;
  onPage: (page: number) => void;
  report?: ParticipantPage;
  loading: boolean;
  error?: string;
  onRetry: () => void;
  onSelect: (id: string) => void;
}) => {
  const pageCount = report ? Math.max(1, Math.ceil(report.total / report.limit)) : 1;

  return (
    <VStack space="md" width="100%">
      <VStack>
        <Text {...styles.pageTitle}>Participants</Text>
        <Text {...styles.mutedText}>
          Select a participant to see their graduation checklist and individual outcomes.
        </Text>
      </VStack>
      <Input {...styles.searchInput}>
        <InputField
          value={search}
          onChangeText={onSearch}
          placeholder="Search by name or ID"
          accessibilityLabel="Search participants"
        />
      </Input>

      <ReportState loading={loading} error={error} onRetry={onRetry}>
        {report && report.total > 0 ? (
          <VStack {...styles.tableCard}>
            <ScrollView horizontal>
              <VStack>
                <HStack {...styles.tableHeader}>
                  {COLUMNS.map(column => (
                    <Text key={column.label} {...styles.headerCell} width={column.width}>
                      {column.label}
                    </Text>
                  ))}
                </HStack>
                {report.data.map(row => (
                  <Pressable key={row.id} onPress={() => onSelect(row.id)} accessibilityRole="button">
                    <HStack {...styles.tableRow}>
                      {COLUMNS.map(column => (
                        <Text key={column.label} {...styles.cell} width={column.width}>
                          {column.value(row)}
                        </Text>
                      ))}
                    </HStack>
                  </Pressable>
                ))}
              </VStack>
            </ScrollView>
            <HStack {...styles.pagination}>
              <Text {...styles.mutedText}>
                {report.total.toLocaleString()} participants · page {page} of {pageCount}
              </Text>
              <HStack space="sm">
                <Button size="sm" variant="outline" isDisabled={page <= 1} onPress={() => onPage(page - 1)}>
                  <ButtonText>Previous</ButtonText>
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  isDisabled={page >= pageCount}
                  onPress={() => onPage(page + 1)}
                >
                  <ButtonText>Next</ButtonText>
                </Button>
              </HStack>
            </HStack>
          </VStack>
        ) : (
          <Text {...styles.emptyText}>No participants match the current filters.</Text>
        )}
      </ReportState>
    </VStack>
  );
};

const STATUS_COLORS: Record<string, string> = {
  achieved: '$success700',
  on_track: '$warning700',
  at_risk: '$error700',
  not_computable: '$secondary600',
};

export const ParticipantDetail = ({ report }: { report: ParticipantDetailReport }) => {
  const { participant, readiness, outcomes } = report;
  return (
    <VStack space="md" width="100%">
      <VStack>
        <Text {...styles.pageTitle}>{participant.name}</Text>
        <Text {...styles.mutedText}>
          {[
            `ID ${participant.id}`,
            formatLabel(participant.gender),
            formatLabel(participant.pathway),
            formatLabel(participant.status),
            participant.site,
            participant.coach && `Coach: ${participant.coach}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      </VStack>

      <SectionCard
        title="Graduation Readiness"
        subtitle={`${readiness.achievedCount} of ${readiness.totalIndicators} applicable criteria achieved · ${formatLabel(
          readiness.readinessBand,
        )}`}
      >
        {readiness.indicators.map(indicator => (
          <VStack key={indicator.key} {...styles.checklistRow}>
            <HStack justifyContent="space-between" space="md">
              <Text {...styles.rowLabel}>{indicator.name}</Text>
              <Text {...styles.rowValue} color={STATUS_COLORS[indicator.status] as any}>
                {formatLabel(indicator.status)}
              </Text>
            </HStack>
            <Text {...styles.mutedText}>{indicator.target}</Text>
          </VStack>
        ))}
      </SectionCard>

      <Text {...styles.sectionTitle}>Individual Outcome Indicators</Text>
      <HStack {...styles.grid}>
        {PARTICIPANT_METRICS.map(({ key, label, unit }) => {
          const metric = key === 'agencyAndControl' ? outcomes?.agencyAndControl : outcomes?.metrics[key];
          const baseline = metric?.baselineValue;
          return (
            <StatCard
              key={key}
              label={label}
              value={formatMetric(metric, unit)}
              detail={
                unit !== 'count' && baseline !== null && baseline !== undefined
                  ? `Baseline: ${formatValue(baseline, unit)}`
                  : undefined
              }
            />
          );
        })}
      </HStack>
    </VStack>
  );
};
