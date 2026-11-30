/** Response shapes of the reporting service's dashboard endpoints. */

export interface ReportFilters {
  provinceId: string;
  siteId: string;
  coachId: string;
  gender: string;
  pathway: string;
  /** YYYY-MM-DD, selects participants by enrollment date. */
  dateFrom: string;
  dateTo: string;
}

export const EMPTY_FILTERS: ReportFilters = {
  provinceId: '',
  siteId: '',
  coachId: '',
  gender: '',
  pathway: '',
  dateFrom: '',
  dateTo: '',
};

export interface FilterOptions {
  role: string;
  provinceLocked: boolean;
  province: { id: string; name: string } | null;
  noAccess: boolean;
  coaches: { id: string; name: string }[];
}

export type ValueUnit = 'count' | 'percent' | 'currency' | 'score';

export interface ReportCard {
  id: string;
  label: string;
  value: number | null;
  unit: ValueUnit;
  detail?: string;
  /** Set when the indicator cannot be calculated; holds the reason. */
  unavailable?: string;
}

export interface ReportChart {
  id: string;
  title: string;
  type: 'trend' | 'breakdown';
  unit: ValueUnit;
  categories: string[];
  series: { id: string; label: string; data: (number | null)[] }[];
}

export interface ReportTopic {
  id: string;
  title: string;
  description: string;
  cards: ReportCard[];
  charts: ReportChart[];
}

export interface TopicReport {
  topics: ReportTopic[];
  participantCount: number;
}

export interface CountShare {
  count: number;
  percent: number | null;
}

export interface GraduationReport {
  participantCount: number;
  totalParticipants: number;
  activeParticipants: number;
  totalExits: number;
  graduationRate: number | null;
  exitDistribution: ({ id: string; label: string } & CountShare)[];
  timeline: {
    month: string;
    graduated: number;
    completed_below_threshold: number;
    dropped_off: number;
  }[];
  readiness: ({ id: string; label: string; detail: string } & CountShare)[];
  indicators: {
    key: string;
    name: string;
    pillar: string;
    pathway: string;
    applicable: number;
    achieved: CountShare;
    onTrack: CountShare;
    atRisk: CountShare;
    noData: CountShare;
  }[];
}

export interface ParticipantRow {
  id: string;
  name: string;
  gender: string | null;
  pathway: string | null;
  status: string;
  province: string | null;
  site: string | null;
  coach: string | null;
  enrollmentDate: string | null;
  achievedCount: number;
  readinessBand: string;
}

export interface ParticipantPage {
  total: number;
  page: number;
  limit: number;
  data: ParticipantRow[];
}

export interface ParticipantDetailReport {
  participant: Omit<ParticipantRow, 'achievedCount' | 'readinessBand'>;
  readiness: {
    achievedCount: number;
    totalIndicators: number;
    readinessBand: string;
    indicators: {
      key: string;
      name: string;
      pillar: string;
      status: string;
      value: number | null;
      target: string;
    }[];
  };
  outcomes: {
    metrics: Record<string, OutcomeMetric>;
    agencyAndControl: OutcomeMetric;
  } | null;
}

export interface OutcomeMetric {
  value: number | null;
  baselineValue: number | null;
  percentFromBaseline: number | null;
  label?: string | null;
}
