import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  MERGEABLE_FIELDS,
  compareHlc,
  deriveSyncTopic,
  formatHlc,
  mergeTaskLww,
  parseHlc,
  type TaskItem,
} from '../../packages/core/src/index.ts';
import {
  EntitlementRequiredError,
  InMemorySyncRepository,
} from '../src/sync-engine.ts';

function makeTask(id: string, hlc: string, overrides: Partial<TaskItem> = {}): TaskItem {
  return {
    id,
    listId: 'list-shared',
    title: `Task ${id}`,
    completed: false,
    completedAt: null,
    starred: false,
    myDayDate: null,
    dueDate: null,
    reminderAt: null,
    recurrence: null,
    note: '',
    steps: [],
    createdAt: '2026-11-23T10:00:00Z',
    updatedAt: '2026-11-23T10:00:00Z',
    deletedAt: null,
    hlc,
    ...overrides,
  };
}

test('self-hosted sync engine merges deltas idempotently and filters by sinceHlc cursor', async () => {
  const repo = new InMemorySyncRepository();
  const h1 = formatHlc(1000, 0, 'dev-a');
  const h2 = formatHlc(2000, 0, 'dev-b');

  const firstPush = await repo.applyAndPullDeltas({
    userId: 'user-1',
    listIds: ['list-shared'],
    clientTasks: [makeTask('t1', h1)],
    sinceHlc: null,
  });

  assert.equal(firstPush.acceptedCount, 1);
  assert.equal(firstPush.serverTasks.length, 1);
  assert.equal(firstPush.cursorHlc, h1);

  const secondPush = await repo.applyAndPullDeltas({
    userId: 'user-2',
    listIds: ['list-shared'],
    clientTasks: [makeTask('t2', h2)],
    sinceHlc: h1,
  });

  assert.equal(secondPush.acceptedCount, 1);
  assert.deepEqual(
    secondPush.serverTasks.map((t) => t.id),
    ['t2'],
  );
  assert.equal(secondPush.cursorHlc, h2);
});

test('cloud entitlement guard blocks sync when user lacks Pro/Lifetime entitlement', async () => {
  const cloudRepo = new InMemorySyncRepository((userId) => userId === 'pro-user');

  await assert.rejects(
    () =>
      cloudRepo.applyAndPullDeltas({
        userId: 'free-user',
        listIds: ['list-shared'],
        clientTasks: [],
      }),
    EntitlementRequiredError,
  );

  const allowed = await cloudRepo.applyAndPullDeltas({
    userId: 'pro-user',
    listIds: ['list-shared'],
    clientTasks: [],
  });
  assert.equal(allowed.acceptedCount, 0);
});

import type { AddressInfo } from 'node:net';
import { loadServerConfig } from '../src/config.ts';
import { createServerApp } from '../src/index.ts';

test('HTTP server exposes GET /api/health and POST /api/v1/sync', async () => {
  const server = createServerApp(loadServerConfig({ PORT: '0' }), new InMemorySyncRepository());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthBody = (await healthRes.json()) as { status: string; service: string };
    assert.equal(healthBody.status, 'ok');
    assert.equal(healthBody.service, 'plinglist-app');

    const h1 = formatHlc(5000, 0, 'http-client');
    const syncRes = await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'user-http',
        listIds: ['list-shared'],
        clientTasks: [makeTask('t-http', h1)],
        sinceHlc: null,
      }),
    });
    assert.equal(syncRes.status, 200);
    const syncBody = (await syncRes.json()) as { acceptedCount: number; cursorHlc: string };
    assert.equal(syncBody.acceptedCount, 1);
    assert.equal(syncBody.cursorHlc, h1);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TaskList } from '../../packages/core/src/index.ts';
import { SqliteSyncRepository } from '../src/sqlite-repo.ts';

function makeList(id: string, hlc: string, overrides: Partial<TaskList> = {}): TaskList {
  return {
    id,
    title: `List ${id}`,
    shared: false,
    inviteToken: null,
    createdAt: '2026-11-23T10:00:00Z',
    updatedAt: '2026-11-23T10:00:00Z',
    deletedAt: null,
    hlc,
    ...overrides,
  };
}

test('SqliteSyncRepository persists lists and tasks in WAL mode across reopen and resolves invites', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plinglist-sqlite-'));
  const dbPath = path.join(tmpDir, 'plinglist.db');
  const h1 = formatHlc(1000, 0, 'dev-a');
  const h2 = formatHlc(2000, 0, 'dev-b');

  try {
    const repo1 = new SqliteSyncRepository(dbPath);
    const sharedList = makeList('list-family', h1, {
      title: 'Familie',
      shared: true,
      inviteToken: 'inv-family-1',
    });
    const pushRes = await repo1.applyAndPullDeltas({
      userId: 'user-a',
      listIds: ['list-family'],
      clientLists: [sharedList],
      clientTasks: [makeTask('t-milk', h2, { listId: 'list-family', title: 'Milch' })],
      sinceHlc: null,
    });
    assert.equal(pushRes.acceptedCount, 2);
    repo1.close();

    const repo2 = new SqliteSyncRepository(dbPath);
    const resolved = await repo2.resolveInviteToken('inv-family-1');
    assert.ok(resolved);
    assert.equal(resolved.title, 'Familie');

    const pullRes = await repo2.applyAndPullDeltas({
      userId: 'user-b',
      inviteTokens: { 'list-family': 'inv-family-1' },
      listIds: ['list-family'],
      clientLists: [],
      clientTasks: [],
      sinceHlc: null,
    });
    assert.equal(pullRes.serverLists?.length, 1);
    assert.equal(pullRes.serverTasks.length, 1);
    assert.equal(pullRes.serverTasks[0].title, 'Milch');
    repo2.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('HTTP server handles CORS OPTIONS preflight, invite join API, and /join/:token redirect', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  const h1 = formatHlc(3000, 0, 'dev-a');
  await repo.applyAndPullDeltas({
    userId: 'user-a',
    listIds: ['list-shared'],
    clientLists: [
      makeList('list-shared', h1, {
        title: 'Einkauf',
        shared: true,
        inviteToken: 'inv-abc',
      }),
    ],
    clientTasks: [],
  });

  const server = createServerApp(
    loadServerConfig({ PORT: '0', PUBLIC_BASE_URL: 'https://plinglist.app' }),
    repo,
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const optRes = await fetch(`${baseUrl}/api/v1/sync`, { method: 'OPTIONS' });
    assert.equal(optRes.status, 204);
    assert.equal(optRes.headers.get('access-control-allow-origin'), '*');

    const joinRes = await fetch(`${baseUrl}/api/v1/invites/inv-abc/join`, { method: 'POST' });
    assert.equal(joinRes.status, 200);
    const joinBody = (await joinRes.json()) as { list: TaskList };
    assert.equal(joinBody.list.id, 'list-shared');

    const missingRes = await fetch(`${baseUrl}/api/v1/invites/unknown/join`, { method: 'POST' });
    assert.equal(missingRes.status, 404);

    const redirectRes = await fetch(`${baseUrl}/join/inv-abc`, { redirect: 'manual' });
    assert.equal(redirectRes.status, 302);
    assert.equal(redirectRes.headers.get('location'), 'https://plinglist.app/?join=inv-abc');
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }
});

test('zero-auth capability isolation blocks cross-workspace access while allowing syncKey pairing and inviteToken guests', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  const h1 = formatHlc(6000, 0, 'owner-1');
  const h2 = formatHlc(7000, 0, 'attacker');

  try {
    await repo.applyAndPullDeltas({
      userId: 'u-alice',
      syncKey: 'pling-alice-key-1111',
      listIds: ['list-private', 'list-shared'],
      clientLists: [
        makeList('list-private', h1, { title: 'Alice Private' }),
        makeList('list-shared', h1, {
          title: 'Shared Groceries',
          shared: true,
          inviteToken: 'inv-groceries-99',
        }),
      ],
      clientTasks: [
        makeTask('t-secret', h1, { listId: 'list-private', title: 'Secret Note' }),
        makeTask('t-oat', h1, { listId: 'list-shared', title: 'Oat Milk' }),
      ],
    });

    // Unauthorized caller guessing the same listId cannot overwrite or pull Alice's private list
    const intruderRes = await repo.applyAndPullDeltas({
      userId: 'u-bob',
      syncKey: 'pling-bob-key-2222',
      listIds: ['list-private'],
      clientLists: [makeList('list-private', h2, { title: 'Hijacked' })],
      clientTasks: [makeTask('t-secret', h2, { listId: 'list-private', title: 'Hijacked Task' })],
    });
    assert.equal(intruderRes.acceptedCount, 0);
    assert.equal(intruderRes.serverLists?.length, 0);
    assert.equal(intruderRes.serverTasks.length, 0);

    // Alice's second device using the same syncKey pulls all owned lists & tasks automatically
    const aliceSecondDevice = await repo.applyAndPullDeltas({
      userId: 'u-alice-phone',
      syncKey: 'pling-alice-key-1111',
      listIds: [],
      clientLists: [],
      clientTasks: [],
    });
    assert.equal(aliceSecondDevice.serverLists?.length, 2);
    assert.equal(aliceSecondDevice.serverTasks.length, 2);
    assert.equal(
      aliceSecondDevice.serverLists?.find((l) => l.id === 'list-private')?.title,
      'Alice Private',
    );

    // Guest with valid inviteToken can sync the shared list without knowing Alice's syncKey
    const guestRes = await repo.applyAndPullDeltas({
      userId: 'u-guest',
      syncKey: 'pling-guest-key-3333',
      inviteTokens: { 'list-shared': 'inv-groceries-99' },
      listIds: ['list-shared'],
      clientLists: [],
      clientTasks: [
        makeTask('t-oat', h2, {
          listId: 'list-shared',
          title: 'Oat Milk',
          completed: true,
        }),
      ],
    });
    assert.equal(guestRes.acceptedCount, 1);
    assert.equal(guestRes.serverTasks.find((t) => t.id === 't-oat')?.completed, true);

    // Owner stops sharing the list; guest must receive list-shared in revokedListIds on next sync
    const h3 = formatHlc(8000, 0, 'owner-1');
    await repo.applyAndPullDeltas({
      userId: 'u-alice',
      syncKey: 'pling-alice-key-1111',
      listIds: ['list-shared'],
      clientLists: [
        makeList('list-shared', h3, {
          title: 'Shared Groceries',
          shared: false,
          inviteToken: null,
        }),
      ],
      clientTasks: [],
    });

    const guestAfterUnshare = await repo.applyAndPullDeltas({
      userId: 'u-guest',
      syncKey: 'pling-guest-key-3333',
      inviteTokens: { 'list-shared': 'inv-groceries-99' },
      listIds: ['list-shared'],
      clientLists: [],
      clientTasks: [],
    });
    assert.deepEqual(guestAfterUnshare.revokedListIds, ['list-shared']);
    assert.equal(guestAfterUnshare.serverLists?.length, 0);
  } finally {
    repo.close();
  }
});

