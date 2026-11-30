/** Relative paths under `BRAC_REPORTING_API_BASE_URL` (no leading slash required). */
export const BRAC_REPORTING_ENDPOINTS = {
  /** GET — fetch the LC dashboard overview for a coach (?coachId=...). */
  OVERVIEW: 'lc-dashboard/overview',
  /** GET — fetch a single participant's outcome indicators (?participantId=...). */
  OUTCOMES: 'lc-dashboard/outcomes',
  /** GET — fetch the coach-level graduation overview (?coachId=...). */
  GRADUATION_OVERVIEW: 'lc-dashboard/graduation-overview',
  /** GET — fetch a single participant's graduation readiness checklist (?participantId=...). */
  GRADUATION_READINESS: 'lc-dashboard/graduation-readiness',
  /** DELETE — remove all stored raw reporting data. Path unconfirmed against the live backend. */
  DELETE_RAW_DATA: '',
  /*
   * Reports dashboard (admin, supervisor, report manager). Scope comes from the access token;
   * query params only filter: provinceIds, siteIds, coachIds, gender, pathway, dateFrom, dateTo.
   */
  /** GET — province lock and coach options for the filter bar. */
  REPORT_FILTERS: 'supervisor-dashboard/filters',
  /** GET — output indicator topics. */
  REPORT_OUTPUT: 'supervisor-dashboard/output-overview',
  /** GET — cumulative outcome indicator topics. */
  REPORT_OUTCOME: 'supervisor-dashboard/outcome-cumulative',
  /** GET — graduation criteria dashboard. */
  REPORT_GRADUATION: 'supervisor-dashboard/graduation-overview',
  /** GET — participant table (?search=&page=&limit=&all=); append /:id for one participant. */
  REPORT_PARTICIPANTS: 'supervisor-dashboard/participants',
} as const;
