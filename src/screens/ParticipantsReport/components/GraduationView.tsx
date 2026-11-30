import React from 'react';
import { HStack, Text, VStack } from '@ui';
import SimpleMultiLineChart from '@components/charts/SimpleMultiLineChart';
import type { CountShare, GraduationReport } from '../types';
import { formatValue } from '../utils/format';
import { participantsReportStyles as styles } from '../Styles';
import { ProgressRow, SectionCard, StatCard } from './Common';

const EXIT_COLORS: Record<string, string> = {
  graduated: '$success500',
  completed_below_threshold: '$error500',
  dropped_off: '$secondary500',
};

const TIMELINE_SERIES = [
  { id: 'graduated', label: 'Graduated', color: '#16a34a' },
  { id: 'completed_below_threshold', label: 'Failed to graduate', color: '#dc2626' },
  { id: 'dropped_off', label: 'Dropped off', color: '#64748b' },
] as const;

const STATUSES = [
  { key: 'achieved', label: 'Achieved', color: '$success500' },
  { key: 'onTrack', label: 'On track', color: '$warning500' },
  { key: 'atRisk', label: 'At risk', color: '$error500' },
  { key: 'noData', label: 'No data', color: '$secondary400' },
] as const;

const countText = ({ count, percent }: CountShare) =>
  `${count.toLocaleString()} (${formatValue(percent, 'percent')})`;

const GraduationView = ({ report }: { report: GraduationReport }) => {
  const hasTimeline = report.timeline.some(
    row => row.graduated + row.completed_below_threshold + row.dropped_off > 0,
  );

  return (
    <VStack space="md" width="100%">
      <VStack>
        <Text {...styles.pageTitle}>Graduation Criteria Dashboard</Text>
        <Text {...styles.mutedText}>
          Participants’ progress against the 12 graduation criteria.
        </Text>
      </VStack>

      <SectionCard title="Overall Program Graduation Rate" subtitle="Graduated / total exits">
        <Text {...styles.heroValue}>{formatValue(report.graduationRate, 'percent')}</Text>
        <Text {...styles.mutedText}>
          {report.totalExits
            ? `${report.exitDistribution[0].count} of ${report.totalExits} exited participants graduated`
            : 'No participants have exited the program for the current filters'}
        </Text>
      </SectionCard>

      <HStack {...styles.grid}>
        <SectionCard
          title="Program Exit Distribution"
          subtitle={`Total program exits: ${report.totalExits}`}
          half
        >
          {report.exitDistribution.map(item => (
            <ProgressRow
              key={item.id}
              label={item.label}
              value={countText(item)}
              ratio={(item.percent || 0) / 100}
              color={EXIT_COLORS[item.id]}
            />
          ))}
        </SectionCard>
        <SectionCard title="Graduation Timeline (Last 6 Months)" subtitle="Exits per month" half>
          {hasTimeline ? (
            <SimpleMultiLineChart
              title="Graduation timeline"
              height={260}
              yMin={0}
              series={TIMELINE_SERIES.map(series => ({
                ...series,
                data: report.timeline.map(row => ({ x: row.month, y: row[series.id] })),
              }))}
            />
          ) : (
            <Text {...styles.emptyText}>No dated exits in the last 6 months.</Text>
          )}
        </SectionCard>
      </HStack>

      <Text {...styles.sectionTitle}>Graduation Readiness Status Distribution</Text>
      <HStack {...styles.grid}>
        <StatCard
          label="Active participants"
          value={report.activeParticipants.toLocaleString()}
          detail="Participants who have not exited"
        />
        {report.readiness.map(band => (
          <StatCard key={band.id} label={band.label} value={countText(band)} detail={band.detail} />
        ))}
      </HStack>

      <Text {...styles.sectionTitle}>Graduation Indicators Performance (12 Criteria)</Text>
      <HStack {...styles.grid}>
        {report.indicators.map(indicator => (
          <SectionCard
            key={indicator.key}
            title={indicator.name}
            subtitle={
              indicator.pathway === 'entrepreneurship'
                ? `${indicator.pillar} · Entrepreneurship only`
                : indicator.pillar
            }
            half
          >
            {STATUSES.map(status => (
              <ProgressRow
                key={status.key}
                label={status.label}
                value={countText(indicator[status.key])}
                ratio={(indicator[status.key].percent || 0) / 100}
                color={status.color}
              />
            ))}
          </SectionCard>
        ))}
      </HStack>
    </VStack>
  );
};

export default GraduationView;
