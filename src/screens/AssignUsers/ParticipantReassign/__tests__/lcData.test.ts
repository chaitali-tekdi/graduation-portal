import { isIneligibleParticipant } from '../lcData';

jest.mock('../../../../services/usersService', () => ({ getUsersList: jest.fn() }));
jest.mock('../../../../services/assignUsersService', () => ({
  getMappedParticipantsForLC: jest.fn(),
  getParticipants: jest.fn(),
  getMappedLCsForSupervisor: jest.fn(),
}));

describe('isIneligibleParticipant', () => {
  it.each(['DEACTIVATED', 'Inactive', 'not eligible', 'NOT-ELIGIBLE', 'ineligible'])('excludes status %s', (status) => {
    expect(isIneligibleParticipant({ status })).toBe(true);
  });
  it.each(['INACTIVE', 'DEACTIVATED'])('excludes account status %s', (s) => {
    expect(isIneligibleParticipant({ status: 'ACTIVE', userDetails: { status: s } })).toBe(true);
  });
  it.each(['DROPPED_OUT', 'Dropout'])('excludes status %s', (status) => {
    expect(isIneligibleParticipant({ status })).toBe(true);
  });
  it.each(['ACTIVE', 'ENROLLED', undefined])('keeps status %s', (status) => {
    expect(isIneligibleParticipant({ status })).toBe(false);
  });
});

describe('loadLinkageChampions', () => {
  const { getUsersList } = require('../../../../services/usersService');
  const { getParticipants } = require('../../../../services/assignUsersService');
  const { loadLinkageChampions, invalidateLinkageChampions } = require('../lcData');

  beforeEach(() => {
    invalidateLinkageChampions();
    jest.clearAllMocks();
  });

  it('reads every coach page, keeps eligible participants, drops excluded statuses, and makes no per-status account lookups', async () => {
    const page = (n: number, start: number) => ({
      result: { total: 150, data: Array.from({ length: n }, (_, i) => ({ id: `lc${start + i}`, name: `LC ${start + i}` })) },
    });
    getUsersList.mockImplementation(async (p: any) =>
      p.page === 1
        ? page(100, 0)
        : page(50, 100)
    );
    getParticipants.mockImplementation(async (_p: string, { userIds, page: pg }: any) => ({
      result: {
        total: userIds.length,
        data: pg === 1 ? userIds.slice(0, 100).map((id: string) => ({
          userId: id,
          overview: { assigned: 3 },
          entities: id === 'lc0'
            ? [
                { userId: 'p1', name: 'A', status: 'ACTIVE' },
                { userId: 'p2', name: 'B', status: 'NOT_ELIGIBLE' },
                { userId: 'p3', name: 'C', status: 'DROPPED_OUT' },
                { userId: 'p4', name: 'D', status: 'REASSIGNED' },
              ]
            : [],
        })) : [],
      },
    }));

    const lcs = await loadLinkageChampions('prog');
    expect(lcs).toHaveLength(150);
    const lc0 = lcs.find((l: any) => l.id === 'lc0');
    expect(lc0.participants.map((p: any) => p.userId)).toEqual(['p1']);
    expect(lc0.count).toBe(1);
    // only the coach pages are requested: no account search for excluded statuses
    expect(getUsersList.mock.calls.every(([p]: any[]) => !p.status && p.type === 'org_admin')).toBe(true);
  });
});

describe('fetchLcParticipants', () => {
  const { getMappedParticipantsForLC } = require('../../../../services/assignUsersService');
  const { fetchLcParticipants } = require('../lcData');
  const rows = [
    { userId: 'a', status: 'ONBOARDED', userDetails: { status: 'ACTIVE' } },
    { userId: 'b', status: 'ONBOARDED', userDetails: { status: 'INACTIVE' } },
    { userId: 'c', status: 'REASSIGNED' },
  ];
  beforeEach(() => getMappedParticipantsForLC.mockResolvedValue({ total: 3, result: { data: rows } }));

  it('drops REASSIGNED and deactivated accounts by default', async () => {
    expect((await fetchLcParticipants('prog', 'lc')).map((r: any) => r.userId)).toEqual(['a']);
  });
  it('keeps deactivated accounts (for their details) when asked, still dropping REASSIGNED', async () => {
    expect((await fetchLcParticipants('prog', 'lc', true)).map((r: any) => r.userId)).toEqual(['a', 'b']);
  });
});

