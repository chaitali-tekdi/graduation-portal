import axios, { AxiosInstance } from 'axios';
import { getToken } from '../api';
import { refreshToken } from '../authenticationService';
import offlineStorage from '../offlineStorage';
import { STORAGE_KEYS } from '@constants/STORAGE_KEYS';
import { isAndroid } from '@utils/platform';
import logger from '@utils/logger';
import { BRAC_REPORTING_ENDPOINTS } from './bracReportingEndpoints';
import type { LcDashboardOverviewResponse } from '../../screens/LcDashboard/utils/reportingMetrics';
import type { ParticipantOutcomesResponse } from '../../screens/LcDashboard/utils/outcomesTypes';
import type {
  GraduationOverviewResponse,
  GraduationReadinessResponse,
} from '../../screens/LcDashboard/utils/graduationTypes';
import type {
  FilterOptions,
  GraduationReport,
  ParticipantDetailReport,
  ParticipantPage,
  ReportFilters,
  TopicReport,
} from '../../screens/ParticipantsReport/types';

// Type declaration for process.env (injected by webpack DefinePlugin on web, available in React Native)
declare const process: {
  env: Record<string, string | undefined>;
};

const getReportingBaseUrl = (): string => {
  // @ts-ignore - process.env is injected by webpack DefinePlugin on web
  const base = (process.env.BRAC_REPORTING_API_BASE_URL || '').trim();
  return base.replace(/\/$/, '');
};

let pendingRefresh: Promise<unknown> | null = null;

const createReportingClient = (): AxiosInstance => {
  const client = axios.create({
    timeout: 60000,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/plain, */*',
      // @ts-ignore - process.env is injected by webpack DefinePlugin on web
      'internal-access-token': process.env.INTERNAL_ACCESS_TOKEN || '',
      // @ts-ignore - process.env is injected by webpack DefinePlugin on web
      ...(!isAndroid ? {} : { origin: process.env.ORIGIN || '' }),
    },
  });

  client.interceptors.request.use(async config => {
    const baseURL = getReportingBaseUrl();
    if (!baseURL) {
      throw new Error(
        'BRAC_REPORTING_API_BASE_URL is not configured. Add it to your .env file.',
      );
    }
    config.baseURL = baseURL;

    const token = await getToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  });

  // Expired access token: refresh once and replay the request. Concurrent failures share one refresh.
  client.interceptors.response.use(undefined, async error => {
    const request = error.config;
    if (error.response?.status !== 401 || !request || request.isRetry) {
      throw error;
    }
    const storedRefreshToken = await offlineStorage.read<string>(
      STORAGE_KEYS.AUTH_REFRESH_TOKEN,
    );
    if (!storedRefreshToken) {
      throw error;
    }
    pendingRefresh =
      pendingRefresh ||
      refreshToken(storedRefreshToken).finally(() => {
        pendingRefresh = null;
      });
    await pendingRefresh;
    request.isRetry = true;
    return client(request);
  });

  return client;
};

const reportingClient = createReportingClient();

export const fetchLcDashboardOverview = async (
  coachId: string | number,
): Promise<LcDashboardOverviewResponse> => {
  const response = await reportingClient.get(BRAC_REPORTING_ENDPOINTS.OVERVIEW, {
    params: { coachId },
  });
  return response.data;
};

export const fetchParticipantOutcomes = async (
  participantId: string | number,
): Promise<ParticipantOutcomesResponse> => {
  const response = await reportingClient.get(BRAC_REPORTING_ENDPOINTS.OUTCOMES, {
    params: { participantId },
  });
  return response.data;
};

export const fetchGraduationOverview = async (
  coachId: string | number,
): Promise<GraduationOverviewResponse> => {
  const response = await reportingClient.get(BRAC_REPORTING_ENDPOINTS.GRADUATION_OVERVIEW, {
    params: { coachId },
  });
  return response.data;
};

export const fetchGraduationReadiness = async (
  participantId: string | number,
): Promise<GraduationReadinessResponse> => {
  const response = await reportingClient.get(BRAC_REPORTING_ENDPOINTS.GRADUATION_READINESS, {
    params: { participantId },
  });
  return response.data;
};

export const deleteAllBracReportingRawData = async (): Promise<unknown> => {
  const path = BRAC_REPORTING_ENDPOINTS.DELETE_RAW_DATA || '/';
  const response = await reportingClient.delete(path);
  return response.data;
};

export const getBracReportingBaseUrl = getReportingBaseUrl;

export const logReportingConfig = (): void => {
  const base = getReportingBaseUrl();
  if (!base) {
    logger.warn('BRAC reporting API base URL is empty');
  }
};

const toReportParams = (filters: ReportFilters) => ({
  provinceIds: filters.provinceId || undefined,
  siteIds: filters.siteId || undefined,
  coachIds: filters.coachId || undefined,
  gender: filters.gender || undefined,
  pathway: filters.pathway || undefined,
  dateFrom: filters.dateFrom || undefined,
  dateTo: filters.dateTo || undefined,
});

const getReport = async <T>(path: string, params: object): Promise<T> => {
  const response = await reportingClient.get(path, { params });
  return response.data.data;
};

export const fetchReportFilterOptions = (filters: ReportFilters) =>
  getReport<FilterOptions>(BRAC_REPORTING_ENDPOINTS.REPORT_FILTERS, {
    provinceIds: filters.provinceId || undefined,
    siteIds: filters.siteId || undefined,
  });

export const fetchOutputReport = (filters: ReportFilters) =>
  getReport<TopicReport>(BRAC_REPORTING_ENDPOINTS.REPORT_OUTPUT, toReportParams(filters));

export const fetchOutcomeReport = (filters: ReportFilters) =>
  getReport<TopicReport>(BRAC_REPORTING_ENDPOINTS.REPORT_OUTCOME, toReportParams(filters));

export const fetchGraduationReport = (filters: ReportFilters) =>
  getReport<GraduationReport>(
    BRAC_REPORTING_ENDPOINTS.REPORT_GRADUATION,
    toReportParams(filters),
  );

export const fetchReportParticipants = (
  filters: ReportFilters,
  options: { search?: string; page?: number; limit?: number; all?: boolean },
) =>
  getReport<ParticipantPage>(BRAC_REPORTING_ENDPOINTS.REPORT_PARTICIPANTS, {
    ...toReportParams(filters),
    ...options,
    search: options.search || undefined,
  });

export const fetchReportParticipant = (participantId: string) =>
  getReport<ParticipantDetailReport>(
    `${BRAC_REPORTING_ENDPOINTS.REPORT_PARTICIPANTS}/${encodeURIComponent(participantId)}`,
    {},
  );
