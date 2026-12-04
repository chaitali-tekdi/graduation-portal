import { isIneligibleParticipant } from '../lcData';

jest.mock('../../../../services/usersService', () => ({ getUsersList: jest.fn() }));
jest.mock('../../../../services/assignUsersService', () => ({
  getMappedParticipantsForLC: jest.fn(),
  getParticipants: jest.fn(),
  getMappedLCsForSupervisor: jest.fn(),
}));
jest.mock('../../../../services/api', () => ({ __esModule: true, default: { post: jest.fn() } }));

describe('isIneligibleParticipant', () => {
  it.each(['DEACTIVATED', 'Inactive', 'not eligible', 'NOT-ELIGIBLE', 'ineligible'])('excludes status %s', (status) => {
    expect(isIneligibleParticipant({ status })).toBe(true);
  });
  it.each(['INACTIVE', 'DEACTIVATED'])('excludes account status %s', (s) => {
    expect(isIneligibleParticipant({ status: 'ACTIVE', userDetails: { status: s } })).toBe(true);
  });
  it.each(['ACTIVE', 'DROPPED_OUT', 'ENROLLED', undefined])('keeps status %s', (status) => {
    expect(isIneligibleParticipant({ status })).toBe(false);
  });
});

describe('loadLinkageChampions', () => {
  const { getUsersList } = require('../../../../services/usersService');
  const { getParticipants } = require('../../../../services/assignUsersService');
  const api = require('../../../../services/api').default;
  const { loadLinkageChampions, invalidateLinkageChampions } = require('../lcData');

  beforeEach(() => {
    invalidateLinkageChampions();
    jest.clearAllMocks();
  });

  it('reads every coach page, keeps eligible participants and drops inactive accounts', async () => {
    const page = (n: number, start: number) => ({
      result: { total: 150, data: Array.from({ length: n }, (_, i) => ({ id: `lc${start + i}`, name: `LC ${start + i}` })) },
    });
    getUsersList.mockResolvedValueOnce(page(100, 0)).mockResolvedValueOnce(page(50, 100));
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
                { userId: 'p3', name: 'C', status: 'ACTIVE' },
                { userId: 'p4', name: 'D', status: 'REASSIGNED' },
              ]
            : [],
        })) : [],
      },
    }));
    api.post.mockResolvedValue({ data: { result: { data: [{ id: 'p3', status: 'INACTIVE' }] } } });

    const lcs = await loadLinkageChampions('prog');
    expect(lcs).toHaveLength(150);
    const lc0 = lcs.find((l: any) => l.id === 'lc0');
    expect(lc0.participants.map((p: any) => p.userId)).toEqual(['p1']);
    expect(lc0.count).toBe(1);
  });
});
