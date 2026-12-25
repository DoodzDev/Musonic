/**
 * @file downloadAccounts.test.ts
 * @description Downloads kept apart per account: each finds its own again, and none is lost.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import {accountKey, allTracks, filePrefix, savedByAnother, switchAccount, type AccountDownloads} from '../../src/store/downloadAccounts';

const alice = accountKey({url: 'https://music.example/', username: 'Alice'});
const bob = accountKey({url: 'https://music.example', username: 'bob'});
const away = accountKey({url: 'https://other.example', username: 'alice'});
type T = {path: string};
const empty: AccountDownloads<T> = {owner: null, downloads: {}, others: {}};

it('recognises an account whatever its case and final slash', () => {
  expect(alice).toBe(accountKey({url: 'https://MUSIC.example', username: ' alice '}));
  expect(filePrefix(alice)).not.toBe(filePrefix(away));
});

it('gives each account its own tracks, found again when it comes back', () => {
  let s = switchAccount(empty, alice, [alice]);
  s = {...s, downloads: {a: {path: '/a'}}};
  s = switchAccount(s, bob, [alice, bob]);
  expect(s.downloads).toEqual({});
  s = {...s, downloads: {b: {path: '/b'}}};
  // Alice logged out: her account is not on the phone any more, her tracks are.
  s = switchAccount(s, alice, [alice]);
  expect(s.downloads).toEqual({a: {path: '/a'}});
  expect(allTracks(s)).toHaveLength(2);
  expect(switchAccount(s, alice, [alice])).toBe(s);
});

it('leaves the tracks saved before accounts to every account already there', () => {
  const old = {...empty, downloads: {a: {path: '/a'}}};
  let s = switchAccount(old, bob, [alice, bob]);
  expect(s.downloads).toEqual({a: {path: '/a'}});
  expect(s.others[alice]).toEqual({a: {path: '/a'}});
  // An account added later starts with nothing.
  s = switchAccount(s, away, [alice, bob, away]);
  expect(s.downloads).toEqual({});
});

it('reuses a file only between accounts of the same server', () => {
  const s: AccountDownloads<T> = {owner: bob, downloads: {}, others: {[alice]: {a: {path: '/a'}}}};
  expect(savedByAnother(s, bob, 'a')).toEqual({path: '/a'});
  expect(savedByAnother({...s, owner: away}, away, 'a')).toBeUndefined();
});
