import React, { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { Button, ButtonText, HStack, LucideIcon, Pressable, Text, VStack, useAlert } from '@ui';
import TitleHeader from '@components/TitleHeader';
import {
  fetchGraduationReport,
  fetchOutcomeReport,
  fetchOutputReport,
  fetchReportFilterOptions,
  fetchReportParticipant,
  fetchReportParticipants,
} from '../../services/bracReporting/bracReportingService';
import { EMPTY_FILTERS, ReportFilters, ReportTopic } from './types';
import { useReport } from './utils/useReport';
import {
  ExportDocument,
  downloadCsv,
  graduationTables,
  participantDetailTables,
  participantTables,
  printReport,
  topicTables,
} from './utils/export';
import { formatLabel } from './utils/format';
import FilterBar from './components/FilterBar';
import TopicView from './components/TopicView';
import GraduationView from './components/GraduationView';
import { ParticipantDetail, ParticipantTable } from './components/ParticipantsView';
import { LinkCard, ReportState } from './components/Common';
import { participantsReportStyles as styles } from './Styles';

type Section = 'home' | 'output' | 'outcome' | 'graduation' | 'participants';

const SECTION_TITLES: Record<Section, string> = {
  home: 'Indicator Types',
  output: 'Output Indicators',
  outcome: 'Outcome Indicators',
  graduation: 'Graduation Criteria Dashboard',
  participants: 'Participants',
};

const SECTION_LINKS: { section: Section; icon: string; description: string; badge: string }[] = [
  {
    section: 'output',
    icon: 'TrendingUp',
    description:
      'Direct program activities and deliverables: enrollment, coaching performance and immediate program outputs.',
    badge: '8 Topics',
  },
  {
    section: 'outcome',
    icon: 'Target',
    description:
      'Long-term results: livelihood improvements, financial capability, agency and retention.',
    badge: '6 Topics',
  },
  {
    section: 'graduation',
    icon: 'GraduationCap',
    description: 'Progress against the 12 Graduation Criteria and readiness to graduate.',
    badge: 'Cumulative View',
  },
  {
    section: 'participants',
    icon: 'Users',
    description: 'Participant list with graduation checklists and individual outcome indicators.',
    badge: 'Individual View',
  },
];

const TOPIC_ICONS: Record<string, string> = {
  enrollment: 'UserCheck',
  socialProtection: 'Shield',
  empowerment: 'Heart',
  bigPush: 'Award',
  livelihood: 'Briefcase',
  financial: 'CreditCard',
  coaching: 'MessageSquare',
  dropouts: 'AlertTriangle',
  income: 'DollarSign',
  assets: 'Package',
  savings: 'DollarSign',
  records: 'FileText',
  debt: 'CreditCard',
};

const PAGE_SIZE = 20;
const SEARCH_DELAY_MS = 300;

/** Filters that apply to the view being shown (pathway is only offered on some of them). */
const showsPathway = (section: Section) =>
  section === 'graduation' || section === 'participants';

const ParticipantsReport = () => {
  const { showAlert } = useAlert();
  const [section, setSection] = useState<Section>('home');
  const [topicId, setTopicId] = useState<string | null>(null);
  const [participantId, setParticipantId] = useState<string | null>(null);
  const [filters, setFilters] = useState<ReportFilters>(EMPTY_FILTERS);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // The server decides the province lock and which coaches are visible.
  const options = useReport(
    `filters|${filters.provinceId}|${filters.siteId}`,
    () => fetchReportFilterOptions(filters),
  );
  const [lastOptions, setLastOptions] = useState(options.data);
  useEffect(() => {
    if (options.data) setLastOptions(options.data);
  }, [options.data]);

  const activeFilters: ReportFilters = {
    ...filters,
    provinceId: lastOptions?.provinceLocked ? lastOptions.province?.id || '' : filters.provinceId,
    pathway: showsPathway(section) ? filters.pathway : '',
  };
  const filterKey = JSON.stringify(activeFilters);
  const ready = !!lastOptions && !lastOptions.noAccess;
  const keyFor = (active: boolean, name: string) => (ready && active ? `${name}|${filterKey}` : null);

  const output = useReport(keyFor(section === 'output', 'output'), () =>
    fetchOutputReport(activeFilters),
  );
  const outcome = useReport(keyFor(section === 'outcome', 'outcome'), () =>
    fetchOutcomeReport(activeFilters),
  );
  const graduation = useReport(keyFor(section === 'graduation', 'graduation'), () =>
    fetchGraduationReport(activeFilters),
  );
  const participants = useReport(
    keyFor(section === 'participants' && !participantId, `participants|${search}|${page}`),
    () => fetchReportParticipants(activeFilters, { search, page, limit: PAGE_SIZE }),
  );
  const participant = useReport(
    section === 'participants' && participantId ? `participant|${participantId}` : null,
    () => fetchReportParticipant(participantId as string),
  );

  const changeFilters = useCallback((changes: Partial<ReportFilters>) => {
    setFilters(current => ({ ...current, ...changes }));
    setPage(1);
    setParticipantId(null);
  }, []);

  const open = (next: Section) => {
    setSection(next);
    setTopicId(null);
    setParticipantId(null);
  };

  const topicReport = section === 'output' ? output : outcome;
  const topics = topicReport.data?.topics || [];
  const topic: ReportTopic | undefined = topics.find(item => item.id === topicId);

  const describeFilters = () => {
    const coach = lastOptions?.coaches.find(item => item.id === activeFilters.coachId);
    return [
      lastOptions?.province ? `Province: ${lastOptions.province.name}` : '',
      !lastOptions?.province && activeFilters.provinceId ? `Province ID: ${activeFilters.provinceId}` : '',
      activeFilters.siteId ? `Site ID: ${activeFilters.siteId}` : '',
      coach ? `Coach: ${coach.name}` : '',
      activeFilters.gender ? `Gender: ${formatLabel(activeFilters.gender)}` : '',
      activeFilters.pathway ? `Pathway: ${formatLabel(activeFilters.pathway)}` : '',
      activeFilters.dateFrom ? `Enrolled from: ${activeFilters.dateFrom}` : '',
      activeFilters.dateTo ? `Enrolled to: ${activeFilters.dateTo}` : '',
      `Generated: ${new Date().toLocaleString()}`,
    ].filter(Boolean);
  };

  /** Builds the export for the current view, or null when there is nothing loaded to export. */
  const buildExport = async (): Promise<ExportDocument | null> => {
    const document = (title: string, tables: ExportDocument['tables']) => ({
      title,
      notes: describeFilters(),
      tables,
    });

    if (section === 'output' || section === 'outcome') {
      if (!topicReport.data) return null;
      return document(
        topic ? `${SECTION_TITLES[section]} - ${topic.title}` : SECTION_TITLES[section],
        topicTables(topic ? [topic] : topics),
      );
    }
    if (section === 'graduation') {
      return graduation.data
        ? document(SECTION_TITLES.graduation, graduationTables(graduation.data))
        : null;
    }
    if (section === 'participants' && participantId) {
      if (!participant.data) return null;
      return {
        title: `Participant ${participant.data.participant.name}`,
        notes: [`ID: ${participant.data.participant.id}`, `Generated: ${new Date().toLocaleString()}`],
        tables: participantDetailTables(participant.data),
      };
    }
    if (section === 'participants') {
      // The export covers every matching participant, not only the visible page.
      const all = await fetchReportParticipants(activeFilters, { search, all: true });
      const notes = search ? [`Search: ${search}`] : [];
      return {
        title: SECTION_TITLES.participants,
        notes: [...describeFilters(), ...notes],
        tables: participantTables(all.data),
      };
    }
    return null;
  };

  const exportAs = async (write: (report: ExportDocument) => void) => {
    setExporting(true);
    try {
      const report = await buildExport();
      if (report) write(report);
    } catch (error: any) {
      showAlert('error', error?.response?.data?.error || error?.message || 'Export failed.');
    } finally {
      setExporting(false);
    }
  };

  const exportable =
    (section === 'output' && !!output.data) ||
    (section === 'outcome' && !!outcome.data) ||
    (section === 'graduation' && !!graduation.data) ||
    (section === 'participants' &&
      (participantId ? !!participant.data : !!participants.data?.total));

  const breadcrumbs = [
    ...(section === 'home' ? [] : [{ label: '← Back to Indicator Types', onPress: () => open('home') }]),
    ...(section === 'home'
      ? []
      : [
          {
            label: SECTION_TITLES[section],
            onPress: () => {
              setTopicId(null);
              setParticipantId(null);
            },
          },
        ]),
    ...(topic ? [{ label: topic.title, onPress: undefined }] : []),
    ...(participantId && participant.data
      ? [{ label: participant.data.participant.name, onPress: undefined }]
      : []),
  ];

  const renderTopics = () => (
    <ReportState loading={topicReport.loading} error={topicReport.error} onRetry={topicReport.retry}>
      {topic ? (
        <TopicView key={`${section}-${topic.id}`} topic={topic} />
      ) : (
        <VStack space="md" width="100%">
          <VStack>
            <Text {...styles.pageTitle}>Select a Topic</Text>
            <Text {...styles.mutedText}>
              {topicReport.data
                ? `${topicReport.data.participantCount.toLocaleString()} participants match the current filters`
                : ''}
            </Text>
          </VStack>
          <HStack {...styles.grid}>
            {topics.map(item => (
              <LinkCard
                key={item.id}
                title={item.title}
                description={item.description}
                icon={TOPIC_ICONS[item.id] || 'BarChart'}
                onPress={() => setTopicId(item.id)}
              />
            ))}
            {section === 'outcome' && (
              <LinkCard
                title="Individual Indicators"
                description="Outcome measurements for one participant"
                icon="User"
                onPress={() => open('participants')}
              />
            )}
          </HStack>
        </VStack>
      )}
    </ReportState>
  );

  const renderSection = () => {
    if (section === 'home') {
      return (
        <VStack space="md" width="100%">
          <VStack>
            <Text {...styles.pageTitle}>Select Indicator Type</Text>
            <Text {...styles.mutedText}>Choose what you want to review</Text>
          </VStack>
          <HStack {...styles.grid}>
            {SECTION_LINKS.map(link => (
              <LinkCard
                key={link.section}
                title={SECTION_TITLES[link.section]}
                description={link.description}
                icon={link.icon}
                badge={link.badge}
                onPress={() => open(link.section)}
              />
            ))}
          </HStack>
        </VStack>
      );
    }
    if (section === 'output' || section === 'outcome') return renderTopics();
    if (section === 'graduation') {
      return (
        <ReportState loading={graduation.loading} error={graduation.error} onRetry={graduation.retry}>
          {graduation.data && <GraduationView report={graduation.data} />}
        </ReportState>
      );
    }
    if (participantId) {
      return (
        <ReportState loading={participant.loading} error={participant.error} onRetry={participant.retry}>
          {participant.data && <ParticipantDetail report={participant.data} />}
        </ReportState>
      );
    }
    return (
      <ParticipantTable
        search={searchInput}
        onSearch={setSearchInput}
        page={page}
        onPage={setPage}
        report={participants.data}
        loading={participants.loading}
        error={participants.error}
        onRetry={participants.retry}
        onSelect={setParticipantId}
      />
    );
  };

  return (
    <VStack {...styles.container}>
      <TitleHeader
        title="admin.participantsReport.title"
        description="admin.participantsReport.description"
        right={
          Platform.OS === 'web' && section !== 'home' ? (
            <HStack space="sm">
              <Button
                size="sm"
                variant="outline"
                isDisabled={!exportable || exporting}
                onPress={() => exportAs(downloadCsv)}
              >
                <LucideIcon name="Download" size={16} />
                <ButtonText ml="$2">Export CSV</ButtonText>
              </Button>
              <Button
                size="sm"
                variant="outline"
                isDisabled={!exportable || exporting}
                onPress={() => exportAs(printReport)}
              >
                <LucideIcon name="FileDown" size={16} />
                <ButtonText ml="$2">Export PDF</ButtonText>
              </Button>
            </HStack>
          ) : undefined
        }
      />

      <ReportState
        loading={!lastOptions && options.loading}
        error={lastOptions ? undefined : options.error}
        onRetry={options.retry}
      >
        {lastOptions?.noAccess ? (
          <Text {...styles.emptyText}>
            No reports to show: your profile does not have a province assigned.
          </Text>
        ) : (
          <VStack space="md" width="100%">
            <FilterBar
              filters={filters}
              options={lastOptions}
              showPathway={showsPathway(section)}
              onChange={changeFilters}
              onClear={() => changeFilters(EMPTY_FILTERS)}
            />
            {breadcrumbs.length > 0 && (
              <HStack space="sm" flexWrap="wrap" alignItems="center">
                {breadcrumbs.map((crumb, index) => (
                  <HStack key={crumb.label} space="sm" alignItems="center">
                    {index > 0 && <Text {...styles.mutedText}>/</Text>}
                    <Pressable onPress={crumb.onPress} disabled={!crumb.onPress}>
                      <Text {...styles.rowValue}>{crumb.label}</Text>
                    </Pressable>
                  </HStack>
                ))}
              </HStack>
            )}
            {renderSection()}
          </VStack>
        )}
      </ReportState>
    </VStack>
  );
};

export default ParticipantsReport;