test('cloud webhook activates Stripe/RevenueCat entitlement in SQLite and unblocks enforced sync', async () => {
  let repo!: SqliteSyncRepository;
  repo = new SqliteSyncRepository(':memory:', (callerKey) => repo.hasActiveEntitlement(callerKey));
  const server = createServerApp(
    loadServerConfig({
      PORT: '0',
      CLOUD_EXTENSION_ENABLED: 'true',
      CLOUD_ENFORCE_ENTITLEMENTS: 'true',
      CLOUD_WEBHOOK_SECRET: 'sec-123',
    }),
    repo,
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;
    const h1 = formatHlc(8000, 0, 'pro-dev');

    const blockedRes = await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'u-pro',
        syncKey: 'pling-pro-key-4444',
        listIds: ['list-shared'],
        clientTasks: [makeTask('t-pro', h1)],
      }),
    });
    assert.equal(blockedRes.status, 403);
    const blockedBody = (await blockedRes.json()) as { error: string };
    assert.equal(blockedBody.error, 'PRO_ENTITLEMENT_REQUIRED');

    const unauthorizedHook = await fetch(`${baseUrl}/api/v1/cloud/webhooks/stripe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer wrong-secret' },
      body: JSON.stringify({
        type: 'checkout.session.completed',
        userId: 'pling-pro-key-4444',
        priceTier: 'lifetime',
      }),
    });
    assert.equal(unauthorizedHook.status, 401);

    const webhookRes = await fetch(`${baseUrl}/api/v1/cloud/webhooks/stripe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer sec-123' },
      body: JSON.stringify({
        type: 'checkout.session.completed',
        userId: 'pling-pro-key-4444',
        priceTier: 'lifetime',
      }),
    });
    assert.equal(webhookRes.status, 200);
    const webhookBody = (await webhookRes.json()) as {
      ok: boolean;
      entitlement: { plan: string; userId: string };
    };
    assert.equal(webhookBody.ok, true);
    assert.equal(webhookBody.entitlement.plan, 'pro_lifetime');

    const allowedRes = await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'u-pro',
        syncKey: 'pling-pro-key-4444',
        listIds: ['list-shared'],
        clientTasks: [makeTask('t-pro', h1)],
      }),
    });
    assert.equal(allowedRes.status, 200);
    const allowedBody = (await allowedRes.json()) as { acceptedCount: number };
    assert.equal(allowedBody.acceptedCount, 1);

    const rcRes = await fetch(`${baseUrl}/api/v1/cloud/webhooks/revenuecat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer sec-123' },
      body: JSON.stringify({
        type: 'EXPIRATION',
        appUserId: 'pling-pro-key-4444',
        productId: 'plinglist_pro_yearly',
      }),
    });
    assert.equal(rcRes.status, 200);
    assert.equal(repo.hasActiveEntitlement('pling-pro-key-4444'), false);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }
});

test('server upgrades legacy userId ownership to syncKey and advances watermark HLC for older offline tasks', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  const hOld = formatHlc(5000, 0, 'dev-a');
  const hNew = formatHlc(9000, 0, 'dev-b');

  try {
    // 1. Legacy v0.1.1 upload without syncKey (stored under userId 'usr-legacy-1')
    await repo.applyAndPullDeltas({
      userId: 'usr-legacy-1',
      listIds: ['list-legacy'],
      clientLists: [makeList('list-legacy', hOld, { title: 'Legacy Inbox' })],
      clientTasks: [],
    });

    // 2. Device B pairs with syncKey 'pling-upgraded-1111' and syncs newer record at hNew
    const devBFirst = await repo.applyAndPullDeltas({
      userId: 'usr-dev-b',
      syncKey: 'pling-upgraded-1111',
      listIds: ['list-b'],
      clientLists: [makeList('list-b', hNew, { title: 'Device B List' })],
      clientTasks: [],
    });
    assert.ok(devBFirst.cursorHlc);

    // 3. Legacy device upgrades to syncKey 'pling-upgraded-1111' while still sending userId 'usr-legacy-1'
    //    and pushes an offline/older task with hOld < hNew
    const devAUpgrade = await repo.applyAndPullDeltas({
      userId: 'usr-legacy-1',
      syncKey: 'pling-upgraded-1111',
      listIds: ['list-legacy'],
      clientLists: [makeList('list-legacy', hOld, { title: 'Legacy Inbox' })],
      clientTasks: [makeTask('t-offline-old', hOld, { listId: 'list-legacy', title: 'Offline Task' })],
    });
    assert.equal(devAUpgrade.acceptedCount, 2);

    // 4. Device B pulls with its previous cursorHlc (hNew) and MUST receive the older offline task & upgraded list
    const devBSecond = await repo.applyAndPullDeltas({
      userId: 'usr-dev-b',
      syncKey: 'pling-upgraded-1111',
      listIds: ['list-b'],
      clientLists: [],
      clientTasks: [],
      sinceHlc: devBFirst.cursorHlc,
    });
    assert.ok(devBSecond.serverLists?.some((l) => l.id === 'list-legacy'));
    assert.ok(devBSecond.serverTasks.some((t) => t.id === 't-offline-old'));
  } finally {
    repo.close();
  }
});

test('server supports DELETE /api/v1/sync workspace erasure and returns real 404 for unknown routes/assets', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  const server = createServerApp(loadServerConfig({ PORT: '0' }), repo);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;
    const h1 = formatHlc(9100, 0, 'dev-a');

    await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'u-del',
        syncKey: 'pling-delete-key-1',
        listIds: ['list-del'],
        clientLists: [makeList('list-del', h1, { title: 'Privat' })],
        clientTasks: [makeTask('t-del', h1, { listId: 'list-del', title: 'Geheim' })],
      }),
    });

    const delRes = await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: 'u-del', syncKey: 'pling-delete-key-1' }),
    });
    assert.equal(delRes.status, 200);
    const delBody = (await delRes.json()) as { ok: boolean; deletedLists: number };
    assert.equal(delBody.ok, true);
    assert.equal(delBody.deletedLists, 1);

    const pullAfter = await repo.applyAndPullDeltas({
      userId: 'u-del',
      syncKey: 'pling-delete-key-1',
      listIds: [],
      clientLists: [],
      clientTasks: [],
    });
    assert.equal(pullAfter.serverLists?.length, 0);
    assert.equal(pullAfter.serverTasks.length, 0);

    const missingAsset = await fetch(`${baseUrl}/missing-asset.js`);
    assert.equal(missingAsset.status, 404);

    const missingPage = await fetch(`${baseUrl}/unknown-route`);
    assert.equal(missingPage.status, 404);
    assert.match(missingPage.headers.get('content-type') ?? '', /text\/html/);
    const html = await missingPage.text();
    assert.match(html, /404/);
    assert.match(html, /href="\/"/);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }
});

test('cross-workspace task ID hijacking is blocked while same-owner task move succeeds', async () => {
  for (const repo of [new SqliteSyncRepository(':memory:'), new InMemorySyncRepository()]) {
    const h1 = formatHlc(10000, 0, 'alice');
    const hHigh = formatHlc(99999, 0, 'bob');
    const hMove = formatHlc(100000, 0, 'alice');

    try {
      await repo.applyAndPullDeltas({
        userId: 'u-alice',
        syncKey: 'pling-alice-key-111111',
        listIds: ['list-alice-1', 'list-alice-2'],
        clientLists: [
          makeList('list-alice-1', h1, { title: 'Alice Inbox' }),
          makeList('list-alice-2', h1, { title: 'Alice Archive' }),
        ],
        clientTasks: [
          makeTask('t-victim', h1, {
            listId: 'list-alice-1',
            title: 'Alice Secret',
            note: 'confidential',
          }),
        ],
      });

      await repo.applyAndPullDeltas({
        userId: 'u-bob',
        syncKey: 'pling-bob-key-222222',
        listIds: ['list-bob'],
        clientLists: [makeList('list-bob', h1, { title: 'Bob List' })],
        clientTasks: [],
      });

      // Bob tries to steal/overwrite t-victim by pointing it to his own list-bob with higher HLC
      const hijackRes = await repo.applyAndPullDeltas({
        userId: 'u-bob',
        syncKey: 'pling-bob-key-222222',
        listIds: ['list-bob'],
        clientLists: [],
        clientTasks: [
          makeTask('t-victim', hHigh, {
            listId: 'list-bob',
            title: 'Hijacked',
          }),
        ],
      });
      assert.equal(hijackRes.acceptedCount, 0);
      assert.equal(hijackRes.serverTasks.length, 0);

      // Alice's task remains intact on list-alice-1
      const aliceCheck = await repo.applyAndPullDeltas({
        userId: 'u-alice',
        syncKey: 'pling-alice-key-111111',
        listIds: ['list-alice-1', 'list-alice-2'],
        clientLists: [],
        clientTasks: [],
      });
      const victim = aliceCheck.serverTasks.find((t) => t.id === 't-victim');
      assert.ok(victim);
      assert.equal(victim.listId, 'list-alice-1');
      assert.equal(victim.title, 'Alice Secret');
      assert.equal(victim.note, 'confidential');

      // Alice moving her own task from list-alice-1 to list-alice-2 succeeds
      const moveRes = await repo.applyAndPullDeltas({
        userId: 'u-alice',
        syncKey: 'pling-alice-key-111111',
        listIds: ['list-alice-1', 'list-alice-2'],
        clientLists: [],
        clientTasks: [
          makeTask('t-victim', hMove, {
            listId: 'list-alice-2',
            title: 'Alice Secret',
            note: 'confidential',
            fieldHlcs: { listId: hMove },
          }),
        ],
      });
      assert.equal(moveRes.acceptedCount, 1);
      assert.equal(
        moveRes.serverTasks.find((t) => t.id === 't-victim')?.listId,
        'list-alice-2',
      );
    } finally {
      if ('close' in repo && typeof repo.close === 'function') {
        repo.close();
      }
    }
  }
});

test('HTTP server fails closed on empty webhook secret, validates sync payloads, sets security headers, and rate-limits invites', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  const server = createServerApp(
    loadServerConfig({
      PORT: '0',
      CLOUD_EXTENSION_ENABLED: 'true',
      CLOUD_WEBHOOK_SECRET: '',
    }),
    repo,
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. Security headers on API & HTML responses
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');
    assert.ok(healthRes.headers.get('content-security-policy'));

    const notFoundRes = await fetch(`${baseUrl}/non-existent-page`);
    assert.equal(notFoundRes.status, 404);
    assert.equal(notFoundRes.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(notFoundRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(notFoundRes.headers.get('x-frame-options'), 'DENY');
    assert.ok(notFoundRes.headers.get('content-security-policy'));

    // 2. Empty CLOUD_WEBHOOK_SECRET fails closed (401)
    const hookRes = await fetch(`${baseUrl}/api/v1/cloud/webhooks/stripe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'checkout.session.completed',
        userId: 'pling-attacker',
        priceTier: 'lifetime',
      }),
    });
    assert.equal(hookRes.status, 401);
    const hookBody = (await hookRes.json()) as { error: string };
    assert.equal(hookBody.error, 'UNAUTHORIZED_WEBHOOK');

    // 3. Malformed sync payloads return 400 INVALID_SYNC_REQUEST
    for (const badBody of [
      { userId: 123 },
      { userId: 'u1', listIds: 'invalid', clientTasks: null },
    ]) {
      const badSyncRes = await fetch(`${baseUrl}/api/v1/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(badBody),
      });
      assert.equal(badSyncRes.status, 400);
      const badJson = (await badSyncRes.json()) as { error: string };
      assert.equal(badJson.error, 'INVALID_SYNC_REQUEST');
    }

    // 4. Rate limiter triggers 429 on /api/v1/invites/:token/join
    let hitRateLimit = false;
    for (let i = 0; i < 65; i += 1) {
      const res = await fetch(`${baseUrl}/api/v1/invites/probe-${i}/join`, { method: 'POST' });
      if (res.status === 429) {
        const body = (await res.json()) as { error: string };
        assert.equal(body.error, 'RATE_LIMIT_EXCEEDED');
        hitRateLimit = true;
        break;
      }
    }
    assert.equal(hitRateLimit, true);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }
});

test('server serves .well-known deep-link manifests and dynamic Open Graph meta tags for ?join= and ?pair=', async () => {
  const { createServerApp } = await import('../src/index.ts');
  const { loadServerConfig } = await import('../src/config.ts');
  const { SqliteSyncRepository } = await import('../src/sqlite-repo.ts');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plinglist-og-dist-'));
  fs.writeFileSync(
    path.join(tmpDir, 'index.html'),
    [
      '<!doctype html><html><head>',
      '<title>Plinglist — Pling. Done.</title>',
      '<meta name="description" content="Default Desc" />',
      '<meta property="og:title" content="Default Title" />',
      '<meta property="og:description" content="Default OG Desc" />',
      '<meta property="og:url" content="https://plinglist.app/" />',
      '<meta property="og:image" content="https://plinglist.app/og-image.png" />',
      '<meta name="twitter:title" content="Default Twitter" />',
      '<meta name="twitter:description" content="Default Twitter Desc" />',
      '<meta name="twitter:image" content="https://plinglist.app/og-image.png" />',
      '</head><body></body></html>',
    ].join('\n'),
  );

  const repo = new SqliteSyncRepository(':memory:');
  await repo.applyAndPullDeltas({
    userId: 'u-owner',
    syncKey: 'pling-ogtest-111111-222222-333333',
    listIds: ['list-og'],
    clientLists: [
      {
        id: 'list-og',
        title: 'Einkauf <Wochenende> & "Party"',
        shared: true,
        inviteToken: 'inv-ogtoken1234567890abcd',
        createdAt: '2026-11-25T10:00:00Z',
        updatedAt: '2026-11-25T10:00:00Z',
        deletedAt: null,
        hlc: '001795600000000:00000:u-owner',
      },
    ],
    clientTasks: [],
  });

  const config = loadServerConfig({
    PUBLIC_BASE_URL: 'https://plinglist.app',
    ANDROID_CERT_SHA256_FINGERPRINTS: 'AA:BB:CC:DD',
  });
  const server = createServerApp(config, repo, tmpDir);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;

  try {
    const aasaRes = await fetch(`${baseUrl}/.well-known/apple-app-site-association`);
    assert.equal(aasaRes.status, 200);
    const aasa = (await aasaRes.json()) as { applinks: { details: Array<{ appIDs: string[] }> } };
    assert.deepEqual(aasa.applinks.details[0]?.appIDs, ['296C735W8C.de.goork.plinglist']);

    const assetLinksRes = await fetch(`${baseUrl}/.well-known/assetlinks.json`);
    assert.equal(assetLinksRes.status, 200);
    const assetLinks = (await assetLinksRes.json()) as Array<{
      target: { package_name: string; sha256_cert_fingerprints: string[] };
    }>;
    assert.equal(assetLinks[0]?.target.package_name, 'de.goork.plinglist');
    assert.deepEqual(assetLinks[0]?.target.sha256_cert_fingerprints, ['AA:BB:CC:DD']);

    const joinRes = await fetch(`${baseUrl}/?join=inv-ogtoken1234567890abcd`);
    assert.equal(joinRes.status, 200);
    assert.equal(joinRes.headers.get('x-robots-tag'), 'noindex, nofollow');
    const joinHtml = await joinRes.text();
    assert.match(joinHtml, /og:title" content="Einladung zur Liste „Einkauf &lt;Wochenende&gt; &amp; &quot;Party&quot;“ — Plinglist"/);
    assert.match(joinHtml, /og:image" content="https:\/\/plinglist\.app\/og-image\.png"/);
    assert.match(joinHtml, /<meta name="robots" content="noindex, nofollow" \/>/);

    const pairRes = await fetch(`${baseUrl}/?pair=pling-ogtest-111111-222222-333333`);
    assert.equal(pairRes.status, 200);
    assert.equal(pairRes.headers.get('x-robots-tag'), 'noindex, nofollow');
    const pairHtml = await pairRes.text();
    assert.match(pairHtml, /<title>Plinglist — Pling\. Done\.<\/title>/);
    assert.match(pairHtml, /og:title" content="Gerät mit Plinglist koppeln — Pling\. Done\."/);
    assert.match(pairHtml, /<meta name="robots" content="noindex, nofollow" \/>/);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('server enforces 2-device free cap with reinstall slot replacement, 1-shared-list quota, read-only guests, and 30-day snapshots', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  const server = createServerApp(loadServerConfig({ PORT: '0' }), repo);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;
    const syncKey = 'pling-quota-test-111111-222222';
    const h1 = formatHlc(11000, 0, 'dev-1');
    const h2 = formatHlc(12000, 0, 'dev-2');

    // Device 1 & Device 2 sync cleanly under Free tier
    const dev1 = await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'dev-1',
        syncKey,
        listIds: ['list-1', 'list-2'],
        clientLists: [
          makeList('list-1', h1, {
            title: 'Shared 1',
            shared: true,
            inviteToken: 'inv-write-1',
            readonlyInviteToken: 'inv-ro-1',
          }),
          makeList('list-2', h1, { title: 'Private 2' }),
        ],
        clientTasks: [
          makeTask('t-1', h1, { listId: 'list-1', title: 'Initial Item' }),
          makeTask('t-2', h1, { listId: 'list-2', title: 'Keep Safe' }),
        ],
      }),
    });
    assert.equal(dev1.status, 200);
    const dev1Body = (await dev1.json()) as { plan: string; deviceCount: number; maxDevices: number };
    assert.equal(dev1Body.plan, 'free');
    assert.equal(dev1Body.deviceCount, 1);
    assert.equal(dev1Body.maxDevices, 2);

    const dev2 = await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'dev-2',
        syncKey,
        listIds: [],
        clientLists: [],
        clientTasks: [],
      }),
    });
    assert.equal(dev2.status, 200);

    // 3rd concurrent device with explicit replaceOldestDevice: false is blocked with 403 DEVICE_LIMIT_REACHED
    const dev3Blocked = await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'dev-3',
        syncKey,
        replaceOldestDevice: false,
        listIds: [],
        clientLists: [],
        clientTasks: [],
      }),
    });
    assert.equal(dev3Blocked.status, 403);
    assert.equal(((await dev3Blocked.json()) as { error: string }).error, 'DEVICE_LIMIT_REACHED');

    // Reinstalled / newly paired device omitting replaceOldestDevice (or passing true) automatically replaces oldest slot
    const dev3Paired = await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'dev-3',
        syncKey,
        listIds: [],
        clientLists: [],
        clientTasks: [],
      }),
    });
    assert.equal(dev3Paired.status, 200);
    const dev3Body = (await dev3Paired.json()) as { deviceCount: number };
    assert.equal(dev3Body.deviceCount, 2);

    // Replaced dev-1 with explicit replaceOldestDevice: false is now blocked with DEVICE_LIMIT_REACHED
    const dev1AfterReplace = await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'dev-1',
        syncKey,
        replaceOldestDevice: false,
        listIds: [],
        clientLists: [],
        clientTasks: [],
      }),
    });
    assert.equal(dev1AfterReplace.status, 403);

    // Free user cannot share a 2nd own list on server
    const secondShareBlocked = await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'dev-3',
        syncKey,
        listIds: ['list-2'],
        clientLists: [
          makeList('list-2', h2, {
            title: 'Private 2',
            shared: true,
            inviteToken: 'inv-write-2',
          }),
        ],
        clientTasks: [],
      }),
    });
    assert.equal(secondShareBlocked.status, 403);
    assert.equal(
      ((await secondShareBlocked.json()) as { error: string }).error,
      'SHARED_LIST_LIMIT_REACHED',
    );

    // Read-only guest can read via inv-ro-1, never receives inv-write-1, and mutations are ignored
    const roJoinRes = await fetch(`${baseUrl}/api/v1/invites/inv-ro-1/join`, { method: 'POST' });
    assert.equal(roJoinRes.status, 200);
    const roJoinBody = (await roJoinRes.json()) as { list: TaskList; accessRole: string };
    assert.equal(roJoinBody.accessRole, 'viewer');
    assert.equal(roJoinBody.list.inviteToken, 'inv-ro-1');

    const roSyncRes = await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'guest-ro',
        syncKey: 'pling-guest-ro-key',
        inviteTokens: { 'list-1': 'inv-ro-1' },
        listIds: ['list-1'],
        clientLists: [],
        clientTasks: [
          makeTask('t-1', formatHlc(99999, 0, 'guest-ro'), {
            listId: 'list-1',
            title: 'Tampered',
          }),
        ],
      }),
    });
    assert.equal(roSyncRes.status, 200);
    const roSyncBody = (await roSyncRes.json()) as { acceptedCount: number; serverTasks: TaskItem[] };
    assert.equal(roSyncBody.acceptedCount, 0);
    assert.equal(roSyncBody.serverTasks.find((t) => t.id === 't-1')?.title, 'Initial Item');

    // Snapshots recorded and restore recovers deleted list/tasks
    const snapsRes = await fetch(`${baseUrl}/api/v1/snapshots?syncKey=${encodeURIComponent(syncKey)}`);
    assert.equal(snapsRes.status, 200);
    const snapsBody = (await snapsRes.json()) as { snapshots: Array<{ id: string }> };
    assert.equal(snapsBody.snapshots.length, 1);
    const snapId = snapsBody.snapshots[0].id;

    // Upgrade to Pro unlocks >2 devices and snapshot restore
    repo.upsertEntitlement({
      userId: syncKey,
      plan: 'pro_lifetime',
      expiresAtMs: null,
      source: 'stripe',
    });
    const dev1Pro = await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'dev-1',
        syncKey,
        listIds: ['list-2'],
        clientLists: [makeList('list-2', h2, { title: '', deletedAt: new Date().toISOString() })],
        clientTasks: [],
      }),
    });
    assert.equal(dev1Pro.status, 200);

    const restoreRes = await fetch(`${baseUrl}/api/v1/snapshots/${encodeURIComponent(snapId)}/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ syncKey, listId: 'list-2' }),
    });
    assert.equal(restoreRes.status, 200);
    const restoreBody = (await restoreRes.json()) as { restoredLists: number; restoredTasks: number };
    assert.equal(restoreBody.restoredLists, 1);
    assert.equal(restoreBody.restoredTasks, 1);

    const pullAfterRestore = await repo.applyAndPullDeltas({
      userId: 'dev-1',
      syncKey,
      listIds: [],
      clientLists: [],
      clientTasks: [],
    });
    const restoredList = pullAfterRestore.serverLists?.find((l) => l.id === 'list-2');
    assert.equal(restoredList?.title, 'Private 2');
    assert.equal(restoredList?.deletedAt, null);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }
});

