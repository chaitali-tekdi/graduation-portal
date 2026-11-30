/**
 * Export of whatever the dashboard is showing. Each view is first turned into plain tables, which
 * are then written as CSV or printed (the browser's print dialog saves it as PDF). Web only.
 */
import type {
  GraduationReport,
  ParticipantDetailReport,
  ParticipantRow,
  ReportTopic,
} from '../types';
import { PARTICIPANT_METRICS, formatLabel, formatMetric, formatValue } from './format';

export interface ExportTable {
  title: string;
  columns: string[];
  rows: (string | number | null)[][];
}

export interface ExportDocument {
  title: string;
  /** Applied filters and scope, one per line. */
  notes: string[];
  tables: ExportTable[];
}

export const topicTables = (topics: ReportTopic[]): ExportTable[] =>
  topics.flatMap(topic => [
    {
      title: topic.title,
      columns: ['Indicator', 'Value', 'Detail'],
      rows: topic.cards.map(card => [
        card.label,
        card.unavailable ? 'Not available' : formatValue(card.value, card.unit),
        card.unavailable || card.detail || '',
      ]),
    },
    ...topic.charts.map(chart => ({
      title: `${topic.title}: ${chart.title}`,
      columns: ['Category', ...chart.series.map(series => series.label)],
      rows: chart.categories.map((category, index) => [
        category,
        ...chart.series.map(series => formatValue(series.data[index], chart.unit)),
      ]),
    })),
  ]);

export const graduationTables = (report: GraduationReport): ExportTable[] => [
  {
    title: 'Summary',
    columns: ['Measure', 'Value'],
    rows: [
      ['Participants', report.totalParticipants],
      ['Active participants', report.activeParticipants],
      ['Total exits', report.totalExits],
      ['Graduation rate', formatValue(report.graduationRate, 'percent')],
    ],
  },
  {
    title: 'Program exit distribution',
    columns: ['Category', 'Participants', 'Share'],
    rows: report.exitDistribution.map(item => [
      item.label,
      item.count,
      formatValue(item.percent, 'percent'),
    ]),
  },
  {
    title: 'Graduation timeline (last 6 months)',
    columns: ['Month', 'Graduated', 'Failed to graduate', 'Dropped off'],
    rows: report.timeline.map(item => [
      item.month,
      item.graduated,
      item.completed_below_threshold,
      item.dropped_off,
    ]),
  },
  {
    title: 'Graduation readiness',
    columns: ['Band', 'Participants', 'Share', 'Rule'],
    rows: report.readiness.map(item => [
      item.label,
      item.count,
      formatValue(item.percent, 'percent'),
      item.detail,
    ]),
  },
  {
    title: 'Graduation indicators',
    columns: ['Indicator', 'Pillar', 'Applicable', 'Achieved', 'On track', 'At risk', 'No data'],
    rows: report.indicators.map(item => [
      item.name,
      item.pillar,
      item.applicable,
      item.achieved.count,
      item.onTrack.count,
      item.atRisk.count,
      item.noData.count,
    ]),
  },
];

export const participantTables = (rows: ParticipantRow[]): ExportTable[] => [
  {
    title: 'Participants',
    columns: [
      'ID',
      'Name',
      'Gender',
      'Pathway',
      'Status',
      'Province',
      'Site',
      'Coach',
      'Enrollment date',
      'Criteria achieved',
      'Readiness',
    ],
    rows: rows.map(row => [
      row.id,
      row.name,
      formatLabel(row.gender),
      formatLabel(row.pathway),
      formatLabel(row.status),
      row.province,
      row.site,
      row.coach,
      row.enrollmentDate,
      row.achievedCount,
      formatLabel(row.readinessBand),
    ]),
  },
];

export const participantDetailTables = (report: ParticipantDetailReport): ExportTable[] => [
  {
    title: 'Graduation readiness',
    columns: ['Indicator', 'Pillar', 'Status', 'Target'],
    rows: report.readiness.indicators.map(item => [
      item.name,
      item.pillar,
      formatLabel(item.status),
      item.target,
    ]),
  },
  {
    title: 'Outcome indicators',
    columns: ['Indicator', 'Current', 'Baseline'],
    rows: PARTICIPANT_METRICS.map(({ key, label, unit }) => {
      const metric =
        key === 'agencyAndControl'
          ? report.outcomes?.agencyAndControl
          : report.outcomes?.metrics[key];
      return [label, formatMetric(metric, unit), formatValue(metric?.baselineValue, unit)];
    }),
  },
];

/** Quotes every cell and defuses text that a spreadsheet would run as a formula. */
const csvCell = (value: string | number | null) => {
  let text = value === null || value === undefined ? '' : String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

export const toCsv = ({ title, notes, tables }: ExportDocument) => {
  const lines = [[title], ...notes.map(note => [note])].map(row => row.map(csvCell).join(','));
  tables.forEach(table => {
    lines.push('', csvCell(table.title));
    [table.columns, ...table.rows].forEach(row => lines.push(row.map(csvCell).join(',')));
  });
  return lines.join('\r\n');
};

const escapeHtml = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    char =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] as string),
  );

export const toPrintableHtml = ({ title, notes, tables }: ExportDocument) => {
  const row = (cells: unknown[], tag: 'th' | 'td') =>
    `<tr>${cells.map(cell => `<${tag}>${escapeHtml(cell)}</${tag}>`).join('')}</tr>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
body{font-family:sans-serif;color:#111;margin:24px}
h1{font-size:20px;margin:0 0 8px}h2{font-size:14px;margin:20px 0 6px;break-after:avoid}
p{margin:2px 0;font-size:12px;color:#555}
table{border-collapse:collapse;width:100%;font-size:11px}
th,td{border:1px solid #ccc;padding:4px 6px;text-align:left;vertical-align:top}
tr{break-inside:avoid}@page{size:landscape}
</style></head><body><h1>${escapeHtml(title)}</h1>
${notes.map(note => `<p>${escapeHtml(note)}</p>`).join('')}
${tables
  .map(
    table =>
      `<h2>${escapeHtml(table.title)}</h2><table><thead>${row(table.columns, 'th')}</thead><tbody>${table.rows
        .map(cells => row(cells, 'td'))
        .join('')}</tbody></table>`,
  )
  .join('')}
</body></html>`;
};

const fileName = (title: string, extension: string) =>
  `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.${extension}`;

export const downloadCsv = (report: ExportDocument) => {
  // The BOM makes Excel read the file as UTF-8.
  const blob = new Blob(['﻿', toCsv(report)], { type: 'text/csv;charset=utf-8' });
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName(report.title, 'csv');
  anchor.click();
  window.URL.revokeObjectURL(url);
};

/** Prints from a hidden iframe, which avoids pop-up blockers. */
export const printReport = (report: ExportDocument) => {
  const frame = document.createElement('iframe');
  frame.style.position = 'fixed';
  frame.style.width = '0';
  frame.style.height = '0';
  frame.style.border = '0';
  frame.onload = () => {
    const target = frame.contentWindow;
    if (!target) return;
    target.onafterprint = () => frame.remove();
    target.focus();
    target.print();
  };
  frame.srcdoc = toPrintableHtml(report);
  document.body.appendChild(frame);
};
