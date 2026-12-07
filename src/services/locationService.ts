import api from './api';
import { API_ENDPOINTS } from './apiEndpoints';
import { getUsersList } from './usersService';
import offlineStorage from './offlineStorage';
import { STORAGE_KEYS } from '@constants/STORAGE_KEYS';

/**
 * Province & Site management (admin).
 *
 * Reuses the existing entity-management APIs - no new endpoints:
 *  - POST entities/find           -> list provinces / sites
 *  - GET  entities/details/:id    -> view one
 *  - POST entities/add            -> create (a site is linked via `parentEntityId`)
 *  - POST entities/update/:id     -> edit
 *  - POST admin/deleteEntity/:id  -> delete
 * (find / add / update / delete need the internal-access-token)
 *
 * Data model (Mongo `entities`): provinces and sites are entities with entityType
 * 'province' / 'site'. A site is linked to its province by the province's `groups.site`.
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

export interface LocationDetails {
  id: string;
  name: string;
  code: string;
  description: string;
  address: string;
  status: LocationStatus;
  /** Sites only: parent province */
  provinceId: string;
  provinceName: string;
  /** Provinces only */
  totalSites: number;
}

const FIND_PAGE_SIZE = 100; // the entity API caps `limit` at 100

// Same pattern as bracReportingService: these entity endpoints are guarded by the internal access token.
const internalHeaders = () => ({
  // @ts-ignore - process.env is injected by webpack DefinePlugin on web
  'internal-access-token': process.env.INTERNAL_ACCESS_TOKEN || '',
});

const normalizeStatus = (value?: string): LocationStatus =>
  String(value || 'ACTIVE').toUpperCase() === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE';

const isNotFound = (error: any) => error?.statusCode === 404 || error?.response?.status === 404;

/** Fetch every entity of a type via entities/find (paged). 404 (nothing found) means an empty list. */
const findAllEntities = async (entityType: 'province' | 'site', projection: string[]): Promise<any[]> => {
  const userData = await offlineStorage.read<any>(STORAGE_KEYS.AUTH_USER);
  const tenantId = userData?.tenant_code || '';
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
    } catch (error) {
      if (isNotFound(error)) break;
      throw error;
    }
  }
  return all;
};

const PROVINCE_FIELDS = [
  'metaInformation.name',
  'metaInformation.externalId',
  'metaInformation.description',
  'metaInformation.status',
  'groups.site',
];
const SITE_FIELDS = [
  'metaInformation.name',
  'metaInformation.externalId',
  'metaInformation.address',
  'metaInformation.status',
];