async function openSseReader(url: string): Promise<{
  status: number;
  headers: Headers;
  nextChunk: (timeoutMs?: number) => Promise<string | null>;
  close: () => Promise<void>;
}> {
  const controller = new AbortController();
  const response = await fetch(url, { signal: controller.signal });
  const reader = response.body ? response.body.getReader() : null;
  const decoder = new TextDecoder();
  let pendingRead: Promise<ReadableStreamReadResult<Uint8Array>> | null = null;

  const nextChunk = async (timeoutMs = 1500): Promise<string | null> => {
    if (!reader) return null;
    if (!pendingRead) {
      pendingRead = reader.read();
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const winner = await Promise.race([
        pendingRead.then((res) => ({ kind: 'read' as const, res })),
        new Promise<{ kind: 'timeout' }>((resolve) => {
          timer = setTimeout(() => resolve({ kind: 'timeout' }), timeoutMs);
        }),
      ]);
      if (winner.kind === 'timeout') {
        return null;
      }
      pendingRead = null;
      if (winner.res.done || !winner.res.value) return null;
      return decoder.decode(winner.res.value, { stream: true });
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const close = async (): Promise<void> => {
    controller.abort();
    try {
      await reader?.cancel();
    } catch {
      // Ignore abort cancellation errors
    }
  };

  return { status: response.status, headers: response.headers, nextChunk, close };
}

test('GET /api/v1/events validates topics, enforces per-IP stream cap, suppresses self-echo, and wakes paired & shared clients', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  const server = createServerApp(loadServerConfig({ PORT: '0' }), repo);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  const openStreams: Array<{ close: () => Promise<void> }> = [];
  try {
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. Validation checks
    const missingTopics = await fetch(`${baseUrl}/api/v1/events`);
    assert.equal(missingTopics.status, 400);
    assert.equal(((await missingTopics.json()) as { error: string }).error, 'INVALID_EVENTS_REQUEST');

    const badTopic = await fetch(`${baseUrl}/api/v1/events?topics=not-a-valid-hex-topic`);
    assert.equal(badTopic.status, 400);

    const tooManyTopics = Array.from({ length: 65 }, (_, i) =>
      deriveSyncTopic('ws', `key-${i}`),
    ).join(',');
    const overflowTopics = await fetch(`${baseUrl}/api/v1/events?topics=${tooManyTopics}`);
    assert.equal(overflowTopics.status, 400);

    // 2. Paired workspace wakeup & self-echo suppression
    const ownerKey = 'pling-sse-owner-111111-222222';
    const ownerTopic = deriveSyncTopic('ws', ownerKey);
    const editorToken = 'inv-sse-write-111111';
    const roToken = 'inv-sse-ro-111111';
    const editorTopic = deriveSyncTopic('inv', editorToken);
    const roTopic = deriveSyncTopic('inv', roToken);

    const streamDev1 = await openSseReader(
      `${baseUrl}/api/v1/events?topics=${ownerTopic}&client=cli-dev-1`,
    );
    openStreams.push(streamDev1);
    assert.equal(streamDev1.status, 200);
    assert.match(streamDev1.headers.get('content-type') ?? '', /text\/event-stream/i);
    assert.equal(streamDev1.headers.get('x-accel-buffering'), 'no');
    assert.match(streamDev1.headers.get('cache-control') ?? '', /no-store/);
    const hello1 = await streamDev1.nextChunk();
    assert.match(hello1 ?? '', /: connected/);

    const streamDev2 = await openSseReader(
      `${baseUrl}/api/v1/events?topics=${ownerTopic}&client=cli-dev-2`,
    );
    openStreams.push(streamDev2);
    await streamDev2.nextChunk();

    const streamEditor = await openSseReader(
      `${baseUrl}/api/v1/events?topics=${editorTopic}&client=cli-editor`,
    );
    openStreams.push(streamEditor);
    await streamEditor.nextChunk();

    const streamViewer = await openSseReader(
      `${baseUrl}/api/v1/events?topics=${roTopic}&client=cli-viewer`,
    );
    openStreams.push(streamViewer);
    await streamViewer.nextChunk();

    const h1 = formatHlc(20_000, 0, 'dev-1');
    const push1 = await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'dev-1',
        syncKey: ownerKey,
        clientId: 'cli-dev-1',
        listIds: ['list-shared-sse'],
        clientLists: [
          makeList('list-shared-sse', h1, {
            title: 'Groceries',
            shared: true,
            inviteToken: editorToken,
            readonlyInviteToken: roToken,
          }),
        ],
        clientTasks: [makeTask('task-sse-1', h1, { listId: 'list-shared-sse', title: 'Oat milk' })],
      }),
    });
    assert.equal(push1.status, 200);

    // dev-2, editor, and viewer wake up; dev-1 does NOT receive self-echo
    const wakeDev2 = await streamDev2.nextChunk();
    assert.match(wakeDev2 ?? '', /event: sync/);
    const wakeEditor = await streamEditor.nextChunk();
    assert.match(wakeEditor ?? '', /event: sync/);
    const wakeViewer = await streamViewer.nextChunk();
    assert.match(wakeViewer ?? '', /event: sync/);
    const noEchoDev1 = await streamDev1.nextChunk(120);
    assert.equal(noEchoDev1, null);

    // Idle poll (no changes) emits no SSE event
    const idlePoll = await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'dev-2',
        syncKey: ownerKey,
        clientId: 'cli-dev-2',
        listIds: ['list-shared-sse'],
        clientLists: [],
        clientTasks: [],
        sinceHlc: h1,
      }),
    });
    assert.equal(idlePoll.status, 200);
    assert.equal(await streamDev1.nextChunk(120), null);

    // Editor completes task -> Owner (dev-1 & dev-2) + Viewer wake up
    const h2 = formatHlc(21_000, 0, 'editor-1');
    const editorPush = await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'editor-1',
        syncKey: 'pling-editor-key-999999',
        clientId: 'cli-editor',
        inviteTokens: { 'list-shared-sse': editorToken },
        listIds: ['list-shared-sse'],
        clientLists: [],
        clientTasks: [
          makeTask('task-sse-1', h2, {
            listId: 'list-shared-sse',
            title: 'Oat milk',
            completed: true,
            completedAt: '2026-12-01T12:00:00Z',
          }),
        ],
      }),
    });
    assert.equal(editorPush.status, 200);
    assert.match((await streamDev1.nextChunk()) ?? '', /event: sync/);
    assert.match((await streamDev2.nextChunk()) ?? '', /event: sync/);
    assert.match((await streamViewer.nextChunk()) ?? '', /event: sync/);
    assert.equal(await streamEditor.nextChunk(120), null);

    // Owner unshares list -> Editor & Viewer still receive final revocation wakeup
    const h3 = formatHlc(22_000, 0, 'dev-1');
    const unsharePush = await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'dev-1',
        syncKey: ownerKey,
        clientId: 'cli-dev-1',
        listIds: ['list-shared-sse'],
        clientLists: [
          makeList('list-shared-sse', h3, {
            title: 'Groceries',
            shared: false,
            inviteToken: null,
            readonlyInviteToken: null,
          }),
        ],
        clientTasks: [],
      }),
    });
    assert.equal(unsharePush.status, 200);
    assert.match((await streamEditor.nextChunk()) ?? '', /event: sync/);
    assert.match((await streamViewer.nextChunk()) ?? '', /event: sync/);

    // 3. Per-IP concurrent stream cap (24 max; 4 already open -> open 20 more, 25th fails 429)
    for (let i = 0; i < 20; i += 1) {
      const extra = await openSseReader(
        `${baseUrl}/api/v1/events?topics=${deriveSyncTopic('ws', `extra-${i}`)}`,
      );
      openStreams.push(extra);
      assert.equal(extra.status, 200);
    }
    const capped = await fetch(`${baseUrl}/api/v1/events?topics=${ownerTopic}`);
    assert.equal(capped.status, 429);

    // Closing one stream frees a slot
    const closedStream = openStreams.pop()!;
    await closedStream.close();
    await new Promise((r) => setTimeout(r, 30));
    const reopened = await openSseReader(`${baseUrl}/api/v1/events?topics=${ownerTopic}`);
    openStreams.push(reopened);
    assert.equal(reopened.status, 200);
  } finally {
    await Promise.all(openStreams.map((s) => s.close()));
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }
});