describe('every ineligible status disappears from both LC data paths', () => {
  const { getUsersList } = require('../../../../services/usersService');
  const { getParticipants, getMappedParticipantsForLC } = require('../../../../services/assignUsersService');
  const { loadLinkageChampions, invalidateLinkageChampions, fetchLcParticipants } = require('../lcData');
  const entityStatuses = ['Dropout', 'Dropped Out', 'DROPPED_OUT', 'Deactivated', 'DEACTIVATED', 'Inactive', 'INACTIVE', 'Not Eligible', 'NOT_ELIGIBLE'];
  const accountStatuses = ['INACTIVE', 'Inactive', 'Deactivated', 'DEACTIVATED'];

  it('bulk LC load: only the eligible participant stays, and the count matches', async () => {
    invalidateLinkageChampions();
    getUsersList.mockResolvedValue({ result: { total: 1, data: [{ id: 'lc1', name: 'Coach A' }] } });
    getParticipants.mockResolvedValue({
      result: {
        total: 1,
        data: [{
          userId: 'lc1',
          overview: { assigned: 11 },
          entities: [
            { userId: 'ok', name: 'Eligible', status: 'ONBOARDED' },
            ...entityStatuses.map((status, i) => ({ userId: `x${i}`, name: status, status })),
          ],
        }],
      },
    });
    const [lc] = await loadLinkageChampions('prog');
    expect(lc.participants.map((p: any) => p.userId)).toEqual(['ok']);
    expect(lc.count).toBe(1);
  });

  it('per-LC load: ineligible entity statuses and deactivated accounts are removed', async () => {
    getMappedParticipantsForLC.mockResolvedValue({
      total: 20,
      result: {
        data: [
          { userId: 'ok', status: 'ONBOARDED', userDetails: { status: 'ACTIVE' } },
          ...entityStatuses.map((status, i) => ({ userId: `x${i}`, status, userDetails: { status: 'ACTIVE' } })),
          ...accountStatuses.map((s, i) => ({ userId: `a${i}`, status: 'ONBOARDED', userDetails: { status: s } })),
        ],
      },
    });
    expect((await fetchLcParticipants('prog', 'lc1')).map((r: any) => r.userId)).toEqual(['ok']);
  });
});

describe('isIneligibleParticipant: pending dropout', () => {
  it('excludes a participant with a pending dropout request, not one whose request was decided', () => {
    expect(isIneligibleParticipant({ status: 'ONBOARDED', pendingChangeRequest: [{ action: 'PROGRAM_USER_DROPPING_OUT', status: 'PENDING' }] })).toBe(true);
    expect(isIneligibleParticipant({ status: 'ONBOARDED', pendingChangeRequest: [{ action: 'PROGRAM_USER_DROPPING_OUT', status: 'REJECTED' }] })).toBe(false);
    expect(isIneligibleParticipant({ status: 'ONBOARDED', pendingChangeRequest: [{ action: 'USER_PROJECT_TEMPLATE_CHANGE', status: 'PENDING' }] })).toBe(false);
  });
});

describe('isIneligibleParticipant: pending dropout', () => {
  it('excludes a participant with a pending dropout request, not one whose request was decided', () => {
    expect(isIneligibleParticipant({ status: 'ONBOARDED', pendingChangeRequest: [{ action: 'PROGRAM_USER_DROPPING_OUT', status: 'PENDING' }] })).toBe(true);
    expect(isIneligibleParticipant({ status: 'ONBOARDED', pendingChangeRequest: [{ action: 'PROGRAM_USER_DROPPING_OUT', status: 'REJECTED' }] })).toBe(false);
    expect(isIneligibleParticipant({ status: 'ONBOARDED', pendingChangeRequest: [{ action: 'USER_PROJECT_TEMPLATE_CHANGE', status: 'PENDING' }] })).toBe(false);
  });
});
