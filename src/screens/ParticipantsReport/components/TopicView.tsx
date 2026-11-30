import React, { useState } from 'react';
import { HStack, Text, VStack } from '@ui';
import SimpleMultiLineChart from '@components/charts/SimpleMultiLineChart';
import type { ReportChart, ReportTopic } from '../types';
import { NO_VALUE, formatValue } from '../utils/format';
import { participantsReportStyles as styles } from '../Styles';
import { Chip, ProgressRow, SectionCard, StatCard } from './Common';

const SERIES_COLORS = ['#8b2842', '#2563eb', '#d97706', '#059669', '#7c3aed'];

const Breakdown = ({ chart }: { chart: ReportChart }) => {
  const data = chart.series[0]?.data || [];
  // Percentages and scores have a fixed scale; amounts and counts scale to the largest bar.
  const scale =
    chart.unit === 'percent'
      ? 100
      : chart.unit === 'score'
      ? 1
      : Math.max(...data.map(value => value || 0), 1);

  if (!chart.categories.length) {
    return <Text {...styles.emptyText}>No data for the current filters.</Text>;
  }
  return (
    <VStack space="md">
      {chart.categories.map((category, index) => (
        <ProgressRow
          key={category}
          label={category}
          value={formatValue(data[index], chart.unit)}
          ratio={(data[index] || 0) / scale}
        />
      ))}
    </VStack>
  );
};

const Trend = ({ chart }: { chart: ReportChart }) => {
  // Months where a series has no data are left out rather than drawn as zero.
  const months = chart.categories
    .map((label, index) => ({ label, index }))
    .filter(({ index }) => chart.series.every(series => series.data[index] !== null));
  const hasActivity = months.some(({ index }) =>
    chart.series.some(series => Number(series.data[index]) > 0),
  );

  if (!hasActivity) {
    return <Text {...styles.emptyText}>No activity in the last 12 months.</Text>;
  }
  return (
    <SimpleMultiLineChart
      title={chart.title}
      height={280}
      yMin={0}
      yMax={chart.unit === 'percent' ? 100 : chart.unit === 'score' ? 1 : undefined}
      series={chart.series.map((series, position) => ({
        id: series.id,
        label: series.label,
        color: SERIES_COLORS[position % SERIES_COLORS.length],
        data: months.map(({ label, index }) => ({ x: label, y: series.data[index] as number })),
      }))}
    />
  );
};

const TopicView = ({ topic }: { topic: ReportTopic }) => {
  const [tab, setTab] = useState<'snapshot' | 'graphs'>('snapshot');

  return (
    <VStack space="md" width="100%">
      <VStack>
        <Text {...styles.pageTitle}>{topic.title}</Text>
        <Text {...styles.mutedText}>{topic.description}</Text>
      </VStack>
      <HStack space="sm">
        <Chip label="Snapshot" active={tab === 'snapshot'} onPress={() => setTab('snapshot')} />
        <Chip label="Graphs" active={tab === 'graphs'} onPress={() => setTab('graphs')} />
      </HStack>

      {tab === 'snapshot' && (
        <HStack {...styles.grid}>
          {topic.cards.map(card => (
            <StatCard
              key={card.id}
              label={card.label}
              value={
                card.unavailable
                  ? 'Not available'
                  : card.value === null
                  ? NO_VALUE
                  : formatValue(card.value, card.unit)
              }
              detail={card.unavailable || card.detail}
              muted={!!card.unavailable}
            />
          ))}
        </HStack>
      )}

      {tab === 'graphs' &&
        (topic.charts.length ? (
          <HStack {...styles.grid}>
            {topic.charts.map(chart => (
              <SectionCard key={chart.id} title={chart.title} half={chart.type === 'breakdown'}>
                {chart.type === 'trend' ? <Trend chart={chart} /> : <Breakdown chart={chart} />}
              </SectionCard>
            ))}
          </HStack>
        ) : (
          <Text {...styles.emptyText}>No graphs are available for this topic yet.</Text>
        ))}
    </VStack>
  );
};

export default TopicView;