test('editor sync preserves owner-only list fields in InMemorySyncRepository and SqliteSyncRepository', async () => {
  const sqliteRepo = new SqliteSyncRepository(':memory:');
  const repos = [new InMemorySyncRepository(), sqliteRepo];

  try {
    for (const repo of repos) {
      const hOwner = formatHlc(10_000, 0, 'owner-dev');
      const hEditor = formatHlc(20_000, 0, 'editor-dev');

      await repo.applyAndPullDeltas({
        userId: 'owner-user',
        syncKey: 'pling-owner-key',
        listIds: ['list-owned'],
        clientLists: [
          makeList('list-owned', hOwner, {
            title: 'Groceries',
            shared: true,
            inviteToken: 'inv-edit-123',
            readonlyInviteToken: 'inv-ro-456',
            deletedAt: null,
          }),
        ],
        clientTasks: [],
      });

      const editorRes = await repo.applyAndPullDeltas({
        userId: 'editor-user',
        syncKey: 'pling-editor-key',
        listIds: ['list-owned'],
        inviteTokens: { 'list-owned': 'inv-edit-123' },
        clientLists: [
          makeList('list-owned', hEditor, {
            title: 'Weekly Groceries',
            shared: false,
            inviteToken: null,
            readonlyInviteToken: null,
            deletedAt: '2026-12-08T10:00:00Z',
          }),
        ],
        clientTasks: [],
      });

      assert.equal(editorRes.acceptedCount, 1);
      assert.equal(editorRes.serverLists.length, 1);
      assert.equal(editorRes.serverLists[0].title, 'Weekly Groceries');
      assert.equal(editorRes.serverLists[0].accessRole, 'editor');
      assert.equal(editorRes.serverLists[0].readonlyInviteToken, null);

      const ownerPull = await repo.applyAndPullDeltas({
        userId: 'owner-user',
        syncKey: 'pling-owner-key',
        listIds: ['list-owned'],
        clientTasks: [],
        sinceHlc: null,
      });
      assert.equal(ownerPull.serverLists.length, 1);
      assert.equal(ownerPull.serverLists[0].title, 'Weekly Groceries');
      assert.equal(ownerPull.serverLists[0].shared, true);
      assert.equal(ownerPull.serverLists[0].inviteToken, 'inv-edit-123');
      assert.equal(ownerPull.serverLists[0].readonlyInviteToken, 'inv-ro-456');
      assert.equal(ownerPull.serverLists[0].deletedAt, null);

      const viewerResolved = await repo.resolveInviteToken?.('inv-ro-456');
      assert.ok(viewerResolved);
      assert.equal(viewerResolved.accessRole, 'viewer');
    }
  } finally {
    sqliteRepo.close();
  }
});

