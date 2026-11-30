import type { OutcomeMetric, ValueUnit } from '../types';

export const NO_VALUE = '—';

const number = (value: number, digits = 2) =>
  value.toLocaleString('en-US', { maximumFractionDigits: digits });

export const formatValue = (value: number | null | undefined, unit: ValueUnit = 'count') => {
  if (value === null || value === undefined) return NO_VALUE;
  if (unit === 'percent') return `${number(value, 1)}%`;
  if (unit === 'currency') return `R ${number(value)}`;
  return number(value);
};

const LABELS: Record<string, string> = {
  male: 'Male',
  female: 'Female',
  other: 'Other',
  employment: 'Employment',
  entrepreneurship: 'Entrepreneurship',
  not_onboarded: 'Not onboarded',
  onboarded: 'Onboarded',
  in_progress: 'In progress',
  not_eligible: 'Not eligible',
  graduated: 'Graduated',
  completed_below_threshold: 'Failed to graduate',
  dropped_off: 'Dropped off',
  ready_to_graduate: 'Ready to graduate',
  near_ready: 'Near ready',
  not_ready: 'Not ready',
  achieved: 'Achieved',
  on_track: 'On track',
  at_risk: 'At risk',
  not_computable: 'No data',
};

export const formatLabel = (value: string | null | undefined) =>
  value ? LABELS[value] || value : NO_VALUE;

/** Individual outcome metrics shown on a participant, in display order. */
export const PARTICIPANT_METRICS: {
  key: string;
  label: string;
  unit: ValueUnit;
}[] = [
  { key: 'currentMonthlyIncome', label: 'Monthly income', unit: 'currency' },
  { key: 'currentSavings', label: 'Savings', unit: 'currency' },
  { key: 'igaStatus', label: 'Income generating activity', unit: 'count' },
  { key: 'savingsFrequency', label: 'Savings frequency', unit: 'count' },
  { key: 'savingsLocation', label: 'Savings location', unit: 'count' },
  { key: 'recordKeeping', label: 'Record keeping', unit: 'count' },
  { key: 'debtStatus', label: 'Outstanding debt', unit: 'currency' },
  { key: 'selfEfficacyScore', label: 'Self-esteem score (0 to 1)', unit: 'score' },
  { key: 'agencyAndControl', label: 'Agency and control (0 to 1)', unit: 'score' },
];

/** Text answers (e.g. savings frequency) are shown as recorded; numbers are formatted by unit. */
export const formatMetric = (metric: OutcomeMetric | undefined, unit: ValueUnit) =>
  metric?.label || formatValue(metric?.value, unit);
