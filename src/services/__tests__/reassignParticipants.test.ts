/**
 * Contract of reassignParticipants with the utility service (POST /brac-utility/v1/reassignment/start):
 * request body shape and how a 200 / 202 answer is turned into a result.
 */
import api from '../api';
import { reassignParticipants } from '../assignUsersService';
import { API_ENDPOINTS } from '../apiEndpoints';

jest.mock('../api', () => ({ __esModule: true, default: { post: jest.fn(), get: jest.fn() } }));

const post = api.post as jest.Mock;
const row = (participantId: string, status: string, error: string | null = null) => ({ participantId, status, error });

beforeEach(() => post.mockReset());

describe('reassignParticipants', () => {
  it('sends one batch with a common sourceLcId at the top level', async () => {
    post.mockResolvedValue({ data: { result: { batchId: 'b', total: 2, succeeded: 2, failed: 0, participants: [] } } });
    await reassignParticipants({
      targetLcId: '9',
      reason: 'coaching_fit',
      participants: [{ participantId: '1', sourceLcId: '5' }, { participantId: '2', sourceLcId: '5' }],
    });
    expect(post).toHaveBeenCalledWith(API_ENDPOINTS.REASSIGN_PARTICIPANTS, {
      sourceLcId: '5',
      targetLcId: '9',
      reason: 'coaching_fit',
      participants: [{ participantId: '1' }, { participantId: '2' }],
    });
  });

  it('carries each participant\'s own sourceLcId when the sources differ', async () => {
    post.mockResolvedValue({ data: { result: { batchId: 'b', total: 2, succeeded: 2, failed: 0, participants: [] } } });
    await reassignParticipants({
      targetLcId: '9',
      participants: [{ participantId: '1', sourceLcId: '5' }, { participantId: '2', sourceLcId: '6' }],
    });
    const body = post.mock.calls[0][1];
    expect(body.sourceLcId).toBeUndefined();
    expect(body.participants).toEqual([{ participantId: '1', sourceLcId: '5' }, { participantId: '2', sourceLcId: '6' }]);
  });

  it('a 202 (processing) keeps unfinished rows as pending, not failed, and does not throw', async () => {
    post.mockResolvedValue({
      data: {
        result: {
          batchId: 'b',
          status: 'processing',
          participants: [row('1', 'SUCCESS'), row('2', 'INITIATED'), row('3', 'FAILED', 'boom')],
        },
      },
    });
    const res = await reassignParticipants({
      targetLcId: '9',
      participants: ['1', '2', '3'].map((participantId) => ({ participantId, sourceLcId: '5' })),
    });
    expect(res).toMatchObject({ total: 3, succeeded: 1, failed: 1, pending: 1 });
  });

  it('a 202 with nothing finished yet resolves with everything pending (no REASSIGNMENT_FAILED)', async () => {
    post.mockResolvedValue({ data: { result: { batchId: 'b', status: 'processing', participants: [row('1', 'INITIATED')] } } });
    const res = await reassignParticipants({ targetLcId: '9', participants: [{ participantId: '1', sourceLcId: '5' }] });
    expect(res).toMatchObject({ succeeded: 0, failed: 0, pending: 1 });
  });
});