test('HTTP server returns 400 on malformed percent-encoding without crashing', async () => {
  const server = createServerApp(loadServerConfig({ PORT: '0' }), new InMemorySyncRepository());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const badJoinRes = await fetch(`${baseUrl}/join/%ZZ`, { redirect: 'manual' });
    assert.equal(badJoinRes.status, 400);
    const badJoinBody = (await badJoinRes.json()) as { error: string };
    assert.equal(badJoinBody.error, 'INVALID_URI_ENCODING');

    const badInviteGetRes = await fetch(`${baseUrl}/api/v1/invites/%E0%A4%A`);
    assert.equal(badInviteGetRes.status, 400);
    const badInviteGetBody = (await badInviteGetRes.json()) as { error: string };
    assert.equal(badInviteGetBody.error, 'INVALID_URI_ENCODING');

    const badInvitePostRes = await fetch(`${baseUrl}/api/v1/invites/%ZZ/join`, {
      method: 'POST',
    });
    assert.equal(badInvitePostRes.status, 400);

    const badSnapshotRes = await fetch(`${baseUrl}/api/v1/snapshots/%ZZ/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ syncKey: 'pling-test' }),
    });
    assert.equal(badSnapshotRes.status, 400);

    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
});

test('HTTP server returns 500 on unexpected repository errors and respects TRUST_PROXY', async () => {
  const cfg = loadServerConfig({ PORT: '0', TRUST_PROXY: 'false' });
  assert.equal(cfg.trustProxy, false);

  const failingRepo = {
    applyAndPullDeltas: async () => {
      throw new Error('SQLITE_BUSY: database is locked');
    },
  } as unknown as InMemorySyncRepository;
  const server = createServerApp(cfg, failingRepo);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'u-1',
        listIds: [],
        clientTasks: [],
      }),
    });
    assert.equal(res.status, 500);
    const body = (await res.json()) as { error: string };
    assert.equal(body.error, 'INTERNAL_SERVER_ERROR');
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
});

test('server supports English OG tags via Accept-Language and SQLite HLC delta pull', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), 'plinglist-og-'));
  fs.writeFileSync(
    path.join(tmpDist, 'index.html'),
    '<!doctype html><html><head><meta name="description" content="x" /><meta property="og:title" content="x" /><meta property="og:description" content="x" /><meta property="og:url" content="x" /><meta property="og:image" content="x" /><meta name="twitter:title" content="x" /><meta name="twitter:description" content="x" /><meta name="twitter:image" content="x" /></head><body></body></html>',
  );
  const server = createServerApp(loadServerConfig({ PORT: '0' }), repo, tmpDist);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;
    const enPairHtml = await (
      await fetch(`${baseUrl}/?pair=pling-test-1234-5678-9012`, {
        headers: { 'Accept-Language': 'en-US,en;q=0.9' },
      })
    ).text();
    assert.match(enPairHtml, /Pair device with Plinglist/);

    const h1 = formatHlc(1000, 0, 'dev-1');
    const h2 = formatHlc(2000, 0, 'dev-1');
    await repo.applyAndPullDeltas({
      userId: 'dev-1',
      syncKey: 'pling-delta-test-key',
      listIds: ['l1'],
      clientLists: [makeList('l1', h1)],
      clientTasks: [makeTask('t1', h1, { listId: 'l1' }), makeTask('t2', h2, { listId: 'l1' })],
      sinceHlc: null,
    });

    const deltaPull = await repo.applyAndPullDeltas({
      userId: 'dev-1',
      syncKey: 'pling-delta-test-key',
      listIds: ['l1'],
      clientLists: [],
      clientTasks: [],
      sinceHlc: h1,
    });
    assert.deepEqual(
      deltaPull.serverTasks.map((t) => t.id),
      ['t2'],
    );
    assert.equal(deltaPull.cursorHlc, h2);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    fs.rmSync(tmpDist, { recursive: true, force: true });
    repo.close();
  }
});

test('Paket 1 server hardening: strict sync validation, 14-field restoreSnapshot, snapshots auth, robots.txt, ?key=, Stripe HMAC', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  const stripeSecret = 'whsec_test_secret_123';
  const server = createServerApp(
    loadServerConfig({
      PORT: '0',
      CLOUD_EXTENSION_ENABLED: 'true',
      STRIPE_WEBHOOK_SECRET: stripeSecret,
    }),
    repo,
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;
    const h1 = formatHlc(1000, 0, 'dev-1');

    // 1. Strict validateSyncRequest checks
    for (const invalidBody of [
      { userId: 'dev-1', listIds: [], clientTasks: [{ ...makeTask('t1', 'not-an-hlc') }] },
      {
        userId: 'dev-1',
        listIds: [],
        clientLists: [{ ...makeList('l1', h1), title: 123 }],
        clientTasks: [],
      },
      {
        userId: 'dev-1',
        listIds: [],
        clientTasks: [{ ...makeTask('t1', h1), steps: [{ id: 's1', title: 42, completed: false }] }],
      },
      {
        userId: 'dev-1',
        listIds: [],
        clientTasks: [{ ...makeTask('t1', h1), fieldHlcs: { title: 'bad-hlc' } }],
      },
    ]) {
      const badRes = await fetch(`${baseUrl}/api/v1/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(invalidBody),
      });
      assert.equal(badRes.status, 400);
    }

    // 2. restoreSnapshot resets all 14 fieldHlcs
    const syncKey = 'pling-restore-14-fields';
    await repo.applyAndPullDeltas({
      userId: 'dev-1',
      syncKey,
      listIds: ['l1'],
      clientLists: [makeList('l1', h1)],
      clientTasks: [makeTask('t1', h1, { listId: 'l1', dueDate: '2026-12-20' })],
    });
    const snaps = await repo.listSnapshots(syncKey);
    assert.ok(snaps.length >= 1);
    const restored = await repo.restoreSnapshot(syncKey, snaps[0].id, 'l1');
    assert.equal(restored.restoredTasks, 1);
    const pulled = await repo.applyAndPullDeltas({
      userId: 'dev-1',
      syncKey,
      listIds: ['l1'],
      clientLists: [],
      clientTasks: [],
    });
    const restoredTask = pulled.serverTasks.find((t) => t.id === 't1');
    assert.ok(restoredTask?.fieldHlcs);
    for (const field of MERGEABLE_FIELDS) {
      assert.ok(restoredTask.fieldHlcs[field], `missing fieldHlc for ${field}`);
    }

    // 3. GET /api/v1/snapshots via Authorization: Bearer and POST /api/v1/snapshots via JSON body
    const snapGetRes = await fetch(`${baseUrl}/api/v1/snapshots`, {
      headers: { Authorization: `Bearer ${syncKey}` },
    });
    assert.equal(snapGetRes.status, 200);
    const snapPostRes = await fetch(`${baseUrl}/api/v1/snapshots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ syncKey }),
    });
    assert.equal(snapPostRes.status, 200);

    // 4. GET /robots.txt
    const robotsRes = await fetch(`${baseUrl}/robots.txt`);
    assert.equal(robotsRes.status, 200);
    assert.match(await robotsRes.text(), /User-agent:\s*\*/);

    // 5. ?key= triggers no-store + no-referrer
    const keyRes = await fetch(`${baseUrl}/?key=pling-test-key`);
    assert.equal(keyRes.headers.get('cache-control'), 'no-store');
    assert.equal(keyRes.headers.get('referrer-policy'), 'no-referrer');

    // 6. Stripe webhook HMAC-SHA256 verification
    const payload = JSON.stringify({
      type: 'checkout.session.completed',
      userId: syncKey,
      priceTier: 'lifetime',
    });
    const badWebhook = await fetch(`${baseUrl}/api/v1/cloud/webhooks/stripe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Stripe-Signature': 't=1,v1=deadbeef' },
      body: payload,
    });
    assert.equal(badWebhook.status, 401);

    const ts = Math.floor(Date.now() / 1000);
    const sig = crypto
      .createHmac('sha256', stripeSecret)
      .update(`${ts}.${payload}`)
      .digest('hex');
    const goodWebhook = await fetch(`${baseUrl}/api/v1/cloud/webhooks/stripe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Stripe-Signature': `t=${ts},v1=${sig}` },
      body: payload,
    });
    assert.equal(goodWebhook.status, 200);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }
});

test('POST /api/v1/sync accepts up to 1000 inviteTokens, protects omitted clientIds, and chunks >1000 owned lists in SqliteSyncRepository', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  const server = createServerApp(loadServerConfig({ PORT: '0' }), repo);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. inviteTokens limit raised to 1000 (1000 allowed, 1001 rejected)
    const okTokens: Record<string, string> = {};
    for (let i = 0; i < 1000; i += 1) {
      okTokens[`l-tok-${i}`] = `inv-tok-${i}`;
    }
    const okTokensRes = await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'u-tok',
        syncKey: 'pling-tokens-1000-check',
        inviteTokens: okTokens,
        listIds: [],
        clientLists: [],
        clientTasks: [],
      }),
    });
    assert.equal(okTokensRes.status, 200);

    const tooManyTokens = { ...okTokens, 'l-tok-1000': 'inv-tok-1000' };
    const badTokensRes = await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'u-tok',
        syncKey: 'pling-tokens-1000-check',
        inviteTokens: tooManyTokens,
        listIds: [],
        clientLists: [],
        clientTasks: [],
      }),
    });
    assert.equal(badTokensRes.status, 400);

    // 2. Older clients omitting listIds for pushed clientLists/clientTasks are still accepted (with auth check)
    const hOmitted = formatHlc(6000, 0, 'legacy-cli');
    const memRepo = new InMemorySyncRepository();
    const memRes = await memRepo.applyAndPullDeltas({
      userId: 'u-legacy',
      syncKey: 'pling-legacy-omitted-id',
      listIds: [],
      clientLists: [makeList('list-omitted', hOmitted)],
      clientTasks: [makeTask('task-omitted', hOmitted, { listId: 'list-omitted' })],
    });
    assert.equal(memRes.acceptedCount, 2);

    const sqliteRes = await repo.applyAndPullDeltas({
      userId: 'u-legacy',
      syncKey: 'pling-legacy-omitted-id',
      listIds: [],
      clientLists: [makeList('list-omitted', hOmitted)],
      clientTasks: [makeTask('task-omitted', hOmitted, { listId: 'list-omitted' })],
    });
    assert.equal(sqliteRes.acceptedCount, 2);

    // Unauthorized foreign list/task without inviteToken is still rejected even when omitted from listIds
    const unauthRes = await repo.applyAndPullDeltas({
      userId: 'u-attacker',
      syncKey: 'pling-attacker-key',
      listIds: [],
      clientLists: [makeList('list-omitted', formatHlc(7000, 0, 'atk'))],
      clientTasks: [makeTask('task-hack', formatHlc(7001, 0, 'atk'), { listId: 'list-omitted' })],
    });
    assert.equal(unauthRes.acceptedCount, 0);

    // 3. >1100 owned lists in SqliteSyncRepository (push, snapshot, pull, deleteWorkspace)
    const bigKey = 'pling-sqlite-chunk-1150';
    const bigLists = Array.from({ length: 1150 }, (_, i) =>
      makeList(`big-list-${i}`, formatHlc(8000 + i, 0, 'big')),
    );
    const bigTasks = [
      makeTask('big-task-0', formatHlc(9500, 0, 'big'), { listId: 'big-list-0' }),
      makeTask('big-task-1149', formatHlc(9501, 0, 'big'), { listId: 'big-list-1149' }),
    ];
    await repo.applyAndPullDeltas({
      userId: 'u-big',
      syncKey: bigKey,
      listIds: bigLists.slice(0, 500).map((l) => l.id),
      clientLists: bigLists.slice(0, 500),
      clientTasks: [],
    });
    await repo.applyAndPullDeltas({
      userId: 'u-big',
      syncKey: bigKey,
      listIds: bigLists.slice(500, 1000).map((l) => l.id),
      clientLists: bigLists.slice(500, 1000),
      clientTasks: [],
    });
    await repo.applyAndPullDeltas({
      userId: 'u-big',
      syncKey: bigKey,
      listIds: bigLists.slice(1000).map((l) => l.id),
      clientLists: bigLists.slice(1000),
      clientTasks: bigTasks,
    });

    const pullAll = await repo.applyAndPullDeltas({
      userId: 'u-big-2',
      syncKey: bigKey,
      listIds: [],
      clientLists: [],
      clientTasks: [],
      sinceHlc: null,
    });
    assert.equal(pullAll.serverLists?.length, 1150);
    assert.equal(pullAll.serverTasks.length, 2);

    const deletedCount = await repo.deleteWorkspace(bigKey, 'u-big');
    assert.equal(deletedCount, 1150);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }
});

test('server handles malformed snapshots JSON without crashing, rejects far-future HLCs, and cleans up expired retention data', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  const server = createServerApp(loadServerConfig({ PORT: '0' }), repo);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. Malformed JSON on POST /api/v1/snapshots returns 400 instead of crashing the server
    const badSnapRes = await fetch(`${baseUrl}/api/v1/snapshots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    assert.equal(badSnapRes.status, 400);
    const badSnapJson = (await badSnapRes.json()) as { error?: string };
    assert.equal(badSnapJson.error, 'INVALID_JSON');

    // Server still responds normally afterwards
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);

    // 2. Far-future HLC (> 24h ahead) is rejected with 400, while pull sentinel sinceHlc is allowed
    const futureWallMs = Date.now() + 7 * 86_400_000;
    const futureHlc = formatHlc(futureWallMs, 0, 'future-client');
    const futureRes = await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'u-future',
        syncKey: 'pling-future-guard-test',
        listIds: ['list-future'],
        clientLists: [makeList('list-future', futureHlc)],
        clientTasks: [],
      }),
    });
    assert.equal(futureRes.status, 400);

    const sentinelRes = await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'u-future',
        syncKey: 'pling-future-guard-test',
        listIds: [],
        clientLists: [],
        clientTasks: [],
        sinceHlc: '999999999999999:99999:zzzz',
      }),
    });
    assert.equal(sentinelRes.status, 200);

    // 3. cleanupExpiredData scrubs >7d trash, removes >90d scrubbed tombstones, and prunes >30d snapshots
    const nowMs = Date.now();
    const tenDaysAgoIso = new Date(nowMs - 10 * 86_400_000).toISOString();
    const hundredDaysAgoIso = new Date(nowMs - 100 * 86_400_000).toISOString();
    const syncKey = 'pling-retention-cleanup-test';
    const hNow = formatHlc(nowMs - 1000, 0, 'ret-cli');

    await repo.applyAndPullDeltas({
      userId: 'u-ret',
      syncKey,
      listIds: ['list-ret'],
      clientLists: [makeList('list-ret', hNow)],
      clientTasks: [
        makeTask('task-trash-old', hNow, {
          listId: 'list-ret',
          title: 'Secret expired trash title',
          note: 'Secret note',
          deletedAt: tenDaysAgoIso,
        }),
        makeTask('task-tombstone-90d', hNow, {
          listId: 'list-ret',
          title: '',
          note: '',
          steps: [],
          deletedAt: hundredDaysAgoIso,
        }),
      ],
    });

    const stats = repo.cleanupExpiredData(nowMs);
    assert.equal(stats.scrubbedTasks, 1);
    assert.equal(stats.purgedTombstones, 1);

    const afterCleanup = await repo.applyAndPullDeltas({
      userId: 'u-ret',
      syncKey,
      listIds: ['list-ret'],
      clientLists: [],
      clientTasks: [],
      sinceHlc: null,
    });
    const scrubbed = afterCleanup.serverTasks.find((t) => t.id === 'task-trash-old');
    assert.equal(scrubbed?.title, '');
    assert.equal(scrubbed?.note, '');
    assert.equal(
      afterCleanup.serverTasks.find((t) => t.id === 'task-tombstone-90d'),
      undefined,
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }
});