/** Load provinces and sites for the admin tables. A site's province comes from each province's `groups.site`. */
export const getLocations = async (): Promise<{ provinces: ProvinceRow[]; sites: SiteRow[] }> => {
  const [provinceDocs, siteDocs] = await Promise.all([
    findAllEntities('province', PROVINCE_FIELDS),
    findAllEntities('site', SITE_FIELDS),
  ]);

  const provinceBySiteId = new Map<string, { id: string; name: string }>();
  provinceDocs.forEach(province =>
    (province.groups?.site || []).forEach((siteId: string) =>
      provinceBySiteId.set(String(siteId), { id: String(province._id), name: province.metaInformation?.name || '' }),
    ),
  );

  const provinces: ProvinceRow[] = provinceDocs
    .map(doc => ({
      id: String(doc._id),
      name: doc.metaInformation?.name || '',
      code: doc.metaInformation?.externalId || '',
      description: doc.metaInformation?.description || '',
      status: normalizeStatus(doc.metaInformation?.status),
      totalSites: Array.isArray(doc.groups?.site) ? doc.groups.site.length : 0,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const sites: SiteRow[] = siteDocs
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

  return { provinces, sites };
};

export const DUPLICATE_CODE_ERROR = 'DUPLICATE_CODE';
const DUPLICATE_CODE_MESSAGE = 'This code is already in use. Please choose a different code.';

/**
 * Turn a duplicate-code failure (HTTP 409, or a raw MongoDB E11000 message) into a readable
 * error tagged `code = DUPLICATE_CODE` so the form can show it under the Code field.
 */
const toFriendlyError = (error: any) => {
  const message = String(error?.message || '');
  const isRawDuplicate = /E11000|duplicate key/i.test(message);
  if (error?.statusCode === 409 || isRawDuplicate) {
    const friendly: any = new Error(isRawDuplicate ? DUPLICATE_CODE_MESSAGE : message || DUPLICATE_CODE_MESSAGE);
    friendly.code = DUPLICATE_CODE_ERROR;
    return friendly;
  }
  return error;
};

/** Create a province. The code becomes the entity externalId (unique per tenant). */
export const createProvince = async (input: CreateProvinceInput) => {
  try {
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
  } catch (error) {
    throw toFriendlyError(error);
  }
};

/** Create a site and link it to its province (the backend links via `parentEntityId`). */
export const createSite = async (input: CreateSiteInput) => {
  try {
    const response = await api.post(
      `${API_ENDPOINTS.ENTITY_ADD}?type=site&parentEntityId=${encodeURIComponent(input.provinceId)}`,
      {
        externalId: input.code.trim(),
        name: input.name.trim(),
        status: input.status,
        address: input.address?.trim() || '',
      },
      { headers: internalHeaders() },
    );
    return response.data;
  } catch (error) {
    throw toFriendlyError(error);
  }
};

/** Full details of one province / site. */
export const getLocationDetails = async (id: string): Promise<LocationDetails> => {
  const response = await api.get(API_ENDPOINTS.GET_ENTITY_DETAILS(id));
  const doc = response.data?.result?.[0];
  if (!doc) throw new Error('Not found');
  const parent = doc.parentInformation?.province?.[0];
  return {
    id: String(doc._id),
    name: doc.metaInformation?.name || '',
    code: doc.metaInformation?.externalId || '',
    description: doc.metaInformation?.description || '',
    address: doc.metaInformation?.address || '',
    status: normalizeStatus(doc.metaInformation?.status),
    provinceId: parent?._id ? String(parent._id) : '',
    provinceName: parent?.name || '',
    totalSites: Array.isArray(doc.groups?.site) ? doc.groups.site.length : 0,
  };
};

/** Edit a province. The code (externalId) is not editable. */
export const updateProvince = async (id: string, input: { name: string; description?: string }) => {
  const response = await api.post(
    API_ENDPOINTS.ENTITY_UPDATE(id),
    {
      'metaInformation.name': input.name.trim(),
      'metaInformation.description': input.description?.trim() || '',
    },
    { headers: internalHeaders() },
  );
  return response.data;
};

/** Edit a site. The code (externalId) and parent province are not editable. */
export const updateSite = async (id: string, input: { name: string; status: LocationStatus; address?: string }) => {
  const response = await api.post(
    API_ENDPOINTS.ENTITY_UPDATE(id),
    {
      'metaInformation.name': input.name.trim(),
      'metaInformation.status': input.status,
      'metaInformation.address': input.address?.trim() || '',
    },
    { headers: internalHeaders() },
  );
  return response.data;
};

/** How many users are assigned to a province / site (existing user search filtered by meta). */
export const getAssignedUserCount = async (kind: 'province' | 'site', id: string): Promise<number> => {
  const response = await getUsersList({ type: 'all', limit: 1, [kind]: id });
  return response.result?.count ?? response.result?.total ?? response.result?.data?.length ?? 0;
};

/** Delete a single province / site (existing admin/deleteEntity API; it does not cascade). */
export const deleteLocation = async (id: string) => {
  const response = await api.post(API_ENDPOINTS.ENTITY_DELETE(id), {}, { headers: internalHeaders() });
  // The entity service reports a failed delete as HTTP 200 with success: false
  if (response.data?.success === false || (response.data?.status && response.data.status >= 400)) {
    throw new Error(response.data?.message || 'Could not delete');
  }
  return response.data;
};
