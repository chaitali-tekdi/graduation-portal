import api from './api';
import { API_ENDPOINTS } from './apiEndpoints';
import offlineStorage from './offlineStorage';
import { STORAGE_KEYS } from '@constants/STORAGE_KEYS';

/**
 * Province & Site management (admin).
 *
 * Reuses the existing entity-management APIs - no new endpoints:
 *  - POST entities/find  -> list provinces / sites (with status, site links)
 *  - POST entities/add   -> create a province / site
 *
 * Data model (Mongo `entities` collection): provinces and sites are entities
 * with entityType 'province' / 'site'. A site is linked to its province by the
 * province's `groups.site` array (ids of its sites).
 */

export type LocationStatus = 'ACTIVE' | 'INACTIVE';

export interface ProvinceRow {
  id: string;
  name: string;
  code: string;
  description: string;
  status: LocationStatus;
  totalSites: number;
}

export interface SiteRow {
  id: string;
  name: string;
  code: string;
  address: string;
  status: LocationStatus;
  provinceId: string;
  provinceName: string;
}

export interface CreateProvinceInput {
  name: string;
  code: string;
  description?: string;
}

export interface CreateSiteInput {
  name: string;
  code: string;
  provinceId: string;
  status: LocationStatus;
  address?: string;
}

const FIND_PAGE_SIZE = 100; // backend caps `limit` at 100

// Same pattern as bracReportingService: entity create/find endpoints are guarded
// by the entity-service internal access token.
const internalHeaders = () => ({
  // @ts-ignore - process.env is injected by webpack DefinePlugin on web
  'internal-access-token': process.env.INTERNAL_ACCESS_TOKEN || '',
});

const getTenantCode = async (): Promise<string> => {
  const userData = await offlineStorage.read<any>(STORAGE_KEYS.AUTH_USER);
  return userData?.tenant_code || '';
};

const normalizeStatus = (value?: string): LocationStatus =>
  String(value || 'ACTIVE').toUpperCase() === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE';

/**
 * Fetch every entity of a type via entities/find (paged, max 100 per call).
 * The backend answers 404 (ENTITY_NOT_FOUND) when nothing matches - treated as empty.
 */
const findAllEntities = async (entityType: 'province' | 'site', projection: string[]): Promise<any[]> => {
  const tenantId = await getTenantCode();
  const all: any[] = [];
  let page = 1;
  let total = Infinity;

  while (all.length < total) {
    try {
      const response = await api.post(
        `${API_ENDPOINTS.ENTITIES_FIND}?page=${page}&limit=${FIND_PAGE_SIZE}`,
        { query: { entityType, tenantId }, projection },
        { headers: internalHeaders() },
      );
      const batch: any[] = response.data?.result || [];
      total = response.data?.count ?? batch.length;
      all.push(...batch);
      if (batch.length < FIND_PAGE_SIZE) break;
      page += 1;
    } catch (error: any) {
      if (error?.statusCode === 404 || error?.response?.status === 404) break;
      throw error;
    }
  }
  return all;
};

const PROVINCE_PROJECTION = [
  'metaInformation.name',
  'metaInformation.externalId',
  'metaInformation.description',
  'metaInformation.status',
  'groups.site',
];
const SITE_PROJECTION = [
  'metaInformation.name',
  'metaInformation.externalId',
  'metaInformation.address',
  'metaInformation.status',
];

export const getProvinceRows = async (): Promise<ProvinceRow[]> => {
  const docs = await findAllEntities('province', PROVINCE_PROJECTION);
  return docs
    .map(doc => ({
      id: String(doc._id),
      name: doc.metaInformation?.name || '',
      code: doc.metaInformation?.externalId || '',
      description: doc.metaInformation?.description || '',
      status: normalizeStatus(doc.metaInformation?.status),
      totalSites: Array.isArray(doc.groups?.site) ? doc.groups.site.length : 0,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
};

export const getSiteRows = async (): Promise<SiteRow[]> => {
  const [siteDocs, provinceDocs] = await Promise.all([
    findAllEntities('site', SITE_PROJECTION),
    findAllEntities('province', PROVINCE_PROJECTION),
  ]);

  // site id -> parent province, built from each province's groups.site
  const provinceBySiteId = new Map<string, { id: string; name: string }>();
  provinceDocs.forEach(province => {
    (province.groups?.site || []).forEach((siteId: string) =>
      provinceBySiteId.set(String(siteId), {
        id: String(province._id),
        name: province.metaInformation?.name || '',
      }),
    );
  });

  return siteDocs
    .map(doc => {
      const province = provinceBySiteId.get(String(doc._id));
      return {
        id: String(doc._id),
        name: doc.metaInformation?.name || '',
        code: doc.metaInformation?.externalId || '',
        address: doc.metaInformation?.address || '',
        status: normalizeStatus(doc.metaInformation?.status),
        provinceId: province?.id || '',
        provinceName: province?.name || '',
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
};

/** Create a province. Code becomes the entity externalId (unique per tenant). */
export const createProvince = async (input: CreateProvinceInput) => {
  const response = await api.post(
    `${API_ENDPOINTS.ENTITY_ADD}?type=province`,
    {
      externalId: input.code.trim(),
      name: input.name.trim(),
      description: input.description?.trim() || '',
      status: 'ACTIVE',
    },
    { headers: internalHeaders() },
  );
  return response.data;
};

/**
 * Create a site and link it to its province.
 * The backend links the child to `parentEntityId` only when a truthy `programId`
 * is also present (entity-management helper.js `add`); the program id is only a
 * trigger there - the global LC program id the app already uses is sent.
 */
export const createSite = async (input: CreateSiteInput) => {
  const params = new URLSearchParams({
    type: 'site',
    parentEntityId: input.provinceId,
    // @ts-ignore - process.env is injected by webpack DefinePlugin on web
    programId: process.env.GLOBAL_LC_PROGRAM_ID || '',
  });
  const response = await api.post(
    `${API_ENDPOINTS.ENTITY_ADD}?${params.toString()}`,
    {
      externalId: input.code.trim(),
      name: input.name.trim(),
      status: input.status,
      address: input.address?.trim() || '',
    },
    { headers: internalHeaders() },
  );
  return response.data;
};