test('cleanupExpiredData preserves HLC monotonicity across drifted client clocks and fieldHlcs so delta pulls and LWW scrubbing succeed', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plinglist-ret-hlc-'));
  const dbPath = path.join(tmpDir, 'sync.db');
  const nowMs = Date.now();
  const tenDaysAgoIso = new Date(nowMs - 10 * 86_400_000).toISOString();
  const syncKey = 'pling-ret-hlc-monotonic';
  const listId = 'list-ret-hlc';

  const repo1 = new SqliteSyncRepository(dbPath);
  let repo2: SqliteSyncRepository | undefined;
  try {
    const hList = formatHlc(nowMs - 5000, 0, 'aa-client');
    const hDriftedTask = formatHlc(nowMs + 12 * 3_600_000, 5, 'zz-client');
    const hDriftedFieldTitle = formatHlc(nowMs + 18 * 3_600_000, 2, 'zz-client');
    const hDriftedFieldNote = formatHlc(nowMs + 18 * 3_600_000, 9, 'zz-client');
    const hOldTask = formatHlc(nowMs - 10 * 86_400_000, 0, 'aa-client');
    const hActiveDrifted = formatHlc(nowMs + 20 * 3_600_000, 0, 'zz-client');

    await repo1.applyAndPullDeltas({
      userId: 'u-ret-hlc',
      syncKey,
      listIds: [listId],
      clientLists: [makeList(listId, hList)],
      clientTasks: [
        makeTask('task-drifted-fields', hDriftedTask, {
          listId,
          title: 'Geheimer Titel',
          note: 'Geheime Notiz',
          steps: [{ id: 's1', title: 'Sub', completed: false, position: 0 }],
          dueDate: '2026-12-20',
          reminderAt: '2026-12-20T09:00',
          myDayDate: '2026-12-20',
          starred: true,
          assignee: 'Alice',
          deletedAt: tenDaysAgoIso,
          fieldHlcs: {
            title: hDriftedFieldTitle,
            note: hDriftedFieldNote,
            steps: hDriftedTask,
            dueDate: hDriftedTask,
            reminderAt: hDriftedTask,
            myDayDate: hDriftedTask,
            starred: hDriftedTask,
            assignee: hDriftedTask,
            deletedAt: hDriftedTask,
          },
        }),
        makeTask('task-old-in-drifted-ws', hOldTask, {
          listId,
          title: 'Alter geheimer Titel',
          note: 'Alte geheime Notiz',
          steps: [{ id: 's2', title: 'OldSub', completed: false, position: 0 }],
          starred: true,
          assignee: 'Bob',
          deletedAt: tenDaysAgoIso,
        }),
        makeTask('task-active-drifted', hActiveDrifted, {
          listId,
          title: 'Active drifted task',
          deletedAt: null,
        }),
      ],
    });

    const preCleanupPull = await repo1.applyAndPullDeltas({
      userId: 'u-ret-hlc-client',
      syncKey,
      listIds: [listId],
      clientLists: [],
      clientTasks: [],
      sinceHlc: null,
    });
    const preCleanupCursorHlc = preCleanupPull.cursorHlc!;
    assert.ok(preCleanupCursorHlc);
    const localDrifted = preCleanupPull.serverTasks.find((t) => t.id === 'task-drifted-fields')!;
    const localOldInDriftedWs = preCleanupPull.serverTasks.find(
      (t) => t.id === 'task-old-in-drifted-ws',
    )!;
    assert.ok(localDrifted);
    assert.ok(localOldInDriftedWs);
    repo1.close();

    // Simulate cold server restart where serverClock starts at wallMs = 0
    repo2 = new SqliteSyncRepository(dbPath);
    const stats = repo2.cleanupExpiredData(nowMs);
    assert.equal(stats.scrubbedTasks, 2);

    const delta = await repo2.applyAndPullDeltas({
      userId: 'u-ret-hlc-client',
      syncKey,
      listIds: [listId],
      clientLists: [],
      clientTasks: [],
      sinceHlc: preCleanupCursorHlc,
    });
    assert.ok(delta.cursorHlc);
    assert.ok(compareHlc(delta.cursorHlc, preCleanupCursorHlc) > 0);

    const scrubbedDrifted = delta.serverTasks.find((t) => t.id === 'task-drifted-fields');
    const scrubbedOld = delta.serverTasks.find((t) => t.id === 'task-old-in-drifted-ws');
    assert.ok(scrubbedDrifted, 'drifted scrubbed tombstone must appear in incremental delta pull');
    assert.ok(scrubbedOld, 'old scrubbed tombstone in drifted workspace must appear in incremental delta pull');
    assert.ok(compareHlc(scrubbedDrifted.hlc, preCleanupCursorHlc) > 0);
    assert.ok(compareHlc(scrubbedOld.hlc, preCleanupCursorHlc) > 0);

    for (const [localTask, serverScrubbed] of [
      [localDrifted, scrubbedDrifted],
      [localOldInDriftedWs, scrubbedOld],
    ] as const) {
      const merged = mergeTaskLww(localTask, serverScrubbed);
      assert.equal(merged.title, '');
      assert.equal(merged.note, '');
      assert.equal(merged.steps.length, 0);
      assert.equal(merged.dueDate, null);
      assert.equal(merged.reminderAt, null);
      assert.equal(merged.myDayDate, null);
      assert.equal(merged.starred, false);
      assert.equal(merged.assignee, null);
    }

    // Stale client push with un-scrubbed copies must not resurrect scrubbed fields on server
    await repo2.applyAndPullDeltas({
      userId: 'u-ret-hlc-client',
      syncKey,
      listIds: [listId],
      clientLists: [],
      clientTasks: [localDrifted, localOldInDriftedWs],
    });
    const afterStalePush = await repo2.applyAndPullDeltas({
      userId: 'u-ret-hlc-client',
      syncKey,
      listIds: [listId],
      clientLists: [],
      clientTasks: [],
      sinceHlc: null,
    });
    const serverDriftedAfter = afterStalePush.serverTasks.find(
      (t) => t.id === 'task-drifted-fields',
    );
    const serverOldAfter = afterStalePush.serverTasks.find(
      (t) => t.id === 'task-old-in-drifted-ws',
    );
    assert.equal(serverDriftedAfter?.title, '');
    assert.equal(serverDriftedAfter?.note, '');
    assert.equal(serverOldAfter?.title, '');
    assert.equal(serverOldAfter?.note, '');

    // Explicit future nowMs must be honored by serverClock
    const futureCleanupMs = nowMs + 30 * 86_400_000;
    await repo2.applyAndPullDeltas({
      userId: 'u-ret-hlc-client',
      syncKey,
      listIds: [listId],
      clientLists: [],
      clientTasks: [
        makeTask('task-future-nowms', formatHlc(nowMs - 1000, 0, 'aa-client'), {
          listId,
          title: 'Future nowMs cleanup',
          deletedAt: tenDaysAgoIso,
        }),
      ],
    });
    const stats2 = repo2.cleanupExpiredData(futureCleanupMs);
    assert.equal(stats2.scrubbedTasks, 1);
    const afterFuturePull = await repo2.applyAndPullDeltas({
      userId: 'u-ret-hlc-client',
      syncKey,
      listIds: [listId],
      clientLists: [],
      clientTasks: [],
      sinceHlc: null,
    });
    const futureScrubbed = afterFuturePull.serverTasks.find((t) => t.id === 'task-future-nowms');
    assert.ok(futureScrubbed);
    assert.ok(parseHlc(futureScrubbed.hlc).wallMs >= futureCleanupMs);
  } finally {
    try {
      repo1.close();
    } catch {
      // already closed
    }
    repo2?.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('incremental delta pull delivers lagging guest writes to owner even when owner private list has newer HLC', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  try {
    const ownerKey = 'pling-owner-lag-test-1111';
    const guestKey = 'pling-guest-lag-test-2222';
    const unrelatedKey = 'pling-unrelated-lag-9999';
    const inviteToken = 'inv-lag-test-token-123456';
    const sharedListId = 'list-shared-lag';
    const ownerPrivateListId = 'list-private-lag';
    const unrelatedListId = 'list-unrelated-lag';

    // Unrelated workspace D has a far-ahead HLC (t=9000) that must never affect A/B
    await repo.applyAndPullDeltas({
      userId: 'u-unrelated',
      syncKey: unrelatedKey,
      listIds: [unrelatedListId],
      clientLists: [makeList(unrelatedListId, formatHlc(9000, 0, 'u-d'))],
      clientTasks: [
        makeTask('t-unrelated', formatHlc(9000, 1, 'u-d'), {
          listId: unrelatedListId,
          title: 'Unrelated future task',
        }),
      ],
    });

    // Owner A shares list at t=1000, then writes to a private list at t=5000
    await repo.applyAndPullDeltas({
      userId: 'u-owner',
      syncKey: ownerKey,
      listIds: [sharedListId, ownerPrivateListId],
      clientLists: [
        makeList(sharedListId, formatHlc(1000, 0, 'owner'), {
          title: 'Shared Shopping',
          shared: true,
          inviteToken,
        }),
        makeList(ownerPrivateListId, formatHlc(1000, 1, 'owner'), {
          title: 'Private',
        }),
      ],
      clientTasks: [
        makeTask('t-shared-existing', formatHlc(1000, 2, 'owner'), {
          listId: sharedListId,
          title: 'Milk',
        }),
      ],
    });

    const ownerPullBeforeGuest = await repo.applyAndPullDeltas({
      userId: 'u-owner',
      syncKey: ownerKey,
      listIds: [sharedListId, ownerPrivateListId],
      clientLists: [],
      clientTasks: [
        makeTask('t-owner-private', formatHlc(5000, 0, 'owner'), {
          listId: ownerPrivateListId,
          title: 'Private newer task',
        }),
      ],
      sinceHlc: null,
    });
    const ownerCursorHlc = ownerPullBeforeGuest.cursorHlc!;
    assert.ok(ownerCursorHlc);
    assert.equal(parseHlc(ownerCursorHlc).wallMs, 5000);

    // Guest B (lagging clock at t=2000 < 5000) creates a task and edits t-shared-existing
    await repo.applyAndPullDeltas({
      userId: 'u-guest',
      syncKey: guestKey,
      inviteTokens: { [sharedListId]: inviteToken },
      listIds: [sharedListId],
      clientLists: [],
      clientTasks: [
        makeTask('t-guest-new', formatHlc(2000, 0, 'guest'), {
          listId: sharedListId,
          title: 'Oat milk',
        }),
        makeTask('t-shared-existing', formatHlc(2000, 1, 'guest'), {
          listId: sharedListId,
          title: 'Organic milk',
          completed: true,
          completedAt: '2027-01-02T10:00:00.000Z',
        }),
      ],
      sinceHlc: null,
    });

    // Owner A's incremental delta pull with sinceHlc = ownerCursorHlc (t=5000) must receive B's writes
    const ownerDelta = await repo.applyAndPullDeltas({
      userId: 'u-owner',
      syncKey: ownerKey,
      listIds: [sharedListId, ownerPrivateListId],
      clientLists: [],
      clientTasks: [],
      sinceHlc: ownerCursorHlc,
    });
    const pulledNew = ownerDelta.serverTasks.find((t) => t.id === 't-guest-new');
    const pulledEdited = ownerDelta.serverTasks.find((t) => t.id === 't-shared-existing');
    assert.ok(pulledNew, 'Owner delta pull must include lagging guest new task');
    assert.equal(pulledNew.title, 'Oat milk');
    assert.ok(compareHlc(pulledNew.hlc, ownerCursorHlc) > 0);
    assert.ok(parseHlc(pulledNew.hlc).wallMs < 9000, 'Unrelated workspace HLC must not leak');
    assert.ok(pulledEdited, 'Owner delta pull must include lagging guest edit');
    assert.equal(pulledEdited.title, 'Organic milk');
    assert.equal(pulledEdited.completed, true);
    assert.ok(compareHlc(pulledEdited.hlc, ownerCursorHlc) > 0);
  } finally {
    repo.close();
  }
});
