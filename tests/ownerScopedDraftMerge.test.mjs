import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeDraftsForCurrentOwner } from '../src/ownerScopedDraftMerge.ts';

test('does not merge account A drafts after the active owner changes to B', () => {
  const previous = [{ id: 'b-local', updatedAt: '2026-12-25T10:00:00.000Z' }];
  const remoteA = [{ id: 'a-cloud', updatedAt: '2026-12-25T11:00:00.000Z' }];
  const result = mergeDraftsForCurrentOwner('account-A', () => 'account-B', previous, remoteA);
  assert.strictEqual(result, previous);
});

test('rechecks ownership when React executes a queued state updater', () => {
  let activeOwner = 'account-A';
  const previous = [{ id: 'b-local', updatedAt: '2026-12-25T10:00:00.000Z' }];
  const remoteA = [{ id: 'a-cloud', updatedAt: '2026-12-25T11:00:00.000Z' }];
  const queuedUpdater = (state) => mergeDraftsForCurrentOwner(
    'account-A',
    () => activeOwner,
    state,
    remoteA,
  );

  activeOwner = 'account-B';
  assert.strictEqual(queuedUpdater(previous), previous);
});

test('merges only while the expected owner is still active and keeps the newest draft', () => {
  const previous = [
    { id: 'same', updatedAt: '2026-12-25T10:00:00.000Z', title: 'local-old' },
    { id: 'local-only', updatedAt: '2026-12-25T09:00:00.000Z' },
  ];
  const remote = [
    { id: 'same', updatedAt: '2026-12-25T11:00:00.000Z', title: 'cloud-new' },
    { id: 'remote-only', updatedAt: '2026-12-25T08:00:00.000Z' },
  ];
  const result = mergeDraftsForCurrentOwner('account-A', () => 'account-A', previous, remote);
  assert.equal(result.length, 3);
  assert.equal(result.find((draft) => draft.id === 'same').title, 'cloud-new');
  assert.deepEqual(result.map((draft) => draft.id), ['same', 'local-only', 'remote-only']);
});
