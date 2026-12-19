/**
 * @file scrobbleQueue.test.ts
 * @description Unit tests for the plays waiting to be sent (ISS-050): offline
 *   plays are sent later with their time and in order, a failed send keeps
 *   everything, nothing is sent twice, the queue keeps the last 500 plays,
 *   and an account never sends another account's plays.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
const mockSaved = new Map<string, string>();

jest.mock('../../src/store/storage', () => ({
  storage: {
    getString: (k: string) => mockSaved.get(k),
    set: (k: string, v: string) => mockSaved.set(k, v),
    delete: (k: string) => mockSaved.delete(k),
  },
}));
jest.mock('../../src/store/settingsStore', () => ({
  useSettingsStore: {getState: () => ({activeServerId: 'a1'})},
}));
jest.mock('../../src/api/client', () => {
  class SubsonicError extends Error {
    code?: number;
    constructor(message: string, code?: number) {
      super(message);
      this.code = code;
    }
  }
  return {SubsonicError, subsonicGet: jest.fn()};
});

import {localTimeZone} from '@musonic/core/stats';
import {
  enqueuePlay,
  flushPlays,
  MAX_QUEUED_PLAYS,
  queuedPlays,
  recordPlay,
  type QueuedPlay,
} from '../../src/services/scrobbleQueue';
import {SubsonicError, subsonicGet} from '../../src/api/client';

beforeEach(() => mockSaved.clear());

describe('scrobble queue', () => {
  it('sends plays made offline later, in order and with their time', async () => {
    enqueuePlay('a1', {id: 's1', time: 1000});
    enqueuePlay('a1', {id: 's2', time: 2000});
    const send = jest.fn(async (_plays: QueuedPlay[]) => {});
    await flushPlays('a1', send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith([
      {id: 's1', time: 1000},
      {id: 's2', time: 2000},
    ]);
    expect(queuedPlays('a1')).toEqual([]);
  });

  it('sends each play with the zone it was heard in (ADR-038)', async () => {
    enqueuePlay('a1', {id: 's1', time: 1000, tz: 'Asia/Tokyo'});
    enqueuePlay('a1', {id: 's0', time: 1500});
    recordPlay('s2', 2000);
    await new Promise<void>(r => setImmediate(() => r()));
    expect(subsonicGet).toHaveBeenCalledWith('scrobble.view', {
      id: ['s1', 's0', 's2'],
      time: [1000, 1500, 2000],
      tz: ['Asia/Tokyo', '', localTimeZone()],
      submission: true,
    });
  });

  it('keeps every play when the send fails', async () => {
    enqueuePlay('a1', {id: 's1', time: 1000});
    enqueuePlay('a1', {id: 's2', time: 2000});
    await flushPlays('a1', async () => {
      throw new TypeError('Network request failed');
    });
    expect(queuedPlays('a1')).toHaveLength(2);
  });

  it('never sends a play twice', async () => {
    enqueuePlay('a1', {id: 's1', time: 1000});
    const send = jest.fn(async (_plays: QueuedPlay[]) => {});
    await flushPlays('a1', send);
    await flushPlays('a1', send);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('sends by batches of 50', async () => {
    for (let i = 0; i < 120; i++) enqueuePlay('a1', {id: `s${i}`, time: i});
    const send = jest.fn(async (_plays: QueuedPlay[]) => {});
    await flushPlays('a1', send);
    expect(send.mock.calls.map(([plays]) => plays.length)).toEqual([50, 50, 20]);
    expect(queuedPlays('a1')).toEqual([]);
  });

  it('keeps only the last 500 plays', () => {
    for (let i = 0; i < 600; i++) enqueuePlay('a1', {id: `s${i}`, time: i});
    const plays = queuedPlays('a1');
    expect(plays).toHaveLength(MAX_QUEUED_PLAYS);
    expect(plays[0]).toEqual({id: 's100', time: 100});
    expect(plays[MAX_QUEUED_PLAYS - 1]).toEqual({id: 's599', time: 599});
  });

  it('never sends another account’s plays', async () => {
    enqueuePlay('a1', {id: 's1', time: 1000});
    enqueuePlay('a2', {id: 'other', time: 1500});
    const send = jest.fn(async (_plays: QueuedPlay[]) => {});
    await flushPlays('a1', send);
    expect(send).toHaveBeenCalledWith([{id: 's1', time: 1000}]);
    expect(queuedPlays('a2')).toEqual([{id: 'other', time: 1500}]);
  });

  it('stops once another account is active', async () => {
    enqueuePlay('a1', {id: 's1', time: 1000});
    const send = jest.fn(async (_plays: QueuedPlay[]) => {});
    await flushPlays('a1', send, () => false);
    expect(send).not.toHaveBeenCalled();
    expect(queuedPlays('a1')).toHaveLength(1);
  });

  it('keeps a play saved during the send', async () => {
    enqueuePlay('a1', {id: 's1', time: 1000});
    const send = jest.fn(async (_plays: QueuedPlay[]) => {
      if (send.mock.calls.length === 1) enqueuePlay('a1', {id: 's2', time: 2000});
    });
    await flushPlays('a1', send);
    // The new play went out in a second batch of the same flush.
    expect(send.mock.calls.map(([plays]) => plays.map(p => p.id))).toEqual([['s1'], ['s2']]);
    expect(queuedPlays('a1')).toEqual([]);
  });

  it('drops only the songs the server no longer has', async () => {
    enqueuePlay('a1', {id: 'gone', time: 1000});
    enqueuePlay('a1', {id: 's2', time: 2000});
    const sent: string[] = [];
    await flushPlays('a1', async plays => {
      if (plays.some(p => p.id === 'gone')) throw new SubsonicError('Song not found', 70);
      sent.push(...plays.map(p => p.id));
    });
    expect(sent).toEqual(['s2']);
    expect(queuedPlays('a1')).toEqual([]);
  });

  it('keeps everything when the server refuses the account', async () => {
    enqueuePlay('a1', {id: 's1', time: 1000});
    await flushPlays('a1', async () => {
      throw new SubsonicError('Wrong username or password', 40);
    });
    expect(queuedPlays('a1')).toHaveLength(1);
  });
});
