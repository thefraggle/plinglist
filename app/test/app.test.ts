import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  ANDROID_PLAY_STORE_URL,
  APTABASE_APP_KEY,
  APTABASE_HOST,
  DEFAULT_SERVER_URL,
  IOS_APP_STORE_REVIEW_URL,
  OFFICIAL_APP_ORIGIN,
  detectNativeOsInfo,
  extractInviteTokenFromInput,
  extractSyncKeyFromInput,
  getDefaultServerUrl,
  getShareBaseOrigin,
  getStoreRateUrl,
  isNativeShellOrigin,
  isOfficialCloudOrigin,
  normalizeServerUrl,
} from '../src/config.ts';
import {
  LOCALE_META,
  SUPPORTED_LOCALES,
  TRANSLATIONS,
  ensureLocaleLoaded,
  resolvePreferredLocale,
  t,
} from '../src/i18n.ts';
import { CHIME_MASTER_GAIN, resolveCompletionSoundSource } from '../src/audio.ts';
import {
  PlinglistStore,
  RealtimeSyncBridge,
  SharedListLimitError,
  generateSyncKey,
  getLocalIsoDate,
  type EventSourceLike,
  type StorageLike,
} from '../src/store.ts';
import { deriveSyncTopic } from '../../packages/core/src/index.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

test('i18n dictionaries have 100% key parity between en and de', () => {
  const enKeys = Object.keys(TRANSLATIONS.en).sort();
  const deKeys = Object.keys(TRANSLATIONS.de).sort();

  assert.deepEqual(deKeys, enKeys);
  assert.equal(t('de', 'nav.myDay'), 'Mein Tag');
  assert.equal(t('en', 'nav.myDay'), 'My Day');
  assert.equal(t('de', 'toast.plingDone'), 'Pling. Done.');
  assert.equal(t('en', 'toast.plingDone'), 'Pling. Done.');
  assert.equal(
    t('de', 'task.emptyView'),
    'Pling. Done. Alles erledigt. Bereit für neue Aufgaben.',
  );
  assert.equal(
    t('en', 'task.emptyView'),
    'Pling. Done. Nothing open here. Ready when you are.',
  );
  assert.match(t('de', 'legal.copyrightBody'), /Microsoft Corporation/i);
  assert.match(t('en', 'legal.copyrightBody'), /Microsoft Corporation/i);
  assert.match(t('de', 'legal.priv2Body'), /Apple.*Google|Push-Server/i);
  assert.match(t('en', 'legal.priv2Body'), /Apple.*Google|push server/i);
  assert.match(t('de', 'legal.priv3Body'), /30-Tage|30 Tage|Snapshots/i);
  assert.match(t('en', 'legal.priv3Body'), /30-day|snapshots/i);
  assert.match(t('de', 'help.step1Body'), /Geplant.*Mir zugewiesen/i);
  assert.match(t('en', 'help.step1Body'), /Planned.*Assigned to me/i);
  assert.match(t('de', 'help.step2Body'), /@Name/i);
  assert.match(t('en', 'help.step2Body'), /@name/i);
  assert.match(t('de', 'help.step4Body'), /7 Tage/i);
  assert.match(t('en', 'help.step4Body'), /7 days/i);
  assert.match(t('de', 'help.step4Body'), /outlook\.live\.com.*account\.microsoft\.com\/privacy/i);
  assert.match(t('en', 'help.step4Body'), /outlook\.live\.com.*account\.microsoft\.com\/privacy/i);
  assert.match(t('de', 'importer.description'), /outlook\.live\.com.*account\.microsoft\.com\/privacy/i);
  assert.match(t('en', 'importer.description'), /outlook\.live\.com.*account\.microsoft\.com\/privacy/i);
  assert.match(t('de', 'help.tipsBody'), /#tags.*Ordner/i);
  assert.match(t('en', 'help.tipsBody'), /#tags.*folders/i);
  assert.ok(t('de', 'search.toggle').length > 0);
  assert.ok(t('en', 'search.toggle').length > 0);
  assert.ok(t('de', 'search.createFromQuery').includes('{query}'));
  assert.ok(t('en', 'search.createFromQuery').includes('{query}'));
  assert.match(t('de', 'settings.telemetryHint'), /App-Starts.*Funktionsaufrufe.*Sync-Keys/i);
  assert.match(t('en', 'settings.telemetryHint'), /app starts.*feature actions.*Sync Keys/i);
});

test('normalizeServerUrl defaults to official API and validates self-hosted URLs', () => {
  assert.equal(normalizeServerUrl(), DEFAULT_SERVER_URL);
  assert.equal(normalizeServerUrl('  '), DEFAULT_SERVER_URL);
  assert.equal(
    normalizeServerUrl('https://todo.example.org///'),
    'https://todo.example.org',
  );
  assert.equal(
    normalizeServerUrl('http://localhost:3001/'),
    'http://localhost:3001',
  );
  assert.throws(() => normalizeServerUrl('ftp://invalid.example.com'));
  assert.throws(() => normalizeServerUrl('not-a-url'));
});

test('getDefaultServerUrl resolves same-origin HTTP(S) URLs and falls back for non-web origins', () => {
  assert.equal(getDefaultServerUrl('https://plinglist.app/'), 'https://plinglist.app');
  assert.equal(getDefaultServerUrl('http://localhost:3001'), 'http://localhost:3001');
  assert.equal(getDefaultServerUrl('capacitor://localhost'), DEFAULT_SERVER_URL);
  assert.equal(getDefaultServerUrl(undefined), DEFAULT_SERVER_URL);
});

test('public audio defaults to CC0 synth unless brand overlay is applied', () => {
  assert.equal(CHIME_MASTER_GAIN, 0.5);
  assert.equal(resolveCompletionSoundSource(false), 'cc0-synth');
  assert.equal(resolveCompletionSoundSource(true), 'brand-overlay');
});

test('PlinglistStore persists tasks, steps, and spawns next recurring occurrence on completion', () => {
  const storage = createMemoryStorage();
  const store = new PlinglistStore({ storage, locale: 'de' });

  const task = store.addTask({
    title: 'Müll rausbringen',
    listId: store.getDefaultTasksListId(),
    dueDate: '2026-11-23',
    recurrence: 'weekly',
    myDayDate: '2026-11-23',
  });
  store.addTaskStep(task.id, 'Gelber Sack');
  store.toggleTaskStep(task.id, task.steps[0].id);

  const { completedTask, nextRecurringTask } = store.toggleTaskCompleted(task.id, '2026-11-23');
  assert.equal(completedTask.completed, true);
  assert.ok(nextRecurringTask);
  assert.equal(nextRecurringTask.completed, false);
  assert.equal(nextRecurringTask.dueDate, '2026-11-30');

  const reloaded = new PlinglistStore({ storage });
  assert.equal(reloaded.tasks.length, 2);
  assert.equal(reloaded.tasks.find((item) => item.id === task.id)?.steps[0].completed, true);
});

test('PlinglistStore auto-detects Wunderlist & MS To Do JSON imports and generates list share links', () => {
  const storage = createMemoryStorage();
  const store = new PlinglistStore({ storage, locale: 'en' });

  const customList = store.addList('Family');
  const { inviteUrl, list } = store.shareList(customList.id);
  assert.equal(list.shared, true);
  assert.match(inviteUrl, /^https:\/\/api\.plinglist\.app\/join\/inv-/);

  const wlStats = store.importJson(
    JSON.stringify({
      data: {
        lists: [{ id: 1, title: 'Wunderlist Import' }],
        tasks: [{ id: 10, list_id: 1, title: 'Old task', starred: true }],
        subtasks: [],
        notes: [],
      },
    }),
  );
  assert.equal(wlStats.importedLists, 1);
  assert.equal(wlStats.importedTasks, 1);

  const msStats = store.importJson(
    JSON.stringify({
      lists: [
        {
          id: 'ms1',
          displayName: 'MS To Do Import',
          tasks: [{ id: 't1', title: 'Migrate before June 2027' }],
        },
      ],
    }),
  );
  assert.equal(msStats.importedLists, 1);
  assert.equal(msStats.importedTasks, 1);
});

import type { AddressInfo } from 'node:net';
import { loadServerConfig } from '../../server/src/config.ts';
import { createServerApp } from '../../server/src/index.ts';
import { SqliteSyncRepository } from '../../server/src/sqlite-repo.ts';

test('end-to-end shared list sync between two devices via SqliteSyncRepository HTTP API', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  const server = createServerApp(loadServerConfig({ PORT: '0' }), repo);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const serverUrl = `http://127.0.0.1:${port}`;

    const storeA = new PlinglistStore({
      storage: createMemoryStorage(),
      locale: 'de',
      nodeId: 'device-a',
      serverUrl,
    });
    const familyList = storeA.addList('Familie');
    const { list: sharedList } = storeA.shareList(familyList.id);
    const breadTask = storeA.addTask({ title: 'Brot holen', listId: sharedList.id });

    const pushA = await storeA.syncWithServer();
    assert.equal(pushA.synced, true);

    const storeB = new PlinglistStore({
      storage: createMemoryStorage(),
      locale: 'de',
      nodeId: 'device-b',
      serverUrl,
    });
    const joined = await storeB.joinSharedListByToken(sharedList.inviteToken!);
    assert.equal(joined.title, 'Familie');

    const pulledTask = storeB.tasks.find((item) => item.id === breadTask.id);
    assert.ok(pulledTask);
    assert.equal(pulledTask.title, 'Brot holen');

    storeB.toggleTaskCompleted(breadTask.id, '2026-11-23');
    const pushB = await storeB.syncWithServer();
    assert.equal(pushB.synced, true);

    const pullA = await storeA.syncWithServer();
    assert.equal(pullA.synced, true);
    assert.equal(storeA.tasks.find((item) => item.id === breadTask.id)?.completed, true);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }
});

test('zero-auth syncKey pairs two devices without accounts and store imports CSV exports', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  const server = createServerApp(loadServerConfig({ PORT: '0' }), repo);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const serverUrl = `http://127.0.0.1:${port}`;

    const phone = new PlinglistStore({
      storage: createMemoryStorage(),
      locale: 'de',
      nodeId: 'phone-1',
      serverUrl,
    });
    const csvStats = phone.importJson(
      'Betreff;Liste;Erledigt;Priorität\nReisepass erneuern;Reisen;nein;hoch',
    );
    assert.equal(csvStats.importedLists, 1);
    assert.equal(csvStats.importedTasks, 1);
    assert.equal((await phone.syncWithServer()).synced, true);

    const laptop = new PlinglistStore({
      storage: createMemoryStorage(),
      locale: 'de',
      nodeId: 'laptop-1',
      serverUrl,
    });
    laptop.setSyncKey(phone.syncKey);
    const syncRes = await laptop.syncWithServer();
    assert.equal(syncRes.synced, true);
    assert.ok(laptop.lists.some((l) => l.title === 'Reisen'));
    assert.ok(laptop.tasks.some((t) => t.title === 'Reisepass erneuern' && t.starred));
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }
});

test('store generates direct app invite URLs (?join=) and self-pairing URLs (?pair=)', () => {
  const store = new PlinglistStore({
    storage: createMemoryStorage(),
    locale: 'de',
    syncKey: 'pling-test-pair-9999',
  });
  const list = store.addList('Reise');
  const { inviteUrl, list: shared } = store.shareList(list.id, 'https://plinglist.app');
  assert.equal(
    inviteUrl,
    `https://plinglist.app/?join=${encodeURIComponent(shared.inviteToken!)}`,
  );
  assert.equal(
    store.getPairingUrl('https://plinglist.app/'),
    'https://plinglist.app/?pair=pling-test-pair-9999',
  );
});

test('build-app produces every asset precached in sw.js', () => {
  const rootDir = path.resolve(import.meta.dirname, '..', '..');
  const buildScript = path.join(rootDir, 'scripts', 'build-app.mjs');
  execFileSync(process.execPath, [buildScript], { cwd: rootDir, stdio: 'pipe' });

  const swSource = fs.readFileSync(path.join(rootDir, 'app', 'sw.js'), 'utf8');
  const assetsMatch = swSource.match(/const ASSETS\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(assetsMatch, 'Expected ASSETS array in app/sw.js');

  const assetEntries = Array.from(assetsMatch[1].matchAll(/['"]([^'"]+)['"]/g), (m) => m[1]);
  assert.ok(assetEntries.includes('./app/src/store.js'), 'sw.js must precache store.js');
  assert.ok(
    assetEntries.includes('./packages/core/src/index.js'),
    'sw.js must precache core index.js',
  );

  const distDir = path.join(rootDir, 'app', 'dist');
  for (const entry of assetEntries) {
    if (entry === './') continue;
    const relPath = entry.replace(/^\.\//, '');
    const absPath = path.join(distDir, relPath);
    assert.ok(fs.existsSync(absPath), `Missing built asset for sw.js precache: ${relPath}`);
  }
});

test('PlinglistStore renames and soft-deletes custom lists while protecting the default tasks system list', () => {
  const storage = createMemoryStorage();
  const store = new PlinglistStore({ storage, locale: 'de' });
  const initialLists = store.getActiveLists();
  assert.equal(initialLists.length, 2);

  const defaultTasksId = store.getDefaultTasksListId();
  assert.equal(store.isSystemTasksList('list-tasks'), true);
  assert.equal(store.isSystemTasksList(defaultTasksId), true);
  assert.throws(() => store.renameList(defaultTasksId, 'Andere Inbox'));
  assert.throws(() => store.deleteList(defaultTasksId));
  assert.throws(() => store.shareList(defaultTasksId));

  const custom = store.addList('Projekt X');
  assert.equal(store.isSystemTasksList(custom.id), false);
  const taskInCustom = store.addTask({ title: 'Spec lesen', listId: custom.id });

  const renamed = store.renameList(custom.id, '  Projekt Y  ');
  assert.equal(renamed.title, 'Projekt Y');
  assert.throws(() => store.renameList(custom.id, '   '));

  store.deleteList(custom.id);
  assert.equal(
    store.getActiveLists().some((l) => l.id === custom.id),
    false,
  );
  const deletedList = store.lists.find((l) => l.id === custom.id);
  assert.ok(deletedList?.deletedAt);
  const deletedTask = store.tasks.find((t) => t.id === taskInCustom.id);
  assert.ok(deletedTask?.deletedAt);

  // Seeded groceries list can be deleted, while default tasks list remains protected
  const groceriesList = store.getActiveLists().find((l) => l.id !== defaultTasksId)!;
  store.deleteList(groceriesList.id);
  assert.equal(store.getActiveLists().length, 1);
  assert.equal(store.getActiveLists()[0].id, defaultTasksId);
  assert.throws(() => store.deleteList(defaultTasksId));
});

test('PlinglistStore supports read-only getInviteUrl and unshareList with server token invalidation', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  const server = createServerApp(loadServerConfig({ PORT: '0' }), repo);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const serverUrl = `http://127.0.0.1:${port}`;
    const store = new PlinglistStore({
      storage: createMemoryStorage(),
      locale: 'de',
      serverUrl,
    });

    const list = store.addList('Urlaub');
    store.addTask({ title: 'Hotel buchen', listId: list.id });
    assert.equal(store.getInviteUrl(list.id, 'https://plinglist.app'), null);

    const { inviteUrl, list: shared } = store.shareList(list.id, 'https://plinglist.app');
    const token = shared.inviteToken!;
    assert.equal(store.getInviteUrl(list.id, 'https://plinglist.app'), inviteUrl);
    assert.equal((await store.syncWithServer()).synced, true);
    assert.ok(await repo.resolveInviteToken(token));

    const guestStore = new PlinglistStore({
      storage: createMemoryStorage(),
      locale: 'de',
      serverUrl,
    });
    await guestStore.joinSharedListByToken(token);
    assert.equal(
      guestStore.getActiveLists().some((l) => l.id === list.id),
      true,
    );
    assert.ok(guestStore.tasks.some((t) => t.title === 'Hotel buchen' && t.listId === list.id));

    // Actively shared list cannot be deleted until unshared
    assert.throws(() => store.deleteList(list.id));

    const unshared = store.unshareList(list.id);
    assert.equal(unshared.shared, false);
    assert.equal(unshared.inviteToken, null);
    assert.equal(store.getInviteUrl(list.id, 'https://plinglist.app'), null);

    assert.equal((await store.syncWithServer()).synced, true);
    assert.equal(await repo.resolveInviteToken(token), null);

    // Guest loses the revoked shared list and its tasks upon next sync
    const guestSync = await guestStore.syncWithServer();
    assert.equal(guestSync.revokedLists, 1);
    assert.equal(
      guestStore.lists.some((l) => l.id === list.id),
      false,
    );
    assert.equal(
      guestStore.tasks.some((t) => t.listId === list.id),
      false,
    );

    store.deleteList(list.id);
    assert.equal(
      store.getActiveLists().some((item) => item.id === list.id),
      false,
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }
});

test('pairing consolidates legacy list-tasks/list-groceries without duplicates and syncs older tasks', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  const server = createServerApp(loadServerConfig({ PORT: '0' }), repo);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const serverUrl = `http://127.0.0.1:${port}`;

    // Simulate Browser A having legacy v0.1.1 localStorage with older timestamps & list-tasks/list-groceries IDs
    const legacyStorage = createMemoryStorage();
    legacyStorage.setItem(
      'plinglist.local.v1',
      JSON.stringify({
        version: 1,
        userId: 'usr-legacy-a',
        syncKey: 'pling-main-1111',
        cursorHlc: null,
        locale: 'de',
        serverUrl,
        soundEnabled: true,
        lists: [
          {
            id: 'list-tasks',
            title: 'Aufgaben',
            shared: true,
            inviteToken: 'inv-old',
            createdAt: '2026-11-23T08:00:00Z',
            updatedAt: '2026-11-23T08:00:00Z',
            deletedAt: null,
            hlc: '001795450000000:00000:web-local',
          },
          {
            id: 'list-groceries',
            title: 'Einkauf',
            shared: false,
            inviteToken: null,
            createdAt: '2026-11-23T08:00:00Z',
            updatedAt: '2026-11-23T08:00:00Z',
            deletedAt: null,
            hlc: '001795450000000:00000:web-local',
          },
        ],
        tasks: [
          {
            id: 'task-old-1',
            listId: 'list-tasks',
            title: 'Alter Task 1',
            completed: false,
            completedAt: null,
            starred: true,
            myDayDate: null,
            dueDate: null,
            reminderAt: null,
            recurrence: null,
            note: '',
            steps: [],
            createdAt: '2026-11-23T08:01:00Z',
            updatedAt: '2026-11-23T08:01:00Z',
            deletedAt: null,
            hlc: '001795450001000:00000:web-local',
          },
          {
            id: 'task-old-2',
            listId: 'list-tasks',
            title: 'Alter Task 2',
            completed: false,
            completedAt: null,
            starred: false,
            myDayDate: null,
            dueDate: '2026-11-25',
            reminderAt: null,
            recurrence: null,
            note: '',
            steps: [],
            createdAt: '2026-11-23T08:02:00Z',
            updatedAt: '2026-11-23T08:02:00Z',
            deletedAt: null,
            hlc: '001795450002000:00000:web-local',
          },
        ],
      }),
    );

    const browserA = new PlinglistStore({
      storage: legacyStorage,
      locale: 'de',
      serverUrl,
    });

    // Browser B (Incognito) opens with ?pair=pling-main-1111 and syncs BEFORE Browser A pushes
    const browserB = new PlinglistStore({
      storage: createMemoryStorage(),
      locale: 'de',
      serverUrl,
      syncKey: 'pling-main-1111',
    });
    assert.equal((await browserB.syncWithServer()).synced, true);

    // Browser A syncs (pushes consolidated tasks/lists and pulls any B state)
    assert.equal((await browserA.syncWithServer()).synced, true);
    // Browser B syncs again and must pull Browser A's older tasks cleanly without duplicating default lists
    assert.equal((await browserB.syncWithServer()).synced, true);

    assert.equal(browserA.getActiveLists().length, 2);
    assert.equal(browserB.getActiveLists().length, 2);
    assert.equal(browserB.tasks.length, 2);
    assert.ok(browserB.tasks.some((t) => t.title === 'Alter Task 1' && t.starred));
    assert.ok(browserB.tasks.some((t) => t.title === 'Alter Task 2' && t.dueDate === '2026-11-25'));
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }
});

test('PlinglistStore persists preferences, controls addTask insertion order, and excludes system list in getCustomLists', () => {
  const storage = createMemoryStorage();
  const store = new PlinglistStore({ storage, locale: 'de' });
  const defaultId = store.getDefaultTasksListId();

  assert.equal(
    store.getCustomLists().some((l) => l.id === defaultId),
    false,
  );
  assert.equal(store.getCustomLists().length, 1);

  store.addTask({ title: 'First', listId: defaultId });
  store.addTask({ title: 'SecondTop', listId: defaultId });
  assert.deepEqual(
    store.tasks.map((t) => t.title),
    ['SecondTop', 'First'],
  );

  store.setPreferences({ addNewTasksOnTop: false, showAllSmartList: true });
  store.addTask({ title: 'ThirdBottom', listId: defaultId });
  assert.deepEqual(
    store.tasks.map((t) => t.title),
    ['SecondTop', 'First', 'ThirdBottom'],
  );

  const reloaded = new PlinglistStore({ storage });
  assert.equal(reloaded.preferences.addNewTasksOnTop, false);
  assert.equal(reloaded.preferences.showAllSmartList, true);
  assert.equal(reloaded.preferences.moveStarredToTop, true);
  assert.equal(reloaded.preferences.folderFocus, '');
  assert.equal(reloaded.preferences.theme, 'system');

  reloaded.setPreferences({ folderFocus: 'exclude:Privat', theme: 'oled' });
  const reloadedFocus = new PlinglistStore({ storage });
  assert.equal(reloadedFocus.preferences.folderFocus, 'exclude:Privat');
  assert.equal(reloadedFocus.preferences.theme, 'oled');

  reloadedFocus.setPreferences({ theme: 'invalid-theme' as never });
  assert.equal(reloadedFocus.preferences.theme, 'system');
});

test('PlinglistStore supports list folders, list duplication, clearing completed tasks, assignees, and task drag reordering', () => {
  const store = new PlinglistStore({ storage: createMemoryStorage(), locale: 'de' });
  const workList = store.addList('Work / Q3 Workshop');
  assert.equal(workList.folder, 'Work');
  assert.equal(workList.title, 'Q3 Workshop');
  assert.deepEqual(store.getListFolders(), ['Work']);

  const wt1 = store.addTask({ title: 'Book venue #events', listId: workList.id, assignee: '@Daniel' });
  const wt2 = store.addTask({ title: 'Send invites', listId: workList.id });
  store.toggleTaskCompleted(wt1.id, '2026-11-26');
  const dup = store.duplicateList(workList.id, 'Q4 Workshop');
  assert.equal(dup.folder, 'Work');
  const dupTasks = store.tasks.filter((t) => t.listId === dup.id && t.deletedAt === null);
  assert.equal(dupTasks.length, 2);
  assert.equal(dupTasks.every((t) => !t.completed), true);
  assert.ok(dupTasks.some((t) => t.assignee === 'Daniel'));

  const clearedCount = store.clearCompletedTasks(workList.id);
  assert.equal(clearedCount, 1);
  assert.equal(store.getDeletedTasks().some((t) => t.id === wt1.id), true);

  assert.equal(
    store.moveTaskOrder(dupTasks[1].id, dupTasks[0].id, [dupTasks[0].id, dupTasks[1].id]),
    true,
  );
  assert.equal(dupTasks[1].position, 0);
  assert.equal(dupTasks[0].position, 1);
  assert.ok(wt2.id);

  const slashList = store.addList('OPM / Credera', null);
  assert.equal(slashList.title, 'OPM / Credera');
  assert.equal(slashList.folder, null);

  const extraList = store.addList('Private', null);
  const defaultTasksId = store.getDefaultTasksListId();
  assert.equal(store.moveListOrder(slashList.id, defaultTasksId), false);
  assert.equal(store.moveListOrder(defaultTasksId, slashList.id), false);
  assert.equal(store.moveListOrder(extraList.id, slashList.id), true);

  const customOrder = store.getCustomLists().map((l) => l.id);
  assert.ok(customOrder.indexOf(extraList.id) < customOrder.indexOf(slashList.id));

  assert.equal(store.setListFolder(slashList.id, 'Clients')?.folder, 'Clients');
  assert.equal(store.setListFolder(slashList.id, null)?.folder, null);
  assert.equal(store.setListFolder(defaultTasksId, 'Work'), null);

  // Touch/button list reordering within siblings
  assert.equal(store.nudgeListOrder(slashList.id, 'up'), true);
  assert.equal(store.nudgeListOrder(defaultTasksId, 'up'), false);

  // Free tier allows sharing 1 own list with readOnly option
  const roStore = new PlinglistStore({ storage: createMemoryStorage(), locale: 'de' });
  const freeRoList = roStore.addList('Nur Lesen', null);
  const { inviteUrl: freeRoUrl } = roStore.shareList(freeRoList.id, 'https://plinglist.app', {
    readOnly: true,
  });
  assert.match(freeRoUrl, /\?join=inv-ro-/);

  // purgeExpiredTrash persists scrubbed state when items expire
  const trashStorage = createMemoryStorage();
  const trashStore = new PlinglistStore({ storage: trashStorage, locale: 'de' });
  const tempList = trashStore.addList('Alt', null);
  const oldTask = trashStore.addTask({ title: 'Veraltet', listId: tempList.id });
  trashStore.deleteTask(oldTask.id);
  const futureMs = Date.now() + 8 * 86_400_000;
  assert.equal(trashStore.purgeExpiredTrash(futureMs), 1);
  const reloadedTrash = new PlinglistStore({ storage: trashStorage, locale: 'de' });
  assert.equal(reloadedTrash.tasks.find((t) => t.id === oldTask.id)?.title, '');
});

test('PlinglistStore auto-migrates legacy api.plinglist.app serverUrl to same-origin in web context', () => {
  const storage = createMemoryStorage();
  storage.setItem(
    'plinglist.local.v1',
    JSON.stringify({
      version: 1,
      locale: 'de',
      serverUrl: DEFAULT_SERVER_URL,
      soundEnabled: true,
      lists: [
        {
          id: 'list-tasks-abc',
          title: 'Aufgaben',
          shared: false,
          inviteToken: null,
          createdAt: '2026-11-23T08:00:00Z',
          updatedAt: '2026-11-23T08:00:00Z',
          deletedAt: null,
          hlc: '001795450000000:00000:web-local',
        },
      ],
      tasks: [],
    }),
  );

  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: { location?: { origin?: string } } }).window = {
    location: { origin: 'https://plinglist.app' },
  };
  try {
    const store = new PlinglistStore({ storage });
    assert.equal(store.serverUrl, 'https://plinglist.app');
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }

  const rootDir = path.resolve(import.meta.dirname, '..', '..');
  const html = fs.readFileSync(path.join(rootDir, 'app', 'index.html'), 'utf8');
  assert.match(html, /data-settings-tab="general"/);
  assert.match(html, /data-settings-tab="lists"/);
  assert.match(html, /data-settings-tab="sync"/);
  assert.match(html, /id="settingsSyncKeyInput"[^>]*readonly/);
  assert.match(html, /id="editSettingsSyncKeyBtn"/);
  assert.match(html, /id="helpDialog"/);
  assert.match(html, /id="legalDialog"/);
  assert.match(html, /data-legal-tab="imprint"/);
  assert.match(html, /data-legal-tab="privacy"/);
  assert.match(html, /id="openImprintBtn"/);
  assert.match(html, /id="openPrivacyBtn"/);
  assert.match(html, /id="settingsTelemetryCheckbox"/);
  assert.match(html, /id="settingsTelemetryHint"/);
  assert.match(html, /id="settingsSyncEnabledCheckbox"/);
  assert.match(html, /id="deleteWorkspaceBtn"/);
  assert.match(html, /id="toggleSearchBtn"/);
  assert.match(html, /id="searchRow"[^>]*hidden/);
  assert.match(html, /id="taskSearchInput"/);
  assert.match(html, /class="quick-add-plus-icon"/);
  assert.match(html, /id="emptySearchRescueRow"/);
  assert.match(html, /id="createFromSearchBtn"/);
  assert.match(html, /id="detailListSelect"/);
  assert.match(html, /id="joinSharedListForm"/);
  assert.match(html, /id="joinSharedListInput"/);
  assert.match(html, /id="joinSharedListBtn"/);
  assert.match(html, /apple-mobile-web-app-capable/);
  assert.match(html, /role="tabpanel"/);
  const pkg = JSON.parse(
    fs.readFileSync(path.resolve(import.meta.dirname, '../../package.json'), 'utf8'),
  ) as { version: string };
  assert.ok(t('de', 'settings.aboutFooter').includes(`v${pkg.version}`));
  assert.equal(APTABASE_HOST, 'https://telemetry-apps.goork.de');
  assert.equal(APTABASE_APP_KEY, 'A-SH-5202606573');
  assert.deepEqual(
    detectNativeOsInfo('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', 0),
    { osName: 'Windows', osVersion: '10/11' },
  );
});

test('telemetry is configurable on official cloud origin (plinglist.app) and permanently disabled on self-hosted origins', () => {
  assert.equal(isOfficialCloudOrigin('https://plinglist.app'), true);
  assert.equal(isOfficialCloudOrigin('https://www.plinglist.app'), true);
  assert.equal(isOfficialCloudOrigin('http://localhost:3001'), false);
  assert.equal(isOfficialCloudOrigin('https://todo.example.com'), false);

  const prevWindow = (globalThis as { window?: unknown }).window;
  try {
    (globalThis as { window?: { location?: { origin?: string } } }).window = {
      location: { origin: 'https://todo.example.com' },
    };
    const selfHosted = new PlinglistStore({ storage: createMemoryStorage() });
    assert.equal(selfHosted.isTelemetrySupported(), false);
    assert.equal(selfHosted.isTelemetryActive(), false);
    selfHosted.setPreferences({ telemetryEnabled: true });
    assert.equal(selfHosted.preferences.telemetryEnabled, false);
    assert.equal(selfHosted.isTelemetryActive(), false);

    (globalThis as { window?: { location?: { origin?: string } } }).window = {
      location: { origin: 'https://plinglist.app' },
    };
    const officialCloud = new PlinglistStore({ storage: createMemoryStorage() });
    assert.equal(officialCloud.isTelemetrySupported(), true);
    assert.equal(officialCloud.isTelemetryActive(), true);
    officialCloud.setPreferences({ telemetryEnabled: false });
    assert.equal(officialCloud.preferences.telemetryEnabled, false);
    assert.equal(officialCloud.preferences.telemetryOptedOut, true);
    assert.equal(officialCloud.isTelemetryActive(), false);

    // Native Capacitor shells support telemetry when connected to official cloud, unless explicitly opted out
    for (const nativeOrigin of ['https://localhost', 'capacitor://localhost']) {
      (globalThis as { window?: { location?: { origin?: string } } }).window = {
        location: { origin: nativeOrigin },
      };
      const nativeStorage = createMemoryStorage();
      const nativeOfficial = new PlinglistStore({ storage: nativeStorage });
      assert.equal(nativeOfficial.isTelemetrySupported(), true);
      assert.equal(nativeOfficial.isTelemetryActive(), true);

      nativeOfficial.setPreferences({ telemetryEnabled: false });
      assert.equal(nativeOfficial.isTelemetryActive(), false);
      const nativeOptedOutReloaded = new PlinglistStore({ storage: nativeStorage });
      assert.equal(nativeOptedOutReloaded.isTelemetryActive(), false);

      // Simulate legacy native install that had telemetryEnabled=false without telemetryOptedOut flag
      const legacyStorage = createMemoryStorage();
      legacyStorage.setItem(
        'plinglist.local.v1',
        JSON.stringify({
          version: 1,
          locale: 'de',
          serverUrl: 'https://api.plinglist.app',
          soundEnabled: true,
          preferences: { telemetryEnabled: false },
          lists: [],
          tasks: [],
        }),
      );
      const migratedNative = new PlinglistStore({ storage: legacyStorage });
      assert.equal(migratedNative.isTelemetrySupported(), true);
      assert.equal(migratedNative.isTelemetryActive(), true);

      // Native shell pointing to custom self-hosted server disables telemetry
      const nativeSelfHosted = new PlinglistStore({
        storage: createMemoryStorage(),
        serverUrl: 'https://my-selfhosted.example.com',
      });
      assert.equal(nativeSelfHosted.isTelemetrySupported(), false);
      assert.equal(nativeSelfHosted.isTelemetryActive(), false);
    }
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('7-day trash retains deleted tasks/lists for recovery, scrubs on permanent delete or 7-day expiry, syncEnabled disables network sync, and deleteCloudAndResetLocal wipes state', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  const server = createServerApp(loadServerConfig({ PORT: '0' }), repo);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const serverUrl = `http://127.0.0.1:${port}`;
    const store = new PlinglistStore({
      storage: createMemoryStorage(),
      locale: 'de',
      serverUrl,
    });

    const list = store.addList('Sensibel');
    const task = store.addTask({
      title: 'Arzttermin vereinbaren',
      listId: list.id,
      dueDate: '2026-12-01',
      note: 'Versichertenkarte mitnehmen',
    });
    store.addTaskStep(task.id, 'Praxis anrufen');

    assert.equal((await store.syncWithServer()).synced, true);

    // Soft delete preserves content in 7-day trash and can be restored cleanly
    store.deleteTask(task.id);
    const softDeletedTask = store.tasks.find((t) => t.id === task.id)!;
    assert.ok(softDeletedTask.deletedAt);
    assert.equal(softDeletedTask.title, 'Arzttermin vereinbaren');
    assert.equal(store.getDeletedTasks().length, 1);

    const restored = store.restoreTask(task.id);
    assert.equal(restored.deletedAt, null);
    assert.equal(restored.title, 'Arzttermin vereinbaren');
    assert.equal(store.getDeletedTasks().length, 0);

    // Permanently deleting scrubs personal data from tombstones immediately
    store.deleteTask(task.id);
    store.permanentlyDeleteTask(task.id);
    const scrubbedTask = store.tasks.find((t) => t.id === task.id)!;
    assert.ok(scrubbedTask.deletedAt);
    assert.equal(scrubbedTask.title, '');
    assert.equal(scrubbedTask.note, '');
    assert.deepEqual(scrubbedTask.steps, []);
    assert.equal(scrubbedTask.dueDate, null);

    // Deleting a list keeps it in 7-day trash; emptyTrash scrubs; expired items (>7 days) auto-scrub
    const tempTask = store.addTask({ title: 'Liste retten', listId: list.id });
    store.deleteList(list.id);
    assert.equal(store.getDeletedLists().length, 1);
    store.restoreList(list.id);
    assert.equal(store.getActiveLists().some((l) => l.id === list.id), true);
    assert.equal(store.tasks.find((t) => t.id === tempTask.id)?.deletedAt, null);

    store.deleteList(list.id);
    const oldDeletedAt = new Date(Date.now() - 8 * 86_400_000).toISOString();
    const deletedListRef = store.lists.find((l) => l.id === list.id)!;
    deletedListRef.deletedAt = oldDeletedAt;
    const oldTask = store.tasks.find((t) => t.id === tempTask.id)!;
    oldTask.deletedAt = oldDeletedAt;
    assert.equal(store.getDeletedLists().length, 0);
    const purged = store.purgeExpiredTrash();
    assert.equal(purged, 2);
    assert.equal(deletedListRef.title, '');
    assert.equal(oldTask.title, '');

    // Delta push only sends changed items after first sync
    let capturedBody: { clientLists: unknown[]; clientTasks: unknown[] } | null = null;
    const spyFetch: typeof fetch = async (input, init) => {
      if (String(input).endsWith('/api/v1/sync') && init?.method === 'POST' && init.body) {
        capturedBody = JSON.parse(String(init.body)) as {
          clientLists: unknown[];
          clientTasks: unknown[];
        };
      }
      return fetch(input, init);
    };

    assert.equal((await store.syncWithServer(spyFetch)).synced, true);
    assert.ok((capturedBody?.clientTasks.length ?? 0) >= 1);

    // Second consecutive poll with no mutations pushes 0 items
    capturedBody = null;
    assert.equal((await store.syncWithServer(spyFetch)).synced, true);
    assert.equal(capturedBody?.clientLists.length, 0);
    assert.equal(capturedBody?.clientTasks.length, 0);

    // syncEnabled = false prevents network sync completely
    store.setPreferences({ syncEnabled: false });
    const skipped = await store.syncWithServer(spyFetch);
    assert.equal(skipped.synced, false);

    // deleteCloudAndResetLocal preserves local syncKey when syncEnabled is true and remote DELETE fails
    const prevKey = store.syncKey;
    store.setPreferences({ syncEnabled: true });
    const failingDelete = await store.deleteCloudAndResetLocal(async () => new Response(null, { status: 500 }));
    assert.equal(failingDelete, false);
    assert.equal(store.syncKey, prevKey);

    // deleteCloudAndResetLocal removes remote workspace and resets local store
    const deleted = await store.deleteCloudAndResetLocal();
    assert.equal(deleted, true);
    assert.notEqual(store.syncKey, prevKey);
    assert.equal(store.tasks.length, 0);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }
});

test('high-entropy syncKey/inviteToken, isolated workspace imports, and localStorage quota error resilience', async () => {
  const key = generateSyncKey();
  assert.match(key, /^pling-[a-z0-9]{6}-[a-z0-9]{6}-[a-z0-9]{6}-[a-z0-9]{6}$/);

  const repo = new SqliteSyncRepository(':memory:');
  const server = createServerApp(loadServerConfig({ PORT: '0' }), repo);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const serverUrl = `http://127.0.0.1:${port}`;

    const store1 = new PlinglistStore({
      storage: createMemoryStorage(),
      locale: 'de',
      serverUrl,
    });
    const list1 = store1.addList('Shared Project');
    const { list: shared } = store1.shareList(list1.id);
    assert.match(shared.inviteToken ?? '', /^inv-[a-z0-9]{24,}$/);

    const store2 = new PlinglistStore({
      storage: createMemoryStorage(),
      locale: 'de',
      serverUrl,
    });

    const csv = 'Betreff;Liste;Erledigt;Priorität\nSteuererklärung;Finanzen;nein;hoch';
    const res1 = store1.importJson(csv);
    const res2 = store2.importJson(csv);
    assert.equal(res1.importedLists, 1);
    assert.equal(res1.importedTasks, 1);
    assert.equal(res2.importedLists, 1);
    assert.equal(res2.importedTasks, 1);

    const list1Imported = store1.lists.find((l) => l.title === 'Finanzen')!;
    const list2Imported = store2.lists.find((l) => l.title === 'Finanzen')!;
    assert.notEqual(list1Imported.id, list2Imported.id);
    assert.notEqual(store1.tasks[0].id, store2.tasks[0].id);

    // Re-importing same CSV within the same workspace remains idempotent
    const reimport = store1.importJson(csv);
    assert.equal(reimport.importedLists, 0);
    assert.equal(reimport.importedTasks, 0);

    // Both workspaces sync independently to the same server without colliding
    assert.equal((await store1.syncWithServer()).synced, true);
    assert.equal((await store2.syncWithServer()).synced, true);

    // QuotaExceededError resilience
    const failingStorage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        const err = new Error('Storage quota exceeded');
        err.name = 'QuotaExceededError';
        throw err;
      },
    };
    const resilientStore = new PlinglistStore({ storage: failingStorage, locale: 'de' });
    assert.equal(resilientStore.lastStorageError, 'Storage quota exceeded');

    const t = resilientStore.addTask({
      title: 'Offline trotz vollem Speicher',
      listId: resilientStore.getDefaultTasksListId(),
    });
    assert.equal(resilientStore.tasks.length, 1);
    assert.equal(resilientStore.lastStorageError, 'Storage quota exceeded');

    const { completedTask } = resilientStore.toggleTaskCompleted(t.id, '2026-11-24');
    assert.equal(completedTask.completed, true);
    assert.equal(resilientStore.lastStorageError, 'Storage quota exceeded');
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }
});

test('native shell origin helpers, share base origin, and ?pair= / ?join= input extraction work for iOS, macOS & Android', async () => {
  assert.equal(isNativeShellOrigin('capacitor://localhost'), true);
  assert.equal(isNativeShellOrigin('tauri://localhost'), true);
  assert.equal(isNativeShellOrigin('http://localhost'), true);
  assert.equal(isNativeShellOrigin('https://localhost'), true);
  assert.equal(isNativeShellOrigin('https://tauri.localhost'), true);
  assert.equal(isNativeShellOrigin(undefined), true);
  assert.equal(isNativeShellOrigin('https://plinglist.app'), false);
  assert.equal(isNativeShellOrigin('http://localhost:3001'), false);

  assert.equal(getDefaultServerUrl('https://localhost'), DEFAULT_SERVER_URL);
  assert.equal(
    getShareBaseOrigin('https://localhost', DEFAULT_SERVER_URL),
    OFFICIAL_APP_ORIGIN,
  );
  assert.equal(
    getShareBaseOrigin('capacitor://localhost', DEFAULT_SERVER_URL),
    OFFICIAL_APP_ORIGIN,
  );
  assert.equal(
    getShareBaseOrigin('tauri://localhost', OFFICIAL_APP_ORIGIN),
    OFFICIAL_APP_ORIGIN,
  );
  assert.equal(
    getShareBaseOrigin('capacitor://localhost', 'https://todo.example.com'),
    'https://todo.example.com',
  );
  assert.equal(
    getShareBaseOrigin('https://plinglist.app/', DEFAULT_SERVER_URL),
    'https://plinglist.app',
  );
  assert.equal(
    getShareBaseOrigin('http://localhost:3001/', 'http://localhost:3001'),
    'http://localhost:3001',
  );

  assert.equal(
    extractSyncKeyFromInput('https://plinglist.app/?pair=pling-111111-222222-333333-444444'),
    'pling-111111-222222-333333-444444',
  );
  assert.equal(
    extractSyncKeyFromInput('tps://plinglist.app/?pair=pling-5946-9a16-59e8'),
    'pling-5946-9a16-59e8',
  );
  assert.equal(
    extractSyncKeyFromInput('plinglist.app/?pair=pling-5946-9a16-59e8'),
    'pling-5946-9a16-59e8',
  );
  assert.equal(
    extractSyncKeyFromInput('?pair=pling-5946-9a16-59e8'),
    'pling-5946-9a16-59e8',
  );
  assert.equal(
    extractSyncKeyFromInput('Plinglist Sync: https://plinglist.app/?pair=pling-5946-9a16-59e8'),
    'pling-5946-9a16-59e8',
  );
  assert.equal(
    extractSyncKeyFromInput('plinglist://pair?key=pling-111111-222222-333333-444444'),
    'pling-111111-222222-333333-444444',
  );
  assert.equal(
    extractSyncKeyFromInput('  pling-111111-222222-333333-444444  '),
    'pling-111111-222222-333333-444444',
  );

  assert.equal(
    extractInviteTokenFromInput('https://plinglist.app/?join=inv-abc123'),
    'inv-abc123',
  );
  assert.equal(
    extractInviteTokenFromInput('plinglist.app/?join=inv-44f28593'),
    'inv-44f28593',
  );
  assert.equal(
    extractInviteTokenFromInput('plinglist.app/join/inv-ro-44f28593'),
    'inv-ro-44f28593',
  );
  assert.equal(
    extractInviteTokenFromInput('Join list: https://plinglist.app/?join=inv-44f28593'),
    'inv-44f28593',
  );
  assert.equal(
    extractInviteTokenFromInput('https://api.plinglist.app/join/inv-abc123'),
    'inv-abc123',
  );
  assert.equal(
    extractInviteTokenFromInput('plinglist://join?token=inv-abc123'),
    'inv-abc123',
  );
  assert.equal(extractInviteTokenFromInput('  inv-abc123  '), 'inv-abc123');

  assert.deepEqual(
    detectNativeOsInfo(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
      0,
      'ios',
    ),
    { osName: 'macOS', osVersion: '10.15.7' },
  );
  assert.deepEqual(
    detectNativeOsInfo(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
      5,
      'ios',
    ),
    { osName: 'iPadOS', osVersion: 'unknown' },
  );
  assert.deepEqual(
    detectNativeOsInfo(
      'Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15',
      5,
      'ios',
    ),
    { osName: 'iPadOS', osVersion: '18.2' },
  );
  assert.deepEqual(
    detectNativeOsInfo(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15',
      5,
      'ios',
    ),
    { osName: 'iOS', osVersion: '18.7' },
  );
  assert.deepEqual(
    detectNativeOsInfo(
      'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36',
      5,
      'android',
    ),
    { osName: 'Android', osVersion: '16' },
  );

  const repo = new SqliteSyncRepository(':memory:');
  const server = createServerApp(loadServerConfig({ PORT: '0' }), repo);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const serverUrl = `http://127.0.0.1:${port}`;

    const owner = new PlinglistStore({ storage: createMemoryStorage(), serverUrl });
    const sharedList = owner.addList('Native Mac List');
    const { list } = owner.shareList(sharedList.id, OFFICIAL_APP_ORIGIN);
    await owner.syncWithServer();

    const mobile = new PlinglistStore({ storage: createMemoryStorage(), serverUrl });
    mobile.setSyncKey(`https://plinglist.app/?pair=${owner.syncKey}`);
    assert.equal(mobile.syncKey, owner.syncKey);

    const guest = new PlinglistStore({ storage: createMemoryStorage(), serverUrl });
    const joined = await guest.joinSharedListByToken(
      `https://plinglist.app/?join=${list.inviteToken}`,
    );
    assert.equal(joined.id, sharedList.id);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }
});

test('PlinglistStore self-heals legacy persisted full-URL syncKey on load and resets cursorHlc', () => {
  const storage = createMemoryStorage();
  storage.setItem(
    'plinglist.local.v1',
    JSON.stringify({
      version: 1,
      userId: 'usr-legacy-mac',
      syncKey: 'https://plinglist.app/?pair=pling-5946-9a16-59e8',
      cursorHlc: '001795679586611:00001:server',
      locale: 'de',
      serverUrl: DEFAULT_SERVER_URL,
      soundEnabled: true,
      lists: [
        {
          id: 'list-tasks',
          title: 'Aufgaben',
          shared: false,
          inviteToken: null,
          createdAt: '2026-11-24T09:00:00.000Z',
          updatedAt: '2026-11-24T09:00:00.000Z',
          deletedAt: null,
          hlc: '001795679586611:00000:mac',
        },
      ],
      tasks: [],
    }),
  );

  const healed = new PlinglistStore({ storage, locale: 'de' });
  assert.equal(healed.syncKey, 'pling-5946-9a16-59e8');
  assert.equal(healed.cursorHlc, null);
  const persisted = JSON.parse(storage.getItem('plinglist.local.v1') ?? '{}') as {
    syncKey?: string;
    cursorHlc?: string | null;
  };
  assert.equal(persisted.syncKey, 'pling-5946-9a16-59e8');
  assert.equal(persisted.cursorHlc, null);
});

test('setSyncKey via pairing URL cleanly replaces existing throwaway session with web session', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  const server = createServerApp(loadServerConfig({ PORT: '0' }), repo);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const serverUrl = `http://127.0.0.1:${port}`;

    // Web session creates custom list, tasks, and shares groceries
    const webApp = new PlinglistStore({ storage: createMemoryStorage(), locale: 'de', serverUrl });
    const webCustom = webApp.addList('Büro');
    webApp.addTask({ listId: webApp.getDefaultTasksListId(), title: 'Web Task 1', starred: true });
    webApp.addTask({ listId: webCustom.id, title: 'Steuerbelege sortieren' });
    await webApp.syncWithServer();

    // Android app already opened earlier and created local test tasks on its own initial syncKey
    const androidApp = new PlinglistStore({ storage: createMemoryStorage(), locale: 'de', serverUrl });
    const localThrowawayList = androidApp.addList('Lokaler Test');
    androidApp.addTask({ listId: localThrowawayList.id, title: 'Alter lokaler Task' });
    androidApp.addTask({ listId: androidApp.getDefaultTasksListId(), title: 'Throwaway Default Task' });
    await androidApp.syncWithServer();

    // Tapping webApp's ?pair= link adopts webApp's workspace completely
    androidApp.setSyncKey(webApp.getPairingUrl(OFFICIAL_APP_ORIGIN));
    const syncRes = await androidApp.syncWithServer();
    assert.equal(syncRes.synced, true);
    assert.equal(androidApp.syncKey, webApp.syncKey);

    assert.equal(androidApp.tasks.some((t) => t.title === 'Alter lokaler Task'), false);
    assert.equal(androidApp.tasks.some((t) => t.title === 'Throwaway Default Task'), false);
    assert.equal(androidApp.getActiveLists().some((l) => l.title === 'Lokaler Test'), false);

    assert.ok(androidApp.getActiveLists().some((l) => l.title === 'Büro'));
    assert.ok(androidApp.tasks.some((t) => t.title === 'Web Task 1' && t.starred));
    assert.ok(androidApp.tasks.some((t) => t.title === 'Steuerbelege sortieren'));

    // Also forceReset=true replaces state even when initial key matched target key
    androidApp.addTask({ listId: androidApp.getDefaultTasksListId(), title: 'Temp Crash Task' });
    androidApp.setSyncKey(webApp.syncKey, { forceReset: true });
    assert.equal(androidApp.tasks.some((t) => t.title === 'Temp Crash Task'), false);
    await androidApp.syncWithServer();
    assert.ok(androidApp.tasks.some((t) => t.title === 'Web Task 1'));

    // Pairing a 3rd device (macOS) automatically replaces the oldest slot without failing
    const macApp = new PlinglistStore({ storage: createMemoryStorage(), locale: 'de', serverUrl });
    macApp.setSyncKey(webApp.getPairingUrl(OFFICIAL_APP_ORIGIN));
    const macSync = await macApp.syncWithServer();
    assert.equal(macSync.synced, true);
    assert.equal(macApp.lastSyncErrorCode, null);
    assert.ok(macApp.tasks.some((t) => t.title === 'Web Task 1'));
    assert.ok(macApp.tasks.some((t) => t.title === 'Steuerbelege sortieren'));

    // Evicted webApp automatically rotates back in on restart/next sync without DEVICE_LIMIT_REACHED
    const evictedRestartSync = await webApp.syncWithServer();
    assert.equal(evictedRestartSync.synced, true);
    assert.equal(webApp.lastSyncErrorCode, null);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }
});

test('syncWithServer does not skip tasks created while an earlier sync request is in flight', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  const server = createServerApp(loadServerConfig({ PORT: '0' }), repo);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const serverUrl = `http://127.0.0.1:${port}`;
    const store = new PlinglistStore({ storage: createMemoryStorage(), locale: 'de', serverUrl });
    store.addTask({ listId: store.getDefaultTasksListId(), title: 'Erster Task' });

    const delayedFetch: typeof fetch = async (input, init) => {
      const res = await fetch(input, init);
      // Create a second task locally while sync #1 response is still returning
      if (store.tasks.length === 1) {
        store.addTask({ listId: store.getDefaultTasksListId(), title: 'Während Sync erstellt' });
      }
      return res;
    };

    assert.equal((await store.syncWithServer(delayedFetch)).synced, true);
    assert.equal((await store.syncWithServer()).synced, true);

    const peer = new PlinglistStore({ storage: createMemoryStorage(), locale: 'de', serverUrl });
    peer.setSyncKey(store.syncKey);
    await peer.syncWithServer();
    assert.ok(peer.tasks.some((t) => t.title === 'Erster Task'));
    assert.ok(peer.tasks.some((t) => t.title === 'Während Sync erstellt'));
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }
});

test('two-window pairing flow syncs second window tasks back to window 1 live and after reload', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  const server = createServerApp(loadServerConfig({ PORT: '0' }), repo);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const serverUrl = `http://127.0.0.1:${port}`;

    // Window 1 starts, creates "test", and syncs
    const window1Storage = createMemoryStorage();
    const window1 = new PlinglistStore({ storage: window1Storage, locale: 'en', serverUrl });
    window1.addTask({ listId: window1.getDefaultTasksListId(), title: 'test' });
    assert.equal((await window1.syncWithServer()).synced, true);
    const snapshotBeforeSecondTask = window1Storage.getItem('plinglist.local.v1')!;
    const pairUrl = window1.getPairingUrl(OFFICIAL_APP_ORIGIN);

    // Window 2 opens as a fresh session with ?pair=, adopts the workspace, pulls "test", adds "zwei", and syncs
    const window2 = new PlinglistStore({ storage: createMemoryStorage(), locale: 'de', serverUrl });
    window2.setSyncKey(pairUrl, { forceReset: true });
    assert.equal((await window2.syncWithServer()).synced, true);
    assert.ok(window2.tasks.some((t) => t.title === 'test'));
    assert.equal(window2.getDefaultTasksListId(), window1.getDefaultTasksListId());

    window2.addTask({ listId: window2.getDefaultTasksListId(), title: 'zwei' });
    assert.equal((await window2.syncWithServer()).synced, true);

    // Live sync in Window 1 pulls "zwei"
    const liveSync = await window1.syncWithServer();
    assert.equal(liveSync.synced, true);
    assert.ok(window1.tasks.some((t) => t.title === 'zwei'));

    // Checking off "zwei" in Window 2 reports pulledTasks > 0 in Window 1 without requiring reload
    const zweiTask = window2.tasks.find((t) => t.title === 'zwei')!;
    window2.toggleTaskCompleted(zweiTask.id, '2026-11-25');
    assert.equal((await window2.syncWithServer()).synced, true);

    const completionSync = await window1.syncWithServer();
    assert.equal(completionSync.synced, true);
    assert.ok(completionSync.pulledTasks >= 1);
    assert.equal(window1.tasks.find((t) => t.id === zweiTask.id)?.completed, true);

    // Reloaded Window 1 (cursorHlc persisted before "zwei", lastPushedHlc null) also pulls "zwei"
    const window1ReloadedStorage = createMemoryStorage();
    window1ReloadedStorage.setItem('plinglist.local.v1', snapshotBeforeSecondTask);

    const window1Reloaded = new PlinglistStore({
      storage: window1ReloadedStorage,
      locale: 'en',
      serverUrl,
    });
    assert.equal(window1Reloaded.tasks.some((t) => t.title === 'zwei'), false);
    const reloadSync = await window1Reloaded.syncWithServer();
    assert.equal(reloadSync.synced, true);
    assert.ok(window1Reloaded.tasks.some((t) => t.title === 'zwei'));
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }
});

test('free tier enforces 1 own shared list while allowing unlimited foreign joined lists and ?pair= membership restore', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  const server = createServerApp(loadServerConfig({ PORT: '0' }), repo);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const serverUrl = `http://127.0.0.1:${port}`;

    // Two external owners each share a list
    const alice = new PlinglistStore({ storage: createMemoryStorage(), serverUrl });
    const aliceList = alice.addList('Alice WG');
    const { list: aliceShared } = alice.shareList(aliceList.id);
    alice.addTask({ title: 'Putzplan', listId: aliceShared.id });
    await alice.syncWithServer();

    const bob = new PlinglistStore({ storage: createMemoryStorage(), serverUrl });
    const bobList = bob.addList('Bob Verein');
    const { list: bobShared } = bob.shareList(bobList.id);
    bob.addTask({ title: 'Getränke', listId: bobShared.id });
    await bob.syncWithServer();

    // Free user can share 1 own list, cannot share a 2nd own list, and can join unlimited foreign lists
    const freeUser = new PlinglistStore({ storage: createMemoryStorage(), serverUrl });
    const own1 = freeUser.addList('Eigene Shared 1');
    const own2 = freeUser.addList('Eigene Shared 2');
    freeUser.shareList(own1.id);
    assert.equal(freeUser.canShareAnotherOwnedList(own2.id), false);
    assert.throws(() => freeUser.shareList(own2.id), SharedListLimitError);

    // Unsharing own1 frees the slot for own2
    freeUser.unshareList(own1.id);
    assert.equal(freeUser.canShareAnotherOwnedList(own2.id), true);
    freeUser.shareList(own2.id);
    assert.equal((await freeUser.syncWithServer()).synced, true);

    // Free user joins BOTH foreign lists without hitting any limit
    await freeUser.joinSharedListByToken(aliceShared.inviteToken!);
    await freeUser.joinSharedListByToken(bobShared.inviteToken!);
    assert.ok(freeUser.getActiveLists().some((l) => l.id === aliceShared.id));
    assert.ok(freeUser.getActiveLists().some((l) => l.id === bobShared.id));

    // Reinstalling app and pairing via ?pair= automatically restores owned lists AND joined foreign lists
    const reinstalled = new PlinglistStore({ storage: createMemoryStorage(), serverUrl });
    reinstalled.setSyncKey(freeUser.syncKey, { forceReset: true });
    const restoreSync = await reinstalled.syncWithServer(undefined, { replaceOldestDevice: true });
    assert.equal(restoreSync.synced, true);
    assert.ok(reinstalled.getActiveLists().some((l) => l.id === own2.id));
    assert.ok(reinstalled.getActiveLists().some((l) => l.id === aliceShared.id));
    assert.ok(reinstalled.getActiveLists().some((l) => l.id === bobShared.id));
    assert.ok(reinstalled.tasks.some((t) => t.title === 'Putzplan'));
    assert.ok(reinstalled.tasks.some((t) => t.title === 'Getränke'));

    // Upgrading freeUser to Pro allows sharing unlimited own lists (and read-only links)
    repo.upsertEntitlement({
      userId: freeUser.syncKey,
      plan: 'pro_yearly',
      expiresAtMs: Date.now() + 86_400_000,
      source: 'stripe',
    });
    assert.equal((await freeUser.syncWithServer()).synced, true);
    assert.equal(freeUser.isPro(), true);
    const { inviteUrl: roUrl } = freeUser.shareList(own1.id, 'https://plinglist.app', {
      readOnly: true,
    });
    assert.match(roUrl, /\?join=inv-ro-/);
    assert.equal((await freeUser.syncWithServer()).synced, true);

    // Viewer joining via readonly link cannot mutate locally or on server,
    // and moving a foreign list locally keeps its HLC untouched so owner order is preserved
    const viewer = new PlinglistStore({ storage: createMemoryStorage(), serverUrl });
    const joinedRo = await viewer.joinSharedListByToken(roUrl);
    assert.equal(joinedRo.accessRole, 'viewer');
    assert.throws(() => viewer.addTask({ title: 'Hack', listId: joinedRo.id }));
    const foreignOrderList = viewer.addList('Eigene Liste', null);
    const hlcBeforeMove = joinedRo.hlc;
    assert.equal(viewer.moveListOrder(joinedRo.id, foreignOrderList.id), true);
    assert.equal(viewer.lists.find((l) => l.id === joinedRo.id)?.hlc, hlcBeforeMove);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }
});

test('Android, iOS, and web theming preserve status bar contrast and safe-area backdrops', () => {
  const indexHtml = fs.readFileSync(path.resolve('app/index.html'), 'utf8');
  assert.match(
    indexHtml,
    /<meta\s+name="theme-color"\s+media="\(prefers-color-scheme:\s*light\)"\s+content="#f2f5f4"\s*\/>/i,
  );
  assert.match(
    indexHtml,
    /<meta\s+name="theme-color"\s+media="\(prefers-color-scheme:\s*dark\)"\s+content="#131615"\s*\/>/i,
  );
  assert.match(indexHtml, /id="folderFocusSelect"/);
  assert.match(indexHtml, /id="settingsThemeSelect"/);
  assert.match(indexHtml, /id="settingsTabAbout"/);

  const manifest = JSON.parse(fs.readFileSync(path.resolve('app/manifest.webmanifest'), 'utf8')) as {
    theme_color?: string;
    background_color?: string;
  };
  assert.equal(manifest.theme_color, '#f2f5f4');
  assert.equal(manifest.background_color, '#f2f5f4');

  const capConfig = JSON.parse(fs.readFileSync(path.resolve('capacitor.config.json'), 'utf8')) as {
    ios?: { backgroundColor?: string };
    android?: { backgroundColor?: string };
  };
  assert.equal(capConfig.ios?.backgroundColor, '#f2f5f4');
  assert.equal(capConfig.android?.backgroundColor, '#f2f5f4');

  const stylesCss = fs.readFileSync(path.resolve('app/styles.css'), 'utf8');
  assert.match(
    stylesCss,
    /body::before\s*\{[^}]*height:\s*env\(safe-area-inset-top,\s*0px\)[^}]*background-color:\s*var\(--bg-canvas\)/s,
  );

  const androidWorkflow = fs.readFileSync(
    path.resolve('.github/workflows/build-android.yml'),
    'utf8',
  );
  assert.match(androidWorkflow, /setAppearanceLightStatusBars\(!isNight\)/);
  assert.match(androidWorkflow, /setAppearanceLightNavigationBars\(!isNight\)/);
  assert.match(androidWorkflow, /WindowInsetsCompat\.Type\.systemBars\(\)/);
  assert.match(androidWorkflow, /values\/styles\.xml/);
  assert.match(androidWorkflow, /values-night\/styles\.xml/);
  assert.match(androidWorkflow, /android:windowLightStatusBar">true/);
  assert.match(androidWorkflow, /android:windowLightStatusBar">false/);
  assert.doesNotMatch(androidWorkflow, /@drawable\/splash/);
  assert.doesNotMatch(androidWorkflow, /Theme\.SplashScreen/);
  assert.match(androidWorkflow, /<style name="AppTheme\.NoActionBarLaunch" parent="AppTheme\.NoActionBar"\s*\/>/);
  assert.match(androidWorkflow, /android:colorBackground">#FFFFFF/);
  assert.match(androidWorkflow, /android:colorBackground">#1C201F/);
  assert.match(androidWorkflow, /android:textColorPrimary">#171B1A/);
  assert.match(androidWorkflow, /android:textColorPrimary">#F2F4F3/);
  assert.match(androidWorkflow, /setTheme\(R\.style\.AppTheme_NoActionBar\)/);
  assert.match(androidWorkflow, /splash\.png/);
  assert.doesNotMatch(androidWorkflow, /npm install --no-save[^\n]*@capacitor\/local-notifications/);
  assert.match(androidWorkflow, /android\.permission\.POST_NOTIFICATIONS/);
  assert.match(androidWorkflow, /android\.permission\.RECEIVE_BOOT_COMPLETED/);
  assert.doesNotMatch(androidWorkflow, /USE_EXACT_ALARM|SCHEDULE_EXACT_ALARM/);
  assert.match(androidWorkflow, /sync_store_listings:/);
  assert.match(androidWorkflow, /SYNC_STORE_LISTINGS:/);
  assert.match(androidWorkflow, /setHorizontalScrollBarEnabled\(false\)/);
  assert.match(androidWorkflow, /strings\.xml/);

  const iosWorkflow = fs.readFileSync(
    path.resolve('.github/workflows/build-ios-macos.yml'),
    'utf8',
  );
  assert.match(iosWorkflow, /UIViewControllerBasedStatusBarAppearance/);
  assert.match(iosWorkflow, /applyNativeThemeAppearance/);
  assert.match(iosWorkflow, /window\?\.tintColor\s*=\s*brandColor/);
  assert.match(iosWorkflow, /LaunchScreen\.storyboard/);
  assert.match(iosWorkflow, /Splash\.imageset/);
  assert.match(iosWorkflow, /242\.0\s*\/\s*255\.0/);
  assert.match(iosWorkflow, /19\.0\s*\/\s*255\.0/);
  assert.match(iosWorkflow, /PRODUCT_NAME = Plinglist;/);
  assert.match(iosWorkflow, /INFOPLIST_KEY_CFBundleDisplayName = Plinglist;/);
  assert.match(iosWorkflow, /INFOPLIST_KEY_CFBundleName = Plinglist;/);
  assert.match(iosWorkflow, /LSHasLocalizedDisplayName/);
  assert.match(iosWorkflow, /InfoPlist\.strings/);
  assert.doesNotMatch(iosWorkflow, /pageZoom\s*=/);
  assert.match(iosWorkflow, /showsHorizontalScrollIndicator\s*=\s*false/);
  assert.doesNotMatch(iosWorkflow, /npm install --no-save[^\n]*@capacitor\/local-notifications/);

  assert.match(stylesCss, /html,\s*body\s*\{[^}]*max-width:\s*100%;[^}]*overflow-x:\s*clip;/s);
  assert.match(stylesCss, /html\.is-mac-native\s*\{[^}]*font-size:\s*112\.5%;/s);
  assert.match(stylesCss, /\.nav-item\s*\{[^}]*font-size:\s*0\.98rem;/s);
  assert.match(stylesCss, /\.nav-label\s*\{[^}]*text-overflow:\s*ellipsis;/s);
  assert.match(stylesCss, /\.main-view\s*\{[^}]*min-width:\s*0;/s);
  assert.match(stylesCss, /\.view-header\s*\{[^}]*flex-wrap:\s*wrap;/s);
  assert.match(stylesCss, /\.header-actions\s*\{[^}]*flex-wrap:\s*wrap;/s);
  assert.match(stylesCss, /\.drag-handle\s*\{[^}]*touch-action:\s*none;/s);
  assert.match(stylesCss, /\.task-row\.is-draggable\s*\{[^}]*grid-template-columns:\s*auto auto minmax\(0,\s*1fr\) auto;/s);
  assert.match(stylesCss, /\.task-title\s*\{[^}]*font-size:\s*1\.05rem;/s);
  assert.match(stylesCss, /\.task-meta\s*\{[^}]*font-size:\s*0\.85rem;/s);
  assert.match(stylesCss, /\.task-row\.is-recently-completed\s*\{/s);
  assert.match(stylesCss, /\.task-completed-badge\s*\{/s);
  assert.doesNotMatch(
    stylesCss,
    /@media\s*\(min-width:\s*768px\)\s*\{\s*input\[type="text"\][^}]*font-size:\s*0\.94rem;/s,
  );
  assert.match(stylesCss, /select\s*\{[^}]*appearance:\s*none;/s);
  assert.match(stylesCss, /select\s*\{[^}]*background-image:\s*url\("data:image\/svg\+xml/s);
  assert.match(stylesCss, /select option\s*\{[^}]*background-color:\s*var\(--bg-surface\)[^}]*color:\s*var\(--text-primary\)/s);
  assert.match(stylesCss, /select:focus-visible[^{]*\{[^}]*outline-offset:\s*-1px;/s);

  const webAppTs = fs.readFileSync(path.resolve('app/src/web-app.ts'), 'utf8');
  assert.match(webAppTs, /plinglist\.firedReminders\.v1/);
  assert.match(webAppTs, /is-mac-native/);
  assert.match(webAppTs, /allowWhileIdle:\s*true/);
  assert.match(webAppTs, /showNotification\(/);
  assert.match(webAppTs, /createDragHandleElement/);
  assert.match(webAppTs, /splitVisibleTasksForList/);
  assert.match(webAppTs, /formatCompletedRelativeLabel/);
  assert.match(webAppTs, /filterTasksByFolderFocus/);
  assert.match(webAppTs, /normalizeFolderFocusFilter/);
  assert.match(webAppTs, /resolveQuickAddTargetListId/);
  assert.match(
    webAppTs,
    /function createTaskElement\([\s\S]*?const readOnly = store\.isReadOnlyList\(task\.listId\);\s*const today = getLocalIsoDate\(\);\s*const canDragTask = !isSuggestion && !readOnly && !task\.completed;/,
  );
});

test('PlinglistStore derives hashed realtime topics and RealtimeSyncBridge handles lifecycle, backoff, and live sync', async () => {
  const store = new PlinglistStore({
    storage: createMemoryStorage(),
    serverUrl: 'https://sync.example.test',
    syncKey: 'pling-live-111111-222222-333333',
  });
  const shared = store.addList('WG Einkauf');
  store.shareList(shared.id);
  const shareUrl = store.getInviteUrl(shared.id, 'https://sync.example.test')!;
  const token = extractInviteTokenFromInput(shareUrl);
  const topics = store.getRealtimeTopics();
  assert.equal(topics.includes(deriveSyncTopic('ws', store.syncKey)), true);
  assert.equal(topics.includes(deriveSyncTopic('inv', token)), true);

  const eventsUrl = store.getRealtimeEventsUrl();
  assert.ok(eventsUrl);
  assert.doesNotMatch(eventsUrl, new RegExp(store.syncKey));
  assert.doesNotMatch(eventsUrl, new RegExp(token));
  assert.match(eventsUrl, new RegExp(`client=${encodeURIComponent(store.clientId)}`));

  store.setPreferences({ syncEnabled: false });
  assert.deepEqual(store.getRealtimeTopics(), []);
  assert.equal(store.getRealtimeEventsUrl(), null);
  store.setPreferences({ syncEnabled: true });

  store.unshareList(shared.id);
  assert.equal(store.getRealtimeTopics().includes(deriveSyncTopic('inv', token)), false);

  // Mock EventSource bridge lifecycle & Safari CLOSED-state backoff reconnect
  interface MockSource extends EventSourceLike {
    listeners: Map<string, Set<() => void>>;
    closed: boolean;
    emit: (type: string) => void;
    readyState: number;
  }
  const createdSources: MockSource[] = [];
  const scheduledDelays: number[] = [];
  let pendingTimerCb: (() => void) | null = null;
  let syncSignals = 0;

  const bridge = new RealtimeSyncBridge({
    onSyncSignal: () => {
      syncSignals += 1;
    },
    createEventSource: (url) => {
      const listeners = new Map<string, Set<() => void>>();
      const src: MockSource = {
        url,
        readyState: 0,
        listeners,
        closed: false,
        addEventListener: (type, cb) => {
          let set = listeners.get(type);
          if (!set) {
            set = new Set();
            listeners.set(type, set);
          }
          set.add(cb);
        },
        close: () => {
          src.closed = true;
          src.readyState = 2;
        },
        emit: (type) => {
          for (const cb of listeners.get(type) ?? []) cb();
        },
      };
      createdSources.push(src);
      return src;
    },
    scheduleTimer: (cb, ms) => {
      scheduledDelays.push(ms);
      pendingTimerCb = cb;
      return scheduledDelays.length;
    },
    cancelTimer: () => {
      pendingTimerCb = null;
    },
  });

  bridge.update({ url: 'https://sync.example.test/api/v1/events?topics=aaaa', active: true });
  assert.equal(createdSources.length, 1);
  createdSources[0].readyState = 1;
  createdSources[0].emit('open');
  assert.equal(bridge.isConnected(), true);
  assert.equal(syncSignals, 0);

  createdSources[0].emit('sync');
  assert.equal(syncSignals, 1);

  // Simulate Safari/WKWebView dropping to CLOSED (readyState = 2) on error
  createdSources[0].readyState = 2;
  createdSources[0].emit('error');
  assert.equal(bridge.isConnected(), false);
  assert.equal(scheduledDelays[0], 1500);
  assert.ok(pendingTimerCb);
  pendingTimerCb();
  assert.equal(createdSources.length, 2);

  // Re-open after disconnect triggers catch-up sync signal
  createdSources[1].readyState = 1;
  createdSources[1].emit('open');
  assert.equal(bridge.isConnected(), true);
  assert.equal(syncSignals, 2);

  bridge.update({ url: 'https://sync.example.test/api/v1/events?topics=aaaa', active: false });
  assert.equal(createdSources[1].closed, true);
  assert.equal(bridge.isConnected(), false);
  bridge.dispose();

  // End-to-end live sync between two stores over real HTTP SSE
  const repo = new SqliteSyncRepository(':memory:');
  const server = createServerApp(loadServerConfig({ PORT: '0' }), repo);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const abortController = new AbortController();
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  try {
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;
    const pairKey = generateSyncKey();
    const storeA = new PlinglistStore({
      storage: createMemoryStorage(),
      serverUrl: baseUrl,
      syncKey: pairKey,
      nodeId: 'dev-a',
    });
    const storeB = new PlinglistStore({
      storage: createMemoryStorage(),
      serverUrl: baseUrl,
      syncKey: pairKey,
      nodeId: 'dev-b',
    });
    await storeA.syncWithServer();
    await storeB.syncWithServer();

    const sseRes = await fetch(storeB.getRealtimeEventsUrl()!, {
      signal: abortController.signal,
    });
    assert.equal(sseRes.status, 200);
    reader = sseRes.body!.getReader();
    await reader.read(); // initial : connected

    const added = storeA.addTask({
      listId: storeA.getDefaultTasksListId(),
      title: 'Instant SSE Milk',
    });
    const syncWakePromise = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('SSE wakeup timed out')), 1500);
      const decoder = new TextDecoder();
      const pump = async () => {
        while (true) {
          const { done, value } = await reader!.read();
          if (done) break;
          const text = decoder.decode(value, { stream: true });
          if (text.includes('event: sync')) {
            clearTimeout(timeout);
            await storeB.syncWithServer();
            resolve();
            return;
          }
        }
      };
      void pump();
    });

    await storeA.syncWithServer();
    await syncWakePromise;
    assert.equal(
      storeB.tasks.some((item) => item.id === added.id && item.title === 'Instant SSE Milk'),
      true,
    );
  } finally {
    abortController.abort();
    try {
      await reader?.cancel();
    } catch {
      // Ignore abort errors
    }
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }

  // Static cross-platform lifecycle wiring checks (Web, Mac Catalyst, iOS, Android)
  const webAppTs = fs.readFileSync(path.resolve('app/src/web-app.ts'), 'utf8');
  assert.match(webAppTs, /new RealtimeSyncBridge/);
  assert.match(webAppTs, /appStateChange/);
  assert.match(webAppTs, /plinglist:native-lifecycle/);
  assert.match(webAppTs, /\(isMacNative \|\| nativeAppActive\)/);

  const iosWorkflow = fs.readFileSync(
    path.resolve('.github/workflows/build-ios-macos.yml'),
    'utf8',
  );
  assert.match(iosWorkflow, /plinglist:native-lifecycle/);
  assert.match(iosWorkflow, /applicationDidEnterBackground/);
  assert.match(iosWorkflow, /applicationWillEnterForeground/);

  const androidWorkflow = fs.readFileSync(
    path.resolve('.github/workflows/build-android.yml'),
    'utf8',
  );
  assert.match(androidWorkflow, /plinglist:native-lifecycle/);
  assert.match(androidWorkflow, /public void onStop\(\)/);
});

test('all 22 locales have 100% key and placeholder parity, browser detection, and built dist chunks', async () => {
  assert.equal(SUPPORTED_LOCALES.length, 22);
  const enKeys = Object.keys(TRANSLATIONS.en).sort();
  const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')) as {
    version: string;
  };

  for (const locale of SUPPORTED_LOCALES) {
    const dict = await ensureLocaleLoaded(locale);
    assert.deepEqual(Object.keys(dict).sort(), enKeys, `Key parity failed for ${locale}`);
    assert.match(dict['search.createFromQuery'], /\{query\}/, `${locale} missing {query}`);
    assert.match(dict['focus.onlyPrefix'], /\{folder\}/, `${locale} missing {folder} in onlyPrefix`);
    assert.match(
      dict['focus.excludePrefix'],
      /\{folder\}/,
      `${locale} missing {folder} in excludePrefix`,
    );
    assert.equal(dict['toast.plingDone'], 'Pling. Done.', `${locale} toast.plingDone mismatch`);
    assert.ok(
      dict['settings.aboutFooter'].includes(`v${pkg.version}`),
      `${locale} settings.aboutFooter missing v${pkg.version}`,
    );
    assert.equal(
      (LOCALE_META[locale] as { starterPlingTitle?: string }).starterPlingTitle,
      t(locale, 'starter.plingTitle'),
      `${locale} LOCALE_META.starterPlingTitle mismatch`,
    );
    assert.equal(
      (LOCALE_META[locale] as { starterInfoTitle?: string }).starterInfoTitle,
      t(locale, 'starter.infoTitle'),
      `${locale} LOCALE_META.starterInfoTitle mismatch`,
    );
  }

  assert.equal(resolvePreferredLocale(['pt-BR']), 'pt');
  assert.equal(resolvePreferredLocale(['es-MX']), 'es');
  assert.equal(resolvePreferredLocale(['zh-SG']), 'zh-CN');
  assert.equal(resolvePreferredLocale(['nb-NO']), 'no');
  assert.equal(resolvePreferredLocale(['xx-YY']), 'en');

  const distI18n = fs.readFileSync(path.resolve('app/dist/app/src/i18n.js'), 'utf8');
  assert.match(distI18n, /import\(['"]\.\/locales\/pt\.js['"]\)/);
  for (const locale of SUPPORTED_LOCALES) {
    if (locale === 'en' || locale === 'de') continue;
    assert.ok(
      fs.existsSync(path.resolve(`app/dist/app/src/locales/${locale}.js`)),
      `Missing built locale chunk: app/dist/app/src/locales/${locale}.js`,
    );
  }
});

test('setLocale and load translate untouched default lists and starter tasks while preserving custom names', () => {
  const storage = createMemoryStorage();
  const store = new PlinglistStore({ storage, locale: 'de' });
  const defaultTasksId = store.getDefaultTasksListId();
  const groceriesList = store.lists.find((l) => l.id.startsWith('list-groceries-'));
  assert.ok(groceriesList);
  assert.equal(store.lists.find((l) => l.id === defaultTasksId)?.title, 'Aufgaben');
  assert.equal(groceriesList.title, 'Einkauf');

  const plingTask = store.addTask({
    listId: defaultTasksId,
    title: 'Klick mich für den Pling-Sound',
  });
  const infoTask = store.addTask({
    listId: defaultTasksId,
    title: 'Mehr Infos auf plinglist.de',
    note: 'https://plinglist.de',
  });

  // Switching to English translates untouched defaults & starter tasks
  store.setLocale('en');
  assert.equal(store.lists.find((l) => l.id === defaultTasksId)?.title, 'Tasks');
  assert.equal(store.lists.find((l) => l.id === groceriesList.id)?.title, 'Groceries');
  assert.equal(store.tasks.find((item) => item.id === plingTask.id)?.title, 'Click me for the Pling sound');
  assert.equal(store.tasks.find((item) => item.id === infoTask.id)?.title, 'More info at plinglist.com');
  assert.equal(store.tasks.find((item) => item.id === infoTask.id)?.note, 'https://plinglist.com');

  // Switching to Swedish translates them further
  store.setLocale('sv');
  assert.equal(store.lists.find((l) => l.id === defaultTasksId)?.title, 'Uppgifter');
  assert.equal(store.lists.find((l) => l.id === groceriesList.id)?.title, 'Inköp');
  assert.equal(store.tasks.find((item) => item.id === plingTask.id)?.title, 'Klicka på mig för Pling-ljudet');
  assert.equal(store.tasks.find((item) => item.id === infoTask.id)?.title, 'Mer info på plinglist.com/sv/');
  assert.equal(store.tasks.find((item) => item.id === infoTask.id)?.note, 'https://plinglist.com/sv/');

  // Customizing groceries list & starter task preserves user edits across future locale switches
  store.renameList(groceriesList.id, 'Wocheneinkauf');
  store.updateTask(plingTask.id, { title: 'Mein eigener Task' });
  store.setLocale('pt');
  assert.equal(store.lists.find((l) => l.id === defaultTasksId)?.title, 'Tarefas');
  assert.equal(store.lists.find((l) => l.id === groceriesList.id)?.title, 'Wocheneinkauf');
  assert.equal(store.tasks.find((item) => item.id === plingTask.id)?.title, 'Mein eigener Task');
  assert.equal(store.tasks.find((item) => item.id === infoTask.id)?.title, 'Mais informações em plinglist.com/pt/');

  // Persisted workspace with stale German defaults while locale='en' heals automatically on load()
  const staleStorage = createMemoryStorage();
  staleStorage.setItem(
    'plinglist.local.v1',
    JSON.stringify({
      version: 1,
      locale: 'en',
      serverUrl: DEFAULT_SERVER_URL,
      soundEnabled: true,
      lists: [
        {
          id: 'list-tasks-xyz',
          title: 'Aufgaben',
          shared: false,
          inviteToken: null,
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-01T10:00:00.000Z',
          deletedAt: null,
          hlc: '001796140000000:00000:web-local',
        },
        {
          id: 'list-groceries-xyz',
          title: 'Einkauf',
          shared: false,
          inviteToken: null,
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-01T10:00:00.000Z',
          deletedAt: null,
          hlc: '001796140000000:00000:web-local',
        },
      ],
      tasks: [
        {
          id: 'task-starter-1',
          listId: 'list-tasks-xyz',
          title: 'Klick mich für den Pling-Sound',
          completed: false,
          completedAt: null,
          starred: false,
          myDayDate: '2026-12-01',
          dueDate: null,
          reminderAt: null,
          recurrence: null,
          note: '',
          assignee: null,
          steps: [],
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-01T10:00:00.000Z',
          deletedAt: null,
          hlc: '001796140000000:00001:web-local',
        },
      ],
    }),
  );
  const healedStore = new PlinglistStore({ storage: staleStorage });
  assert.equal(healedStore.lists.find((l) => l.id.startsWith('list-tasks-'))?.title, 'Tasks');
  assert.equal(healedStore.lists.find((l) => l.id.startsWith('list-groceries-'))?.title, 'Groceries');
  assert.equal(
    healedStore.tasks.find((item) => item.id === 'task-starter-1')?.title,
    'Click me for the Pling sound',
  );
});

test('suggestions add button is a 44x44 square SVG and planned filter chips display task counts', () => {
  const stylesCss = fs.readFileSync(path.resolve('app/styles.css'), 'utf8');
  assert.match(
    stylesCss,
    /\.suggestion-add-btn\s*\{[^}]*width:\s*2\.75rem;[^}]*height:\s*2\.75rem;[^}]*padding:\s*0;/s,
  );
  assert.match(stylesCss, /\.filter-chip-count\s*\{[^}]*font-variant-numeric:\s*tabular-nums;/s);

  const webAppTs = fs.readFileSync(path.resolve('app/src/web-app.ts'), 'utf8');
  assert.match(webAppTs, /leftBtn\.className\s*=\s*['"]btn-secondary suggestion-add-btn['"]/);
  assert.match(webAppTs, /M12 5v14M5 12h14/);
  assert.match(webAppTs, /filterPlannedTasks\(focusedTasks,\s*filterId,\s*today\)\.length/);

  const indexHtml = fs.readFileSync(path.resolve('app/index.html'), 'utf8');
  for (const key of [
    'planned.filterAll',
    'planned.filterOverdue',
    'planned.filterToday',
    'planned.filterTomorrow',
    'planned.filterThisWeek',
    'planned.filterLater',
  ]) {
    assert.match(
      indexHtml,
      new RegExp(`<span data-i18n="${key}">[^<]+<\\/span>\\s*<span class="filter-chip-count" hidden>0<\\/span>`),
    );
  }
});

test('store supports updateTaskStepTitle and lossless JSON/CSV backup export & re-import', () => {
  const storageA = createMemoryStorage();
  const storeA = new PlinglistStore({ storage: storageA, locale: 'de' });
  const customList = storeA.addList('Projekt X', 'Arbeit');
  const task = storeA.addTask({
    listId: storeA.getDefaultTasksListId(),
    title: 'Backup testen',
    note: 'Wichtige Notiz',
    assignee: 'Daniel',
    dueDate: '2026-12-10',
    recurrence: 'weekly',
  });
  storeA.addTaskStep(task.id, 'Erster Schrit');
  const stepId = storeA.tasks.find((t) => t.id === task.id)!.steps[0].id;
  storeA.updateTaskStepTitle(task.id, stepId, 'Erster Schritt');
  assert.equal(storeA.tasks.find((t) => t.id === task.id)!.steps[0].title, 'Erster Schritt');
  assert.throws(() => storeA.updateTaskStepTitle(task.id, stepId, '   '));

  storeA.addTask({ listId: customList.id, title: 'Sub-Projekt' });

  const jsonBackup = storeA.exportBackupJson();
  const csvBackup = storeA.exportBackupCsv();

  // Re-importing into the same workspace is idempotent without creating duplicate lists
  const sameRes = storeA.importJson(jsonBackup);
  assert.equal(sameRes.importedLists, 0);
  assert.equal(
    storeA.lists.filter((l) => l.deletedAt === null && l.id.startsWith('list-tasks-')).length,
    1,
  );

  // Importing into a fresh workspace restores custom lists, folders, steps, assignees, and system tasks
  const storeB = new PlinglistStore({ storage: createMemoryStorage(), locale: 'en' });
  const restoreRes = storeB.importJson(jsonBackup);
  assert.equal(restoreRes.importedLists, 1);
  assert.equal(restoreRes.importedTasks, 2);
  assert.equal(
    storeB.lists.filter((l) => l.deletedAt === null && l.id.startsWith('list-tasks-')).length,
    1,
  );
  const restoredTask = storeB.tasks.find((t) => t.title === 'Backup testen');
  assert.ok(restoredTask);
  assert.equal(restoredTask.listId, storeB.getDefaultTasksListId());
  assert.equal(restoredTask.steps[0].title, 'Erster Schritt');
  assert.equal(restoredTask.assignee, 'Daniel');
  assert.equal(restoredTask.recurrence, 'weekly');

  const storeC = new PlinglistStore({ storage: createMemoryStorage(), locale: 'en' });
  const csvRes = storeC.importJson(csvBackup);
  assert.equal(csvRes.importedTasks, 2);
});

test('web-app wires planned group headers, step inline editing, keyboard shortcuts, backup buttons, bulk paste, and @assignee', () => {
  const webAppTs = fs.readFileSync(path.resolve('app/src/web-app.ts'), 'utf8');
  assert.match(webAppTs, /planned-group-header/);
  assert.match(webAppTs, /planned-group-title/);
  assert.match(webAppTs, /step-title-input/);
  assert.match(webAppTs, /updateTaskStepTitle/);
  assert.match(
    webAppTs,
    /function renderDetailSteps\(task:\s*TaskItem\):\s*void\s*\{\s*const readOnly = store\.isReadOnlyList\(task\.listId\);/s,
  );
  assert.match(webAppTs, /event\.key\.toLowerCase\(\)\s*===\s*'n'/);
  assert.match(webAppTs, /event\.key\s*===\s*'\?'/);
  assert.match(webAppTs, /exportBackupJsonBtn/);
  assert.match(webAppTs, /exportBackupCsvBtn/);
  assert.match(webAppTs, /parseMultilineTaskLines/);
  assert.match(webAppTs, /extractInlineAssignee/);

  const indexHtml = fs.readFileSync(path.resolve('app/index.html'), 'utf8');
  assert.match(indexHtml, /id="exportBackupJsonBtn"/);
  assert.match(indexHtml, /id="exportBackupCsvBtn"/);

  const stylesCss = fs.readFileSync(path.resolve('app/styles.css'), 'utf8');
  assert.match(stylesCss, /\.planned-group-header/);
  assert.match(stylesCss, /\.step-title-input/);
});

test('task-tag-chip overrides global 44px button height and aligns inline inside task-meta', () => {
  const stylesCss = fs.readFileSync(path.resolve('app/styles.css'), 'utf8');
  assert.match(stylesCss, /\.task-meta\s*\{[^}]*align-items:\s*center;/s);
  assert.match(
    stylesCss,
    /\.task-tag-chip,\s*\.task-link-chip\s*\{[^}]*min-height:\s*0;[^}]*box-shadow:\s*none;/s,
  );
});

test('form-grid and date/datetime-local inputs constrain width to prevent modal overflow', () => {
  const stylesCss = fs.readFileSync(path.resolve('app/styles.css'), 'utf8');
  assert.match(stylesCss, /\.field-group\s*\{[^}]*min-width:\s*0;/s);
  assert.match(stylesCss, /\.form-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);/s);
  assert.match(stylesCss, /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/);
  assert.match(
    stylesCss,
    /input\[type="date"\],\s*input\[type="datetime-local"\][^{]*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/s,
  );
});

test('task detail title, dynamic SVG star button, stepped back navigation, about actions, and zero em-dashes', () => {
  assert.equal(getStoreRateUrl('Android', true), ANDROID_PLAY_STORE_URL);
  assert.equal(getStoreRateUrl('Android', false), null);
  assert.equal(getStoreRateUrl('iOS', true), IOS_APP_STORE_REVIEW_URL);
  assert.equal(getStoreRateUrl('iPadOS', false), IOS_APP_STORE_REVIEW_URL);
  assert.equal(getStoreRateUrl('macOS', true), IOS_APP_STORE_REVIEW_URL);
  assert.equal(getStoreRateUrl('macOS', false), null);
  assert.equal(getStoreRateUrl('Web', false), null);

  const indexHtml = fs.readFileSync(path.resolve('app/index.html'), 'utf8');
  assert.match(indexHtml, /id="taskDetailDialogTitle"\s+data-i18n="task\.detailTitle"/);
  assert.match(indexHtml, /id="aboutShareAppBtn"/);
  assert.match(indexHtml, /id="aboutRateAppLink"/);
  assert.match(indexHtml, /id="aboutFeedbackLink"/);
  assert.doesNotMatch(indexHtml, /\u2014/);

  const webAppTs = fs.readFileSync(path.resolve('app/src/web-app.ts'), 'utf8');
  assert.match(webAppTs, /setDetailStarButtonState\(starBtn, task\.starred, store\.locale\)/);
  assert.match(webAppTs, /task\.starAdd/);
  assert.match(webAppTs, /task\.starRemove/);
  assert.doesNotMatch(webAppTs, /`[^`]*☆[^`]*nav\.starred/);
  assert.match(webAppTs, /toast\.pressBackToExit/);
  assert.match(webAppTs, /activeView !== 'my-day'/);

  const i18nTs = fs.readFileSync(path.resolve('app/src/i18n.ts'), 'utf8');
  assert.doesNotMatch(i18nTs, /\u2014/);
  for (const locale of SUPPORTED_LOCALES) {
    if (locale === 'en' || locale === 'de') continue;
    const locSrc = fs.readFileSync(path.resolve(`app/src/locales/${locale}.ts`), 'utf8');
    assert.doesNotMatch(locSrc, /\u2014/, `${locale}.ts must not contain em-dashes`);
  }
});

test('updateTask preserves unchanged fieldHlcs so concurrent note edits are never overwritten', () => {
  let mutations = 0;
  const storeA = new PlinglistStore({
    storage: createMemoryStorage(),
    locale: 'de',
    onLocalMutation: () => {
      mutations += 1;
    },
  });
  const listId = storeA.getDefaultTasksListId();
  const task = storeA.addTask({
    listId,
    title: 'Sync testen',
    note: 'Basisnotiz',
    dueDate: '2026-12-02',
  });
  const beforeHlc = task.hlc;
  const beforeUpdatedAt = task.updatedAt;
  const beforeFieldHlcs = { ...task.fieldHlcs };
  mutations = 0;

  // No-op update with identical values must not bump HLC or trigger mutation callback
  const untouched = storeA.updateTask(task.id, {
    title: 'Sync testen',
    dueDate: '2026-12-02',
    reminderAt: null,
    recurrence: null,
    note: 'Basisnotiz',
    listId,
    assignee: null,
  });
  assert.equal(mutations, 0);
  assert.equal(untouched.hlc, beforeHlc);
  assert.equal(untouched.updatedAt, beforeUpdatedAt);
  assert.deepEqual(untouched.fieldHlcs, beforeFieldHlcs);

  // Updating only dueDate must NOT advance fieldHlcs.note
  const updated = storeA.updateTask(task.id, {
    title: 'Sync testen',
    dueDate: '2026-12-05',
    reminderAt: null,
    recurrence: null,
    note: 'Basisnotiz',
    listId,
    assignee: null,
  });
  assert.equal(mutations, 1);
  assert.notEqual(updated.fieldHlcs.dueDate, beforeFieldHlcs.dueDate);
  assert.equal(updated.fieldHlcs.note, beforeFieldHlcs.note);
});

test('All view grouping, checklist copy, folder optgroups, quick actions, and reminder snooze are wired across app & CI', () => {
  const indexHtml = fs.readFileSync(path.resolve('app/index.html'), 'utf8');
  assert.match(indexHtml, /id="copyChecklistBtn"/);
  assert.match(indexHtml, /id="presetRemPlus1hBtn"/);

  const webAppTs = fs.readFileSync(path.resolve('app/src/web-app.ts'), 'utf8');
  assert.match(webAppTs, /activeView === 'all'/);
  assert.match(webAppTs, /formatTasksAsMarkdownChecklist/);
  assert.match(webAppTs, /createElement\('optgroup'\)/);
  assert.match(webAppTs, /applyQuickActionParam/);
  assert.match(webAppTs, /computeSnoozedReminderIso/);
  assert.match(webAppTs, /showReminderToast/);

  const manifest = JSON.parse(fs.readFileSync(path.resolve('app/manifest.webmanifest'), 'utf8')) as {
    shortcuts?: Array<{ url?: string }>;
  };
  assert.ok(Array.isArray(manifest.shortcuts) && manifest.shortcuts.length >= 2);
  assert.ok(manifest.shortcuts.some((s) => s.url === './?action=new'));
  assert.ok(manifest.shortcuts.some((s) => s.url === './?action=search'));

  const androidYml = fs.readFileSync(path.resolve('.github/workflows/build-android.yml'), 'utf8');
  assert.match(androidYml, /shortcuts\.xml/);
  assert.match(androidYml, /drawable\/ic_todo_24\.xml/);
  assert.match(androidYml, /android\.app\.shortcuts/);
  assert.match(androidYml, /plinglist:\/\/open\?action=new/);

  const iosYml = fs.readFileSync(path.resolve('.github/workflows/build-ios-macos.yml'), 'utf8');
  assert.match(iosYml, /UIApplicationShortcutItems/);
  assert.match(iosYml, /ShortcutNewTask/);
  assert.match(iosYml, /performActionFor shortcutItem/);
});

test('initApp renders My Day, Trash -> My Day transitions, All grouping, copy actions, quick actions, and back navigation without ReferenceError', async () => {
  const indexHtml = fs.readFileSync(path.resolve('app/index.html'), 'utf8');

  class MockClassList {
    private readonly tokens = new Set<string>();
    add(...items: string[]): void {
      for (const item of items) if (item) this.tokens.add(item);
    }
    remove(...items: string[]): void {
      for (const item of items) this.tokens.delete(item);
    }
    toggle(item: string, force?: boolean): boolean {
      if (force === true) {
        this.tokens.add(item);
        return true;
      }
      if (force === false) {
        this.tokens.delete(item);
        return false;
      }
      if (this.tokens.has(item)) {
        this.tokens.delete(item);
        return false;
      }
      this.tokens.add(item);
      return true;
    }
    contains(item: string): boolean {
      return this.tokens.has(item);
    }
  }

  class MockElement {
    tagName: string;
    id = '';
    className = '';
    hidden = false;
    disabled = false;
    open = false;
    value = '';
    checked = false;
    readOnly = false;
    type = '';
    href = '';
    title = '';
    placeholder = '';
    min = '';
    max = '';
    step = '';
    name = '';
    tabIndex = 0;
    children: MockElement[] = [];
    parentElement: MockElement | null = null;
    classList = new MockClassList();
    dataset: Record<string, string> = {};
    style: Record<string, string> = {};
    attributes = new Map<string, string>();
    listeners = new Map<string, Array<(event: any) => unknown>>();
    focusCount = 0;
    private _textContent = '';

    constructor(tagName = 'DIV') {
      this.tagName = tagName.toUpperCase();
    }

    get childNodes(): MockElement[] {
      return this.children;
    }

    get textContent(): string {
      if (this.children.length === 0) return this._textContent;
      return `${this._textContent}${this.children.map((c) => c.textContent).join(' ')}`;
    }
    set textContent(val: string | null) {
      this._textContent = val == null ? '' : String(val);
      this.children = [];
    }

    get innerHTML(): string {
      return this.textContent;
    }
    set innerHTML(val: string) {
      this._textContent = val;
      this.children = [];
    }

    get options(): MockElement[] {
      const result: MockElement[] = [];
      const walk = (node: MockElement): void => {
        for (const child of node.children) {
          if (child.tagName === 'OPTION') result.push(child);
          walk(child);
        }
      };
      walk(this);
      return result;
    }

    setAttribute(name: string, value: string): void {
      const strVal = String(value);
      this.attributes.set(name, strVal);
      if (name === 'id') this.id = strVal;
      if (name === 'class') this.className = strVal;
      if (name === 'hidden') this.hidden = true;
      if (name.startsWith('data-')) {
        const camel = name
          .slice(5)
          .replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
        this.dataset[camel] = strVal;
      }
    }
    getAttribute(name: string): string | null {
      return this.attributes.get(name) ?? null;
    }
    removeAttribute(name: string): void {
      this.attributes.delete(name);
      if (name === 'hidden') this.hidden = false;
    }
    hasAttribute(name: string): boolean {
      return this.attributes.has(name);
    }

    appendChild(child: MockElement): MockElement {
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    append(...nodes: Array<MockElement | string>): void {
      for (const node of nodes) {
        if (typeof node === 'string') {
          this._textContent += node;
        } else {
          this.appendChild(node);
        }
      }
    }
    replaceChildren(...nodes: Array<MockElement | string>): void {
      this.children = [];
      this._textContent = '';
      this.append(...nodes);
    }
    remove(): void {
      if (!this.parentElement) return;
      this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
      this.parentElement = null;
    }

    addEventListener(type: string, fn: (event: any) => unknown): void {
      const list = this.listeners.get(type) ?? [];
      list.push(fn);
      this.listeners.set(type, list);
    }
    removeEventListener(type: string, fn: (event: any) => unknown): void {
      const list = this.listeners.get(type) ?? [];
      this.listeners.set(
        type,
        list.filter((entry) => entry !== fn),
      );
    }
    dispatchEvent(event: Record<string, any>): boolean {
      const ev = {
        target: this,
        currentTarget: this,
        preventDefault: () => {},
        stopPropagation: () => {},
        ...event,
      };
      for (const fn of this.listeners.get(ev.type) ?? []) {
        fn(ev);
      }
      return true;
    }
    click(): void {
      this.dispatchEvent({ type: 'click', target: this });
    }
    focus(): void {
      this.focusCount += 1;
    }
    select(): void {}
    show(): void {
      this.open = true;
    }
    showModal(): void {
      this.open = true;
    }
    close(): void {
      this.open = false;
      this.dispatchEvent({ type: 'close' });
    }
    showPicker(): void {}
    scrollIntoView(): void {}

    matchesSelector(selector: string): boolean {
      if (selector.startsWith('#')) return this.id === selector.slice(1);
      if (selector.startsWith('.')) {
        const cls = selector.slice(1);
        return this.className.split(/\s+/).includes(cls) || this.classList.contains(cls);
      }
      const attrMatch = selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      if (attrMatch) {
        const actual = this.getAttribute(attrMatch[1]);
        return attrMatch[2] === undefined ? actual !== null : actual === attrMatch[2];
      }
      return this.tagName === selector.toUpperCase();
    }
    querySelector(selector: string): MockElement | null {
      return this.querySelectorAll(selector)[0] ?? null;
    }
    querySelectorAll(selector: string): MockElement[] {
      const out: MockElement[] = [];
      const parts = selector.split(',').map((s) => s.trim());
      const walk = (node: MockElement): void => {
        for (const child of node.children) {
          if (parts.some((part) => child.matchesSelector(part))) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    }
    closest(selector: string): MockElement | null {
      let cur: MockElement | null = this;
      while (cur) {
        if (cur.matchesSelector(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
  }

  const setupDom = (initialSearch: string) => {
    const elementsById = new Map<string, MockElement>();
    const root = new MockElement('BODY');

    for (const match of indexHtml.matchAll(/<([a-zA-Z0-9-]+)\b([^>]*)\bid="([^"]+)"([^>]*)>/g)) {
      const [, tag, beforeId, id, afterId] = match;
      const el = new MockElement(tag);
      el.setAttribute('id', id);
      const attrs = `${beforeId} ${afterId}`;
      const dataViewMatch = attrs.match(/\bdata-view="([^"]+)"/);
      if (dataViewMatch) el.setAttribute('data-view', dataViewMatch[1]);
      if (/\bhidden\b/.test(attrs)) el.hidden = true;
      elementsById.set(id, el);
      root.appendChild(el);
    }

    const myDayBtn = new MockElement('BUTTON');
    myDayBtn.setAttribute('data-view', 'my-day');
    myDayBtn.className = 'nav-item';
    root.appendChild(myDayBtn);

    const viewButtons = [
      myDayBtn,
      elementsById.get('navSmartStarred')!,
      elementsById.get('navSmartPlanned')!,
      elementsById.get('navSmartAll')!,
      elementsById.get('navSmartTasks')!,
      elementsById.get('navSmartAssigned')!,
      elementsById.get('navSmartTrash')!,
    ].filter(Boolean);

    const docListeners = new Map<string, Array<(ev: any) => unknown>>();
    const mockDoc = {
      documentElement: new MockElement('HTML'),
      head: new MockElement('HEAD'),
      body: root,
      visibilityState: 'visible',
      createElement: (tag: string) => new MockElement(tag),
      createElementNS: (_ns: string, tag: string) => new MockElement(tag),
      getElementById: (id: string) => elementsById.get(id) ?? null,
      querySelector: (selector: string) => {
        if (selector === '.app-shell') return root;
        for (const btn of viewButtons) {
          if (btn.matchesSelector(selector)) return btn;
        }
        return root.querySelector(selector);
      },
      querySelectorAll: (selector: string) => {
        if (selector.includes('[data-view]')) return viewButtons;
        if (selector.includes('[data-mobile-view]')) return [];
        if (selector === 'dialog[open]') return [];
        return root.querySelectorAll(selector);
      },
      addEventListener: (type: string, fn: (ev: any) => unknown) => {
        const list = docListeners.get(type) ?? [];
        list.push(fn);
        docListeners.set(type, list);
      },
      removeEventListener: () => {},
      dispatchEvent: (ev: any) => {
        for (const fn of docListeners.get(ev.type) ?? []) {
          fn(ev);
        }
      },
    };

    const storageMap = new Map<string, string>();
    const localStorageMock: StorageLike = {
      getItem: (key) => storageMap.get(key) ?? null,
      setItem: (key, value) => {
        storageMap.set(key, value);
      },
    };

    const clipboardWrites: string[] = [];
    const windowListeners = new Map<string, Array<(ev: any) => unknown>>();
    const locationMock = {
      origin: 'https://plinglist.app',
      pathname: '/',
      search: initialSearch,
      hash: '',
      href: `https://plinglist.app/${initialSearch}`,
    };

    const windowMock = {
      location: locationMock,
      localStorage: localStorageMock,
      history: {
        replaceState: (_state: unknown, _title: string, url: string) => {
          const [pathPart, queryPart = ''] = url.split('?');
          locationMock.pathname = pathPart || '/';
          locationMock.search = queryPart ? `?${queryPart}` : '';
          locationMock.href = `https://plinglist.app${locationMock.pathname}${locationMock.search}`;
        },
      },
      matchMedia: () => ({ matches: false, addEventListener: () => {} }),
      addEventListener: (type: string, fn: (ev: any) => unknown) => {
        const list = windowListeners.get(type) ?? [];
        list.push(fn);
        windowListeners.set(type, list);
      },
      removeEventListener: () => {},
      setTimeout: () => 1,
      clearTimeout: () => {},
      setInterval: () => 1,
      clearInterval: () => {},
      requestAnimationFrame: (fn: () => void) => {
        fn();
        return 1;
      },
      innerWidth: 1280,
    };

    const navigatorMock = {
      language: 'de-DE',
      languages: ['de-DE'],
      userAgent: 'Mozilla/5.0 (Macintosh)',
      maxTouchPoints: 0,
      clipboard: {
        writeText: async (text: string) => {
          clipboardWrites.push(text);
        },
      },
    };

    return {
      elementsById,
      myDayBtn,
      mockDoc,
      windowMock,
      windowListeners,
      localStorageMock,
      navigatorMock,
      clipboardWrites,
      locationMock,
    };
  };

  const prevNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const setNavigator = (value: unknown): void => {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value,
    });
  };
  const prevGlobals = {
    window: (globalThis as any).window,
    document: (globalThis as any).document,
    HTMLElement: (globalThis as any).HTMLElement,
    HTMLDialogElement: (globalThis as any).HTMLDialogElement,
    HTMLInputElement: (globalThis as any).HTMLInputElement,
    HTMLSelectElement: (globalThis as any).HTMLSelectElement,
    HTMLButtonElement: (globalThis as any).HTMLButtonElement,
    HTMLTextAreaElement: (globalThis as any).HTMLTextAreaElement,
    HTMLFormElement: (globalThis as any).HTMLFormElement,
    Node: (globalThis as any).Node,
    Event: (globalThis as any).Event,
    EventSource: (globalThis as any).EventSource,
    fetch: globalThis.fetch,
  };

  try {
    // 1) Normal startup on My Day -> Trash -> My Day -> All + copy & share actions
    const dom = setupDom('');
    const seedStore = new PlinglistStore({ storage: dom.localStorageMock, locale: 'de' });
    const opmList = seedStore.addList('Projekte', 'OPM');
    const zebraList = seedStore.addList('ZEBRA', 'OPM');
    seedStore.addTask({
      listId: opmList.id,
      title: 'Mail Spennemann #iram',
      myDayDate: getLocalIsoDate(),
      reminderAt: '2026-12-20T09:00',
      note: 'Rückruf vereinbaren',
    });
    seedStore.addTask({ listId: zebraList.id, title: 'Status Kundenbefragung', myDayDate: getLocalIsoDate() });
    const toDelete = seedStore.addTask({ listId: zebraList.id, title: 'Geloeschte Aufgabe' });
    seedStore.deleteTask(toDelete.id);

    (globalThis as any).window = dom.windowMock;
    (globalThis as any).document = dom.mockDoc;
    setNavigator(dom.navigatorMock);
    (globalThis as any).HTMLElement = MockElement;
    (globalThis as any).HTMLDialogElement = MockElement;
    (globalThis as any).HTMLInputElement = MockElement;
    (globalThis as any).HTMLSelectElement = MockElement;
    (globalThis as any).HTMLButtonElement = MockElement;
    (globalThis as any).HTMLTextAreaElement = MockElement;
    (globalThis as any).HTMLFormElement = MockElement;
    (globalThis as any).Node = MockElement;
    (globalThis as any).EventSource = undefined;
    (globalThis as any).fetch = async () => new Response(JSON.stringify({ ok: false }), { status: 503 });
    (globalThis as any).Event = class MockEvent {
      type: string;
      constructor(type: string) {
        this.type = type;
      }
    };

    const { initApp } = await import('../src/web-app.ts');
    initApp('de');

    const activeList = dom.elementsById.get('activeTasksList')!;
    const copyChecklistBtn = dom.elementsById.get('copyChecklistBtn')!;
    const trashBtn = dom.elementsById.get('navSmartTrash')!;
    const allBtn = dom.elementsById.get('navSmartAll')!;
    const aboutShareBtn = dom.elementsById.get('aboutShareAppBtn')!;

    assert.equal(activeList.children.length, 2, 'My Day must render both open tasks on initial load');
    assert.equal(copyChecklistBtn.hidden, false);
    assert.equal(
      activeList.querySelectorAll('.task-meta-icon').length,
      2,
      'Reminder and note metadata must render monochrome SVG icons instead of emojis',
    );
    assert.doesNotMatch(activeList.textContent, /[⏰📝]/);

    trashBtn.click();
    assert.equal(copyChecklistBtn.hidden, true, 'Trash view must hide copyChecklistBtn');
    assert.match(activeList.textContent, /Geloeschte Aufgabe/);

    dom.myDayBtn.click();
    assert.equal(activeList.children.length, 2, 'Switching Trash -> My Day must replace trash rows with 2 tasks');
    assert.doesNotMatch(activeList.textContent, /Geloeschte Aufgabe/);

    allBtn.click();
    assert.ok(activeList.querySelectorAll('.planned-group-header').length >= 2, 'All view must render list headers');

    copyChecklistBtn.click();
    await Promise.resolve();
    assert.ok(
      dom.clipboardWrites.some((entry) => entry.includes('- [ ] Mail Spennemann #iram')),
      'copyChecklistBtn must copy markdown checklist via copyWithFeedback',
    );

    aboutShareBtn.click();
    await Promise.resolve();
    assert.ok(
      dom.clipboardWrites.some((entry) => entry === 'https://plinglist.de'),
      'aboutShareAppBtn must copy website URL via copyWithFeedback',
    );
    assert.equal(
      (dom.elementsById.get('helpIosAppLink') as any)?.href,
      'https://apps.apple.com/de/app/plinglist-to-do-checklist/id6839056838',
    );
    assert.equal(
      (dom.elementsById.get('shareIosAppLink') as any)?.href,
      'https://apps.apple.com/de/app/plinglist-to-do-checklist/id6839056838',
    );
    assert.equal(
      (dom.elementsById.get('helpWinAppLink') as any)?.href,
      'https://apps.microsoft.com/store/detail/9PMXSLWXSQ8J?cid=DevShareMCLPCS',
    );
    assert.equal(
      (dom.elementsById.get('helpGuideLink') as any)?.href,
      'https://plinglist.com/de/guide/',
    );
    assert.equal(
      (dom.elementsById.get('aboutGuideLink') as any)?.href,
      'https://plinglist.com/de/guide/',
    );

    // 2) Deep-link startup on ?view=trash&action=new&title=...&due=tomorrow&starred=1 must switch to My Day, clean URL, prefill & focus #newTaskTitle
    const quickDom = setupDom('?view=trash&action=new&title=Milch%20kaufen&due=tomorrow&starred=1');
    (globalThis as any).window = quickDom.windowMock;
    (globalThis as any).document = quickDom.mockDoc;
    setNavigator(quickDom.navigatorMock);

    initApp('de');
    const quickTitleInput = quickDom.elementsById.get('newTaskTitle')!;
    const quickDueInput = quickDom.elementsById.get('newTaskDueDate')!;
    const quickStarBtn = quickDom.elementsById.get('newTaskStarBtn')!;
    assert.equal(quickTitleInput.focusCount > 0, true);
    assert.equal(quickTitleInput.value, 'Milch kaufen');
    assert.match(quickDueInput.value, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(quickStarBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(quickDom.locationMock.search, '');

    // 3) Quick-add inline due date + @assignee parsing on form submit
    quickDueInput.value = '';
    quickTitleInput.value = 'Zahnarzt morgen @Daniel';
    quickDom.elementsById.get('addTaskForm')!.dispatchEvent({ type: 'submit' });
    assert.match(quickDom.elementsById.get('activeTasksList')!.textContent, /Zahnarzt/);
    assert.match(quickDom.elementsById.get('activeTasksList')!.textContent, /@Daniel/);

    // 4) Desktop 3-pane inspector, detail complete toggle, step multi-line paste, and my-day quick-remove
    const inspectorDom = setupDom();
    (globalThis as any).window = inspectorDom.windowMock;
    (globalThis as any).document = inspectorDom.mockDoc;
    setNavigator(inspectorDom.navigatorMock);
    initApp('de');

    const inspectorList = inspectorDom.elementsById.get('activeTasksList')!;
    const rows = inspectorList.querySelectorAll('.task-row');
    assert.equal(rows.length >= 2, true);
    for (const row of rows) {
      const trailing = row.querySelector('.task-trailing-actions');
      assert.ok(trailing, 'Expected .task-trailing-actions wrapper on .task-row');
      assert.equal(row.children.length <= 4, true, 'Expected at most 4 grid children on .task-row');
    }

    rows[0].querySelector('.task-main-btn')!.click();
    const taskDialog = inspectorDom.elementsById.get('taskDetailDialog')!;
    const appShell = inspectorDom.mockDoc.querySelector('.app-shell')!;
    assert.equal(taskDialog.open, true);
    assert.equal(taskDialog.classList.contains('is-docked'), true);
    assert.equal(taskDialog.getAttribute('closedby'), 'none');
    assert.equal(appShell.classList.contains('has-detail-pane'), true);
    assert.equal(
      inspectorList.querySelectorAll('.task-row')[0].classList.contains('is-inspector-active'),
      true,
    );

    // Simulate Chromium closedby async close-event race while taskDialog remains open
    taskDialog.dispatchEvent({ type: 'close' });
    assert.equal(taskDialog.open, true);
    assert.equal(taskDialog.classList.contains('is-docked'), true);
    assert.equal(appShell.classList.contains('has-detail-pane'), true);

    const newStepInput = inspectorDom.elementsById.get('detailNewStepInput')!;
    newStepInput.dispatchEvent({
      type: 'paste',
      clipboardData: { getData: () => '- [ ] Milk\n- [ ] Eggs\n- [ ] Bread' },
    });
    const stepsCountEl = inspectorDom.elementsById.get('detailStepsCount')!;
    assert.equal(stepsCountEl.hidden, false);
    assert.equal(stepsCountEl.textContent, '0/3');

    const detailTitleInput = inspectorDom.elementsById.get('detailTitleInput')!;
    detailTitleInput.value = 'Updated First Task';
    inspectorList.querySelectorAll('.task-row')[1].querySelector('.task-main-btn')!.click();

    const updatedRows = inspectorList.querySelectorAll('.task-row');
    assert.equal(
      updatedRows.some((r) => r.querySelector('.task-title')?.textContent === 'Updated First Task'),
      true,
    );
    const activeRow = updatedRows.find(
      (r) => r.querySelector('.task-title')?.textContent !== 'Updated First Task',
    )!;
    assert.equal(activeRow.classList.contains('is-inspector-active'), true);

    // Clicking the already-active row a second time in docked mode toggles inspector closed
    activeRow.querySelector('.task-main-btn')!.click();
    assert.equal(taskDialog.open, false);
    assert.equal(taskDialog.classList.contains('is-docked'), false);
    assert.equal(appShell.classList.contains('has-detail-pane'), false);

    // Re-open active row and verify row star toggle syncs detailStarBtn + detailCompleteBtn circle
    inspectorList.querySelectorAll('.task-row')[0].querySelector('.task-main-btn')!.click();
    assert.equal(taskDialog.open, true);
    assert.equal(taskDialog.classList.contains('is-docked'), true);

    const detailStarBtn = inspectorDom.elementsById.get('detailStarBtn')!;
    const initialDetailStar = detailStarBtn.getAttribute('aria-pressed');
    inspectorList.querySelectorAll('.task-row')[0].querySelector('.task-star-btn')!.click();
    assert.notEqual(detailStarBtn.getAttribute('aria-pressed'), initialDetailStar);

    const detailCompleteBtn = inspectorDom.elementsById.get('detailCompleteBtn')!;
    const detailCircle = detailCompleteBtn.querySelector('.task-check-circle');
    assert.ok(detailCircle, 'Expected .task-check-circle inside #detailCompleteBtn');
    assert.equal(detailCompleteBtn.getAttribute('aria-pressed'), 'false');
    detailCompleteBtn.click();
    assert.equal(detailCompleteBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(detailCompleteBtn.classList.contains('is-completed'), true);
    assert.ok(detailCompleteBtn.querySelector('.task-check-circle'), 'Expected .task-check-circle preserved');
    assert.equal(detailCompleteBtn.querySelector('.task-check-circle')!.textContent, '✓');

    (inspectorDom.mockDoc as { dispatchEvent: (ev: any) => void }).dispatchEvent({
      type: 'keydown',
      key: 'Escape',
      preventDefault: () => {},
    });
    assert.equal(taskDialog.open, false);
    assert.equal(taskDialog.classList.contains('is-docked'), false);
    assert.equal(appShell.classList.contains('has-detail-pane'), false);

    const removeMyDayBtns = inspectorList.querySelectorAll('.task-remove-myday-btn');
    assert.equal(removeMyDayBtns.length > 0, true);
    const countBefore = inspectorList.querySelectorAll('.task-row').length;
    removeMyDayBtns[0].click();
    assert.equal(inspectorList.querySelectorAll('.task-row').length, countBefore - 1);

    (inspectorDom.windowMock as { innerWidth: number }).innerWidth = 390;
    inspectorList.querySelectorAll('.task-row')[0].querySelector('.task-main-btn')!.click();
    assert.equal(taskDialog.open, true);
    assert.equal(taskDialog.classList.contains('is-docked'), false);
    assert.equal(taskDialog.getAttribute('closedby'), 'any');
    assert.equal(appShell.classList.contains('has-detail-pane'), false);

    for (const fn of dom.windowListeners.get('pagehide') ?? []) fn({});
    for (const fn of quickDom.windowListeners.get('pagehide') ?? []) fn({});
    for (const fn of inspectorDom.windowListeners.get('pagehide') ?? []) fn({});
    await new Promise((resolve) => setTimeout(resolve, 25));
  } finally {
    (globalThis as any).window = prevGlobals.window;
    (globalThis as any).document = prevGlobals.document;
    if (prevNavigatorDescriptor) {
      Object.defineProperty(globalThis, 'navigator', prevNavigatorDescriptor);
    }
    (globalThis as any).HTMLElement = prevGlobals.HTMLElement;
    (globalThis as any).HTMLDialogElement = prevGlobals.HTMLDialogElement;
    (globalThis as any).HTMLInputElement = prevGlobals.HTMLInputElement;
    (globalThis as any).HTMLSelectElement = prevGlobals.HTMLSelectElement;
    (globalThis as any).HTMLButtonElement = prevGlobals.HTMLButtonElement;
    (globalThis as any).HTMLTextAreaElement = prevGlobals.HTMLTextAreaElement;
    (globalThis as any).HTMLFormElement = prevGlobals.HTMLFormElement;
    (globalThis as any).Node = prevGlobals.Node;
    (globalThis as any).Event = prevGlobals.Event;
    (globalThis as any).EventSource = prevGlobals.EventSource;
    globalThis.fetch = prevGlobals.fetch;
  }
});

test('PlinglistStore supports batchCompleteTasks, batchMoveTasks, batchSetMyDay, and batchDeleteTasks with undo restore', () => {
  const storage = createMemoryStorage();
  const store = new PlinglistStore({ storage, locale: 'en' });
  const targetList = store.addList('Work');
  const t1 = store.addTask({ title: 'Batch A', myDayDate: null });
  const t2 = store.addTask({ title: 'Batch B', myDayDate: null });
  const t3 = store.addTask({ title: 'Batch C', myDayDate: null });

  assert.equal(store.batchSetMyDay([t1.id, t2.id], true), 2);
  assert.ok(store.tasks.find((item) => item.id === t1.id)?.myDayDate);
  assert.ok(store.tasks.find((item) => item.id === t2.id)?.myDayDate);
  assert.equal(store.tasks.find((item) => item.id === t3.id)?.myDayDate, null);

  assert.equal(store.batchMoveTasks([t1.id, t3.id], targetList.id), 2);
  assert.equal(store.tasks.find((item) => item.id === t1.id)?.listId, targetList.id);
  assert.equal(store.tasks.find((item) => item.id === t3.id)?.listId, targetList.id);

  assert.equal(store.batchCompleteTasks([t1.id, t2.id], true), 2);
  assert.equal(store.tasks.find((item) => item.id === t1.id)?.completed, true);
  assert.equal(store.tasks.find((item) => item.id === t2.id)?.completed, true);
  assert.equal(store.tasks.find((item) => item.id === t3.id)?.completed, false);

  const deletedIds = store.batchDeleteTasks([t1.id, t2.id]);
  assert.deepEqual([...deletedIds].sort(), [t1.id, t2.id].sort());
  assert.ok(store.tasks.find((item) => item.id === t1.id)?.deletedAt);
  assert.ok(store.tasks.find((item) => item.id === t2.id)?.deletedAt);

  for (const id of deletedIds) {
    store.restoreTask(id);
  }
  assert.equal(store.tasks.find((item) => item.id === t1.id)?.deletedAt, null);
  assert.equal(store.tasks.find((item) => item.id === t2.id)?.deletedAt, null);
});

test('web-app wires undo toast on delete and batch selection toolbar', () => {
  const indexHtml = fs.readFileSync(path.resolve('app/index.html'), 'utf8');
  const webAppSrc = fs.readFileSync(path.resolve('app/src/web-app.ts'), 'utf8');

  assert.match(indexHtml, /id="toggleSelectModeBtn"/);
  assert.match(indexHtml, /id="batchActionBar"/);
  assert.match(indexHtml, /id="batchSelectAllBtn"/);
  assert.match(indexHtml, /id="batchCompleteBtn"/);
  assert.match(indexHtml, /id="batchMyDayBtn"/);
  assert.match(indexHtml, /id="batchMoveSelect"/);
  assert.match(indexHtml, /id="batchDeleteBtn"/);
  assert.match(indexHtml, /id="batchCancelBtn"/);

  assert.match(webAppSrc, /function showUndoToast\(/);
  assert.match(webAppSrc, /store\.batchCompleteTasks\(/);
  assert.match(webAppSrc, /store\.batchMoveTasks\(/);
  assert.match(webAppSrc, /store\.batchSetMyDay\(/);
  assert.match(webAppSrc, /store\.batchDeleteTasks\(/);
});

test('PWA manifest defines share_target, sw.js handles push notifications, and Android CI wires SEND intent', () => {
  const manifest = JSON.parse(fs.readFileSync(path.resolve('app/manifest.webmanifest'), 'utf8')) as {
    share_target?: { action?: string; method?: string; params?: Record<string, string> };
  };
  assert.equal(manifest.share_target?.action, './');
  assert.equal(manifest.share_target?.method, 'GET');
  assert.deepEqual(manifest.share_target?.params, {
    title: 'title',
    text: 'text',
    url: 'url',
  });

  const swSrc = fs.readFileSync(path.resolve('app/sw.js'), 'utf8');
  assert.match(swSrc, /addEventListener\(['"]push['"]/);
  assert.match(swSrc, /addEventListener\(['"]notificationclick['"]/);

  const androidWorkflow = fs.readFileSync(path.resolve('.github/workflows/build-android.yml'), 'utf8');
  assert.match(androidWorkflow, /android\.intent\.action\.SEND/);

  const indexHtml = fs.readFileSync(path.resolve('app/index.html'), 'utf8');
  assert.match(indexHtml, /id="newTaskListSelect"/);
  const webAppSrc = fs.readFileSync(path.resolve('app/src/web-app.ts'), 'utf8');
  assert.match(webAppSrc, /extractInlineListMatch\(/);
  assert.match(webAppSrc, /plinglist:deep-link/);

  const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')) as { version: string };
  const tauriConf = JSON.parse(fs.readFileSync(path.resolve('src-tauri/tauri.conf.json'), 'utf8')) as {
    version: string;
    identifier: string;
    build: { frontendDist: string };
  };
  assert.equal(tauriConf.version, pkg.version);
  assert.equal(tauriConf.identifier, 'de.goork.plinglist');
  assert.equal(tauriConf.build.frontendDist, '../app/dist');

  const winWorkflow = fs.readFileSync(path.resolve('.github/workflows/build-windows.yml'), 'utf8');
  assert.match(winWorkflow, /Name="Goork\.Plinglist"/);
  assert.match(winWorkflow, /makeappx\.exe/);
});

test('Paket 1: unique userId nodeId, corrupt storage backup, multi-tab reloadFromStorage, 90-day tombstone GC, and full recurring task cloning', () => {
  const storage = createMemoryStorage();
  const storeA = new PlinglistStore({ storage, locale: 'de' });
  const listId = storeA.getDefaultTasksListId();

  // Unique nodeId derived from userId rather than shared 'web-local'
  const tNode = storeA.addTask({ listId, title: 'Node check' });
  assert.ok(tNode.hlc.endsWith(`:${storeA.userId}`), `Expected HLC to end with userId ${storeA.userId}, got ${tNode.hlc}`);

  // Corrupt storage creates backup before seeding defaults
  const corruptStorage = createMemoryStorage();
  corruptStorage.setItem('plinglist.local.v1', '{not-valid-json');
  const recovered = new PlinglistStore({ storage: corruptStorage, locale: 'de' });
  assert.equal(corruptStorage.getItem('plinglist.local.corrupt_backup'), '{not-valid-json');
  assert.ok(recovered.getActiveLists().length >= 2);

  // Multi-tab reloadFromStorage merges without firing onLocalMutation
  let mutationCount = 0;
  const tabAStorage = createMemoryStorage();
  const tabA = new PlinglistStore({
    storage: tabAStorage,
    locale: 'de',
    onLocalMutation: () => {
      mutationCount += 1;
    },
  });
  const tabB = new PlinglistStore({ storage: tabAStorage, locale: 'de' });
  const tabBTask = tabB.addTask({ listId: tabB.getDefaultTasksListId(), title: 'Aus Tab B' });
  mutationCount = 0;
  assert.equal(tabA.reloadFromStorage(), true);
  assert.equal(mutationCount, 0);
  assert.ok(tabA.tasks.some((t) => t.id === tabBTask.id && t.title === 'Aus Tab B'));

  // Recurring task preserves assignee, unchecked steps, shifted reminder, deterministic ID, and completionHistory
  const recTask = tabA.addTask({
    listId: tabA.getDefaultTasksListId(),
    title: 'Wochenplan',
    dueDate: '2026-12-01',
    reminderAt: '2026-12-01T08:30',
    recurrence: 'weekly',
    assignee: 'Daniel',
    steps: [{ title: 'Punkt 1', completed: true }, { title: 'Punkt 2', completed: false }],
  });
  const { completedTask, nextRecurringTask } = tabA.toggleTaskCompleted(recTask.id, '2026-12-01');
  assert.ok(completedTask.completionHistory?.includes('2026-12-01'));
  assert.ok(nextRecurringTask);
  assert.ok(nextRecurringTask.id.startsWith('task-rec-'));
  assert.equal(nextRecurringTask.assignee, 'Daniel');
  assert.equal(nextRecurringTask.reminderAt, '2026-12-08T08:30');
  assert.equal(nextRecurringTask.steps.length, 2);
  assert.equal(nextRecurringTask.steps.every((s) => !s.completed), true);

  // 90-day tombstone GC in local-only mode removes old scrubbed tombstones
  tabA.setPreferences({ syncEnabled: false });
  const oldTask = tabA.addTask({ listId: tabA.getDefaultTasksListId(), title: 'Alt' });
  tabA.deleteTask(oldTask.id, { permanent: true });
  const scrubbedRef = tabA.tasks.find((t) => t.id === oldTask.id)!;
  scrubbedRef.deletedAt = new Date(Date.now() - 95 * 86_400_000).toISOString();
  const gcCount = tabA.purgeExpiredTrash(Date.now());
  assert.ok(gcCount >= 1);
  assert.equal(tabA.tasks.some((t) => t.id === oldTask.id), false);
});

test('Paket 2: Windows store rate URL, Tauri CSP/deep-link/22 MSIX locales, iOS 60-cap, notification tap, and detail clear buttons', () => {
  assert.match(String(getStoreRateUrl('Windows', true)), /apps\.microsoft\.com\/detail\/9PMXSLWXSQ8J/);
  assert.equal(getStoreRateUrl('Windows', false), null);

  const indexHtml = fs.readFileSync(path.resolve('app/index.html'), 'utf8');
  assert.match(indexHtml, /id="clearDueDateBtn"/);
  assert.match(indexHtml, /id="clearReminderBtn"/);
  assert.doesNotMatch(indexHtml, /id="aboutMacAppLink"/);
  for (const id of ['aboutIosAppLink', 'helpIosAppLink', 'shareIosAppLink']) {
    assert.match(indexHtml, new RegExp(`id="${id}"[^>]*>iOS, iPadOS &amp; macOS<\\/a>`));
  }
  for (const id of ['aboutWinAppLink', 'helpWinAppLink', 'shareWinAppLink']) {
    assert.match(
      indexHtml,
      new RegExp(`id="${id}"[^>]*href="https:\\/\\/apps\\.microsoft\\.com\\/store\\/detail\\/9PMXSLWXSQ8J\\?cid=DevShareMCLPCS"`),
    );
  }
  for (const id of ['aboutAndroidAppLink', 'helpAndroidAppLink', 'shareAndroidAppLink']) {
    assert.match(
      indexHtml,
      new RegExp(`id="${id}"[^>]*href="https:\\/\\/play\\.google\\.com\\/store\\/apps\\/details\\?id=de\\.goork\\.plinglist"`),
    );
  }
  for (const id of ['aboutGuideLink', 'helpGuideLink']) {
    assert.match(indexHtml, new RegExp(`id="${id}"[^>]*href="https:\\/\\/plinglist\\.com\\/guide\\/"`));
  }

  const tauriConf = JSON.parse(fs.readFileSync(path.resolve('src-tauri/tauri.conf.json'), 'utf8')) as {
    app: { security: { csp: string | null } };
  };
  assert.ok(typeof tauriConf.app.security.csp === 'string' && tauriConf.app.security.csp.includes("default-src 'self'"));

  const libRs = fs.readFileSync(path.resolve('src-tauri/src/lib.rs'), 'utf8');
  assert.match(libRs, /__PLINGLIST_LAUNCH_URL__/);
  assert.match(libRs, /Neue Aufgabe/);

  const winWorkflow = fs.readFileSync(path.resolve('.github/workflows/build-windows.yml'), 'utf8');
  assert.match(winWorkflow, /<Resource Language="fr-fr"/);
  assert.match(winWorkflow, /<Resource Language="ja-jp"/);

  const webAppSrc = fs.readFileSync(path.resolve('app/src/web-app.ts'), 'utf8');
  assert.match(webAppSrc, /\.slice\(0,\s*60\)/);
  assert.match(webAppSrc, /localNotificationActionPerformed/);
  assert.match(webAppSrc, /SHARED_LIST_LIMIT_REACHED/);
});

test('Paket 3: local folders for joined lists, renameFolder, collapsedFolders, and global search', () => {
  const storage = createMemoryStorage();
  const store = new PlinglistStore({ storage, locale: 'de' });
  const ownList = store.addList('Steuer', 'Finanzen');
  const joinedList: TaskList = {
    id: 'list-foreign-1',
    title: 'WG Einkauf',
    folder: null,
    shared: true,
    inviteToken: 'inv-foreign-1',
    accessRole: 'editor',
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    deletedAt: null,
    hlc: '000000000001000:00000:owner-1',
  };
  store.lists.push(joinedList);

  // Foreign joined list can be assigned to a local folder without mutating remote list.folder
  store.setListFolder(joinedList.id, 'Haushalt');
  assert.equal(joinedList.folder, null);
  assert.equal(store.getEffectiveListFolder(joinedList), 'Haushalt');
  assert.ok(store.getListFolders().includes('Haushalt'));

  // renameFolder updates owned lists, local overrides, collapsedFolders, and folderFocus
  store.setPreferences({ collapsedFolders: ['Finanzen'], folderFocus: 'folder:Finanzen' });
  const renamedCount = store.renameFolder('Finanzen', 'Steuern & Recht');
  assert.equal(renamedCount, 1);
  assert.equal(store.lists.find((l) => l.id === ownList.id)?.folder, 'Steuern & Recht');
  assert.deepEqual(store.preferences.collapsedFolders, ['Steuern & Recht']);
  assert.equal(store.preferences.folderFocus, 'folder:Steuern & Recht');

  const indexHtml = fs.readFileSync(path.resolve('app/index.html'), 'utf8');
  assert.match(indexHtml, /id="renameFolderDialog"/);
  assert.match(indexHtml, /<details id="suggestionsDetails">\s*<summary>/);
  assert.match(indexHtml, /<details id="completedSection"[^>]*>\s*<summary>/);
  const webAppSrc = fs.readFileSync(path.resolve('app/src/web-app.ts'), 'utf8');
  assert.match(webAppSrc, /findTaskSearchMatchContext\(/);
  assert.match(webAppSrc, /collapsedFolders/);
  assert.match(webAppSrc, /summary\.append\(summaryTitle,\s*editFolderBtn\)/);
  assert.match(webAppSrc, /details\.append\(summary,\s*itemsWrap\)/);
  assert.doesNotMatch(webAppSrc, /details\.append\(summaryRow/);
});

test('Paket 4: reactivateTask reopens completed tasks without creating duplicates and wires quickAddSuggestions', () => {
  const store = new PlinglistStore({ storage: createMemoryStorage(), locale: 'de' });
  const listId = store.getDefaultTasksListId();
  const milk = store.addTask({
    listId,
    title: 'Milch',
    steps: [{ title: 'Bio 3,5%', completed: false }],
  });
  store.toggleTaskStep(milk.id, milk.steps[0].id);
  store.toggleTaskCompleted(milk.id, '2026-12-01');
  assert.equal(store.tasks.find((t) => t.id === milk.id)?.completed, true);

  const reopened = store.reactivateTask(milk.id, { myDayDate: '2026-12-09' });
  assert.equal(reopened.id, milk.id);
  assert.equal(reopened.completed, false);
  assert.equal(reopened.completedAt, null);
  assert.equal(reopened.myDayDate, '2026-12-09');
  assert.equal(reopened.steps[0].completed, false);
  assert.equal(store.tasks.filter((t) => t.title === 'Milch').length, 1);

  const indexHtml = fs.readFileSync(path.resolve('app/index.html'), 'utf8');
  assert.match(indexHtml, /id="quickAddSuggestions"/);
  const webAppSrc = fs.readFileSync(path.resolve('app/src/web-app.ts'), 'utf8');
  assert.match(webAppSrc, /getQuickAddSuggestions\(/);
  assert.match(webAppSrc, /store\.reactivateTask\(/);
});

test('Paket 1 build & platform: clean-clone build-app fallback, Windows CI cloud overlay order, and Rust locale fallback', () => {
  const buildWin = fs.readFileSync(path.resolve('.github/workflows/build-windows.yml'), 'utf8');
  const overlayIdx = buildWin.indexOf('Checkout private cloud brand overlay');
  const testIdx = buildWin.indexOf('Run unit tests & build web bundle');
  assert.ok(overlayIdx !== -1 && testIdx !== -1 && overlayIdx < testIdx);
  assert.match(buildWin, /generate-brand-icons\.mjs/);

  const libRs = fs.readFileSync(path.resolve('src-tauri/src/lib.rs'), 'utf8');
  assert.match(libRs, /LC_ALL/);
  assert.match(libRs, /LC_MESSAGES/);

  const buildScript = fs.readFileSync(path.resolve('scripts/build-app.mjs'), 'utf8');
  assert.match(buildScript, /apple-touch-icon\.png/);
  assert.match(buildScript, /icon-192\.png/);
  assert.match(buildScript, /icon-512\.png/);
  assert.match(buildScript, /pling\.wav/);
});

test('Paket 2 store & UI hardening: workspace isolation, pairWithSyncKey rollback, quick-add, IME, a11y, manifest, sw, locales', async () => {
  const storage = createMemoryStorage();
  const storeA = new PlinglistStore({ storage, locale: 'de' });
  const initialKey = storeA.syncKey;
  storeA.addTask({ listId: storeA.getDefaultTasksListId(), title: 'Old workspace task' });

  // Simulate another tab pairing to a new syncKey and persisting different data
  const storeB = new PlinglistStore({ storage, locale: 'de' });
  storeB.setSyncKey('pling-new-workspace-1234-5678');
  storeB.addTask({ listId: storeB.getDefaultTasksListId(), title: 'New workspace task' });
  assert.notEqual(storeB.syncKey, initialKey);

  // reloadFromStorage on storeA should adopt the new syncKey cleanly without keeping Old workspace task
  assert.equal(storeA.reloadFromStorage(), true);
  assert.equal(storeA.syncKey, 'pling-new-workspace-1234-5678');
  assert.equal(
    storeA.tasks.some((t) => t.title === 'Old workspace task'),
    false,
  );
  assert.equal(
    storeA.tasks.some((t) => t.title === 'New workspace task'),
    true,
  );

  // pairWithSyncKey rolls back on failed sync (e.g. offline/500)
  const beforeKey = storeA.syncKey;
  const beforeCount = storeA.tasks.length;
  const failingFetch: typeof fetch = async () => new Response('fail', { status: 503 });
  const pairResult = await storeA.pairWithSyncKey('pling-failed-pair-key-9999', failingFetch);
  assert.equal(pairResult.synced, false);
  assert.equal(storeA.syncKey, beforeKey);
  assert.equal(storeA.tasks.length, beforeCount);

  // duplicateList preserves effective local folder of foreign joined list
  const foreign: TaskList = {
    id: 'foreign-dup-1',
    title: 'Shared Team',
    folder: null,
    shared: true,
    inviteToken: 'inv-dup-1',
    accessRole: 'editor',
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    deletedAt: null,
    hlc: '000000000001000:00000:owner-1',
  };
  storeA.lists.push(foreign);
  storeA.setListFolder(foreign.id, 'Work');
  const dup = storeA.duplicateList(foreign.id, 'Shared Team Copy');
  assert.equal(dup.folder, 'Work');

  // Web-app & UI source checks
  const webAppSrc = fs.readFileSync(path.resolve('app/src/web-app.ts'), 'utf8');
  assert.match(webAppSrc, /pairWithSyncKey\(/);
  assert.match(webAppSrc, /pointerdown/);
  assert.match(webAppSrc, /presentation/);
  assert.match(webAppSrc, /isComposing/);
  assert.match(webAppSrc, /toReversed\(\)/);
  assert.match(webAppSrc, /renameFolderDialog/);
  assert.match(webAppSrc, /tabIndex\s*=\s*isSelected\s*\?\s*0\s*:\s*-1/);

  const indexHtml = fs.readFileSync(path.resolve('app/index.html'), 'utf8');
  assert.match(indexHtml, /aria-controls="listsTabPanel"/);
  assert.match(indexHtml, /aria-controls="syncTabPanel"/);
  assert.match(indexHtml, /tabindex="-1"/);

  const stylesCss = fs.readFileSync(path.resolve('app/styles.css'), 'utf8');
  assert.match(stylesCss, /\.link-btn:hover/);
  assert.match(stylesCss, /min-height:\s*2\.75rem/);

  const manifest = JSON.parse(fs.readFileSync(path.resolve('app/manifest.webmanifest'), 'utf8')) as {
    icons: Array<{ src: string; type?: string }>;
  };
  assert.ok(manifest.icons.some((icon) => icon.src.includes('icon-192.png')));
  assert.ok(manifest.icons.some((icon) => icon.src.includes('icon-512.png')));

  const swJs = fs.readFileSync(path.resolve('app/sw.js'), 'utf8');
  assert.match(swJs, /url\.searchParams\.has\('key'\)/);
  assert.match(swJs, /navigate/);

  const i18nSrc = fs.readFileSync(path.resolve('app/src/i18n.ts'), 'utf8');
  assert.match(i18nSrc, /\bapp_shared\b/);
  const localesDir = path.resolve('app/src/locales');
  for (const file of fs.readdirSync(localesDir).filter((f) => f.endsWith('.ts'))) {
    const content = fs.readFileSync(path.join(localesDir, file), 'utf8');
    assert.match(content, /\bapp_shared\b/, `missing app_shared in ${file}`);
  }
});

test('pairWithSyncKey preserves lastSyncErrorCode on rollback and syncWithServer chunks large payloads', async () => {
  const store = new PlinglistStore({ storage: createMemoryStorage(), locale: 'en' });
  const originalKey = store.syncKey;

  const limitRes = await store.pairWithSyncKey('pling-aaaaaa-bbbbbb-cccccc-dddddd', async () => {
    return new Response(JSON.stringify({ error: 'DEVICE_LIMIT_REACHED' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  assert.equal(limitRes.synced, false);
  assert.equal(store.syncKey, originalKey);
  assert.equal(store.lastSyncErrorCode, 'DEVICE_LIMIT_REACHED');

  const netRes = await store.pairWithSyncKey('pling-aaaaaa-bbbbbb-cccccc-dddddd', async () => {
    throw new Error('ECONNREFUSED');
  });
  assert.equal(netRes.synced, false);
  assert.equal(store.syncKey, originalKey);
  assert.equal(store.lastSyncErrorCode, 'NETWORK_ERROR');

  const httpErrStore = new PlinglistStore({ storage: createMemoryStorage(), locale: 'en' });
  const badGw = await httpErrStore.syncWithServer(async () => new Response('Bad Gateway', { status: 502 }));
  assert.equal(badGw.synced, false);
  assert.equal(httpErrStore.lastSyncErrorCode, 'HTTP_502');

  const bigStore = new PlinglistStore({ storage: createMemoryStorage(), locale: 'en' });
  const defaultListId = bigStore.getDefaultTasksListId();
  for (let i = 0; i < 3200; i += 1) {
    bigStore.addTask({ listId: defaultListId, title: `Bulk Task ${i}` });
  }
  const chunkSizes: number[] = [];
  const sinceHlcs: Array<string | null> = [];
  let totalPushedTasks = 0;
  const chunkedRes = await bigStore.syncWithServer(async (_url, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      clientLists: unknown[];
      clientTasks: unknown[];
      sinceHlc: string | null;
    };
    assert.ok(body.clientLists.length <= 500, 'clientLists chunk must be <= 500');
    assert.ok(body.clientTasks.length <= 1500, 'clientTasks chunk must be <= 1500');
    chunkSizes.push(body.clientTasks.length);
    sinceHlcs.push(body.sinceHlc);
    totalPushedTasks += body.clientTasks.length;
    return new Response(
      JSON.stringify({
        serverLists: [],
        serverTasks: [],
        cursorHlc: '000000000009000:00001:server',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  });
  assert.equal(chunkedRes.synced, true);
  assert.equal(chunkSizes.length, 3);
  assert.equal(totalPushedTasks, 3200);
  assert.equal(sinceHlcs[2], null);
  assert.equal(bigStore.lastSyncErrorCode, null);
  assert.equal(bigStore.cursorHlc, '000000000009000:00001:server');
});

test('undoTaskCompletion reverts recurring completion cleanly without duplicate task IDs', () => {
  const store = new PlinglistStore({ storage: createMemoryStorage(), locale: 'en' });
  const listId = store.getDefaultTasksListId();
  const task = store.addTask({
    listId,
    title: 'Weekly Review',
    dueDate: '2026-12-14',
    recurrence: 'weekly',
  });
  const prevHistory = task.completionHistory ? [...task.completionHistory] : [];
  const { nextRecurringTask } = store.toggleTaskCompleted(task.id, '2026-12-14');
  assert.ok(nextRecurringTask);

  store.undoTaskCompletion(task.id, nextRecurringTask.id, prevHistory);
  const reopened = store.tasks.find((t) => t.id === task.id)!;
  assert.equal(reopened.completed, false);
  assert.equal(reopened.completedAt, null);
  assert.deepEqual(reopened.completionHistory ?? [], prevHistory);

  const scrubbedClone = store.tasks.find((t) => t.id === nextRecurringTask.id)!;
  assert.ok(scrubbedClone.deletedAt !== null);
  assert.equal(scrubbedClone.title, '');

  const { nextRecurringTask: secondClone } = store.toggleTaskCompleted(task.id, '2026-12-14');
  assert.equal(secondClone?.id, nextRecurringTask.id);
  const matchingIds = store.tasks.filter((t) => t.id === nextRecurringTask.id);
  assert.equal(matchingIds.length, 1);
  assert.equal(matchingIds[0].deletedAt, null);
  assert.equal(matchingIds[0].title, 'Weekly Review');
});

test('undoTaskCompletion handles missing, deleted, and read-only tasks safely without throwing', () => {
  const store = new PlinglistStore({ storage: createMemoryStorage(), locale: 'en' });
  const listId = store.getDefaultTasksListId();
  const task = store.addTask({ listId, title: 'Ephemeral task' });
  store.toggleTaskCompleted(task.id, '2026-12-14');

  // Task deleted during the undo toast window
  store.deleteTask(task.id);
  assert.equal(store.undoTaskCompletion(task.id, null, []), null);

  // Completely unknown task ID
  assert.equal(store.undoTaskCompletion('non-existent-id', null, []), null);

  // Task in a read-only shared list (viewer)
  const roList = store.addList('Shared RO');
  const roTask = store.addTask({ listId: roList.id, title: 'RO task' });
  store.toggleTaskCompleted(roTask.id, '2026-12-14');
  roList.accessRole = 'viewer';
  assert.equal(store.undoTaskCompletion(roTask.id, null, []), null);
  assert.equal(roTask.completed, true);
});

test('importJson maps Microsoft To Do defaultList into existing system tasks list', () => {
  const store = new PlinglistStore({ storage: createMemoryStorage(), locale: 'en' });
  const msJson = JSON.stringify({
    lists: [
      {
        id: 'ms-default-xyz',
        displayName: 'Tasks',
        wellknownListName: 'defaultList',
        tasks: [{ id: 't1', title: 'Imported into system list' }],
      },
      {
        id: 'ms-proj-xyz',
        displayName: 'Projects',
        tasks: [{ id: 't2', title: 'Imported into custom list' }],
      },
    ],
  });
  const stats = store.importJson(msJson);
  assert.equal(stats.importedLists, 1);
  assert.equal(stats.importedTasks, 2);
  const systemTask = store.tasks.find((t) => t.title === 'Imported into system list');
  assert.equal(systemTask?.listId, store.getDefaultTasksListId());
});

test('web-app wires detail edit commit before toggles, visible sync errors, undo completion, Cmd/Ctrl+Z, native share backup, and large file import', () => {
  const webAppSrc = fs.readFileSync(path.resolve('app/src/web-app.ts'), 'utf8');
  const indexHtml = fs.readFileSync(path.resolve('app/index.html'), 'utf8');

  assert.match(indexHtml, /id="detailDetectedLinks"/);
  assert.match(webAppSrc, /syncLabel\.hidden\s*=\s*navigator\.onLine\s*&&\s*!store\.lastSyncErrorCode/);
  assert.match(webAppSrc, /detailMyDayBtn[\s\S]{0,180}commitTaskDetailEdits\(\)/);
  assert.match(webAppSrc, /detailStarBtn[\s\S]{0,180}commitTaskDetailEdits\(\)/);
  assert.match(webAppSrc, /undoTaskCompletion\(/);
  assert.match(webAppSrc, /task\.completionHistory \? \[\.\.\.task\.completionHistory\] : \[\]/);
  assert.match(webAppSrc, /activeUndoHandler/);
  assert.match(webAppSrc, /navigator\.share\(\{\s*files:/);
  assert.match(webAppSrc, /pendingImportRawText/);
});

test('toggleTaskCompleted cleans up spawned recurring clone when unchecked directly in place', () => {
  const store = new PlinglistStore({ storage: createMemoryStorage(), locale: 'en' });
  const listId = store.getDefaultTasksListId();
  const task = store.addTask({
    listId,
    title: 'Trash out',
    dueDate: '2026-12-14',
    recurrence: 'weekly',
  });
  const { nextRecurringTask } = store.toggleTaskCompleted(task.id, '2026-12-14');
  assert.ok(nextRecurringTask);

  store.toggleTaskCompleted(task.id, '2026-12-14');
  const reopened = store.tasks.find((t) => t.id === task.id)!;
  assert.equal(reopened.completed, false);
  const clone = store.tasks.find((t) => t.id === nextRecurringTask.id)!;
  assert.ok(clone.deletedAt !== null);
  assert.equal(clone.title, '');
});

test('UI/UX v0.1.62: sticky 3-zone sidebar, panel icon, checklist mobile tab, single-slot toasts, edge swipe, and pairing prompt', () => {
  const indexHtml = fs.readFileSync(path.resolve('app/index.html'), 'utf8');
  const stylesCss = fs.readFileSync(path.resolve('app/styles.css'), 'utf8');
  const webAppSrc = fs.readFileSync(path.resolve('app/src/web-app.ts'), 'utf8');

  assert.match(indexHtml, /id="openSidebarBtn"[\s\S]{0,120}class="btn-icon mobile-only"/);
  assert.doesNotMatch(indexHtml, /id="openSidebarBtn"[\s\S]{0,120}btn-icon-ghost/);
  assert.match(indexHtml, /id="openSidebarBtn"[\s\S]{0,600}M9 3v18/);
  assert.match(indexHtml, /id="mobileListsBtn"[\s\S]{0,600}M8 6h13M8 12h13M8 18h13/);
  assert.match(indexHtml, /class="sidebar-scroll-body"/);
  assert.match(indexHtml, /id="pairPromptBanner"/);
  assert.match(indexHtml, /id="openPairPromptBtn"/);
  assert.match(indexHtml, /id="dismissPairPromptBtn"/);

  assert.match(stylesCss, /\.sidebar\s*\{[\s\S]*?overflow:\s*hidden/);
  assert.match(stylesCss, /\.sidebar-scroll-body\s*\{[\s\S]*?overflow-y:\s*auto/);
  assert.match(stylesCss, /\.pair-prompt-banner\s*\{/);

  assert.match(webAppSrc, /clearStatusToasts/);
  assert.match(webAppSrc, /dataset\.toastKind\s*=\s*'reminder'/);
  assert.match(webAppSrc, /PAIR_PROMPT_ELIGIBLE_KEY/);
  assert.match(webAppSrc, /shareListBtn\.hidden\s*=\s*activeView === 'trash'\s*\|\|\s*\(isCustomList && isForeignList\)/);
  assert.match(webAppSrc, /syncMobileListsTabCurrent/);
});

test('syncWithServer pushes and pulls >1000 lists, >1000 distinct task listIds, and preserves revokedListIds across batches', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  const server = createServerApp(loadServerConfig({ PORT: '0' }), repo);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const serverUrl = `http://127.0.0.1:${port}`;
    const sharedKey = generateSyncKey();

    const storeA = new PlinglistStore({
      storage: createMemoryStorage(),
      locale: 'en',
      serverUrl,
      syncKey: sharedKey,
    });

    const createdLists = [];
    for (let i = 0; i < 1120; i += 1) {
      createdLists.push(storeA.addList(`List ${i}`));
    }
    // Add tasks in list #1, #500, and #1120 (plus tasks across >1000 distinct listIds)
    for (let i = 0; i < 1120; i += 1) {
      storeA.addTask({ listId: createdLists[i].id, title: `Task in list ${i}` });
    }

    const observedListIdsLengths: number[] = [];
    const observedInviteTokenCounts: number[] = [];
    const spyFetch: typeof fetch = async (input, init) => {
      if (init?.body && typeof init.body === 'string') {
        const parsed = JSON.parse(init.body) as {
          listIds?: string[];
          inviteTokens?: Record<string, string>;
        };
        observedListIdsLengths.push(parsed.listIds?.length ?? 0);
        observedInviteTokenCounts.push(Object.keys(parsed.inviteTokens ?? {}).length);
      }
      return fetch(input, init);
    };

    const syncARes = await storeA.syncWithServer(spyFetch);
    assert.equal(syncARes.synced, true);
    assert.equal(storeA.lastSyncErrorCode, null);
    assert.ok(observedListIdsLengths.length >= 3);
    for (const len of observedListIdsLengths) {
      assert.ok(len <= 1000, `batch listIds length must be <= 1000, got ${len}`);
    }
    for (const count of observedInviteTokenCounts) {
      assert.ok(count <= 1000, `batch inviteTokens count must be <= 1000, got ${count}`);
    }

    // Re-sync without edits should not lose any items and should pull 0 deltas
    const storeB = new PlinglistStore({
      storage: createMemoryStorage(),
      locale: 'en',
      serverUrl,
      syncKey: sharedKey,
    });
    const syncBRes = await storeB.syncWithServer();
    assert.equal(syncBRes.synced, true);
    assert.equal(storeB.lists.length, storeA.lists.length);
    assert.equal(storeB.tasks.length, storeA.tasks.length);
    assert.ok(storeB.lists.some((l) => l.id === createdLists[1119].id));
    assert.ok(storeB.tasks.some((t) => t.title === 'Task in list 1119'));

    // Verify revokedListIds from an earlier batch is preserved when >1000 lists force multiple batches
    const ownerStore = new PlinglistStore({
      storage: createMemoryStorage(),
      locale: 'en',
      serverUrl,
    });
    const sharedList = ownerStore.addList('Foreign Shared');
    const { list: sharedAfterEnable } = ownerStore.shareList(sharedList.id);
    const invite = sharedAfterEnable.inviteToken;
    assert.ok(invite);
    assert.equal((await ownerStore.syncWithServer()).synced, true);

    await storeB.joinSharedListByToken(invite);
    assert.ok(storeB.lists.some((l) => l.id === sharedList.id));

    ownerStore.unshareList(sharedList.id);
    assert.equal((await ownerStore.syncWithServer()).synced, true);

    const revokeSync = await storeB.syncWithServer();
    assert.equal(revokeSync.synced, true);
    assert.equal(revokeSync.revokedLists, 1);
    assert.equal(storeB.lists.some((l) => l.id === sharedList.id), false);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }
});

test('dismissQuickAddSuggestion persists and web-app supports dismissable chips + auto-collapsing My Day suggestions', () => {
  const storage = createMemoryStorage();
  const store1 = new PlinglistStore({ storage, locale: 'de' });
  const listId = store1.getDefaultTasksListId();

  store1.dismissQuickAddSuggestion(listId, '  Hafermilch  ');
  assert.equal(store1.getDismissedSuggestionTitles(listId).has('hafermilch'), true);

  const store2 = new PlinglistStore({ storage, locale: 'de' });
  assert.equal(store2.getDismissedSuggestionTitles(listId).has('hafermilch'), true);

  const webAppSrc = fs.readFileSync(path.resolve('app/src/web-app.ts'), 'utf8');
  const stylesCss = fs.readFileSync(path.resolve('app/styles.css'), 'utf8');

  assert.match(webAppSrc, /quick-add-chip-group/);
  assert.match(webAppSrc, /quick-add-chip-dismiss/);
  assert.match(webAppSrc, /dismissQuickAddSuggestion/);
  assert.match(webAppSrc, /suggestionsDetails\.open\s*=\s*false/);
  assert.match(stylesCss, /\.quick-add-chip-dismiss/);
});

test('build-android.yml enables R8 minify/shrinkResources, keep.xml, and onTrimMemory', () => {
  const androidYml = fs.readFileSync(
    path.resolve('.github/workflows/build-android.yml'),
    'utf8',
  );
  assert.match(androidYml, /minifyEnabled true/);
  assert.match(androidYml, /shrinkResources true/);
  assert.match(androidYml, /proguard-android-optimize\.txt/);
  assert.match(androidYml, /xml\/keep\.xml/);
  assert.match(androidYml, /onTrimMemory\(int level\)/);
  assert.doesNotMatch(androidYml, /freeMemory\(\)/);
});

test('task-meta-icon and sticky settings footer CSS invariants prevent emoji mismatch and clipped Save button', () => {
  const stylesCss = fs.readFileSync(path.resolve('app/styles.css'), 'utf8');
  assert.match(stylesCss, /\.task-meta-icon\s*\{[^}]*display:\s*inline-flex;/s);
  assert.match(stylesCss, /#settingsForm\s+\.dialog-footer\s*\{[^}]*bottom:\s*0;/s);
  assert.doesNotMatch(stylesCss, /#settingsForm\s+\.dialog-footer\s*\{[^}]*bottom:\s*-1\.15rem;/s);
});

test('quick-add-chip-dismiss provides 44x44px hit area and full interactive states', () => {
  const stylesCss = fs.readFileSync(path.resolve('app/styles.css'), 'utf8');
  assert.match(stylesCss, /\.quick-add-chip-dismiss\s*\{[^}]*position:\s*relative;/s);
  assert.match(
    stylesCss,
    /\.quick-add-chip-dismiss::before\s*\{[^}]*min-width:\s*2\.75rem;[^}]*min-height:\s*2\.75rem;/s,
  );
  assert.match(stylesCss, /\.quick-add-chip-dismiss:active:not\(:disabled\)/);
  assert.match(stylesCss, /\.quick-add-chip-dismiss\.is-loading/);
});

test('no SW controllerchange reload, handle-only list touch drag, scroll preservation, and mobile sidebar without 100dvh', () => {
  const webAppSrc = fs.readFileSync(path.resolve('app/src/web-app.ts'), 'utf8');
  const stylesCss = fs.readFileSync(path.resolve('app/styles.css'), 'utf8');

  assert.doesNotMatch(webAppSrc, /controllerchange[\s\S]{0,200}window\.location\.reload/);
  assert.match(webAppSrc, /listDragHandle\.addEventListener\(\s*'touchstart'/);
  assert.match(webAppSrc, /listDragHandle\.addEventListener\(\s*'touchmove'/);
  assert.doesNotMatch(webAppSrc, /btn\.addEventListener\(\s*'touchstart'/);
  assert.match(webAppSrc, /sidebarTouchScrolling/);
  assert.match(webAppSrc, /prevSidebarScrollTop/);

  const mobileSidebarBlock = stylesCss.match(/\.sidebar\s*\{[^}]*\}/);
  assert.ok(mobileSidebarBlock, 'Expected base .sidebar CSS rule');
  assert.doesNotMatch(mobileSidebarBlock[0], /height:\s*100dvh;/);
  assert.match(stylesCss, /@media\s*\(min-width:\s*768px\)\s*\{[\s\S]*?\.sidebar\s*\{[^}]*height:\s*100dvh;/);
});

test('Mac Catalyst AppDelegate handles space occlusion state and snapshot overlay without breaking iOS', () => {
  const iosYml = fs.readFileSync(
    path.resolve('.github/workflows/build-ios-macos.yml'),
    'utf8',
  );
  assert.match(iosYml, /#if targetEnvironment\(macCatalyst\)/);
  assert.match(iosYml, /NSWindowDidChangeOcclusionStateNotification/);
  assert.match(iosYml, /takeSnapshot/);
  assert.match(iosYml, /setNeedsLayout/);
  assert.match(iosYml, /webView\?\.reload\(\)/);
});

test('Android MainActivity uses EdgeToEdge.enable(this) without deprecated status/nav bar color setters', () => {
  const androidYml = fs.readFileSync(
    path.resolve('.github/workflows/build-android.yml'),
    'utf8',
  );
  assert.match(androidYml, /import androidx\.activity\.EdgeToEdge;/);
  assert.match(androidYml, /EdgeToEdge\.enable\(this\);/);
  assert.doesNotMatch(androidYml, /setStatusBarColor\s*\(/);
  assert.doesNotMatch(androidYml, /setNavigationBarColor\s*\(/);
  assert.match(androidYml, /setAppearanceLightStatusBars/);
  assert.match(androidYml, /setAppearanceLightNavigationBars/);
});


test('custom recurrence intervals work in PlinglistStore, 22 locales, and detail UI + mobile task swipe wiring', async () => {
  const store = new PlinglistStore({ storage: createMemoryStorage(), locale: 'en' });
  const listId = store.getDefaultTasksListId();
  const task = store.addTask({
    listId,
    title: 'Biweekly plant care',
    dueDate: '2026-12-01',
    recurrence: 'weekly:2',
  });
  const { nextRecurringTask } = store.toggleTaskCompleted(task.id, '2026-12-01');
  assert.ok(nextRecurringTask);
  assert.equal(nextRecurringTask.dueDate, '2026-12-15');
  assert.equal(nextRecurringTask.recurrence, 'weekly:2');

  store.undoTaskCompletion(task.id, nextRecurringTask.id, []);
  const scrubbed = store.tasks.find((t) => t.id === nextRecurringTask.id);
  assert.ok(scrubbed && scrubbed.deletedAt !== null);

  for (const locale of SUPPORTED_LOCALES) {
    const dict = await ensureLocaleLoaded(locale);
    for (const key of [
      'task.recurrenceEveryDays',
      'task.recurrenceEveryWeeks',
      'task.recurrenceEveryMonths',
      'task.recurrenceEveryYears',
    ] as const) {
      assert.match(dict[key], /\{count\}/, `${locale} ${key} missing {count}`);
      assert.doesNotMatch(dict[key], /\u2014/, `${locale} ${key} contains em-dash`);
    }
  }

  const indexHtml = fs.readFileSync(path.resolve('app/index.html'), 'utf8');
  const stylesCss = fs.readFileSync(path.resolve('app/styles.css'), 'utf8');
  const webAppSrc = fs.readFileSync(path.resolve('app/src/web-app.ts'), 'utf8');

  assert.match(
    indexHtml,
    /id="detailRecurrenceIntervalInput"[\s\S]{0,180}type="number"[\s\S]{0,120}min="1"[\s\S]{0,80}max="365"/,
  );
  assert.match(webAppSrc, /formatRecurrencePattern/);
  assert.match(webAppSrc, /parseRecurrencePattern/);
  assert.match(stylesCss, /\.task-row\.is-swipe-right-ready/);
  assert.match(stylesCss, /\.task-row\.is-swipe-left-ready/);
  assert.match(stylesCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?is-swipe-right-ready/);
  assert.match(webAppSrc, /toast\.scheduledTomorrow/);
  assert.match(webAppSrc, /clientX\s*<=\s*28/);
});

test('swipe badge renders monochrome SVG icons and help texts cover Share pairing, Cmd/Ctrl+Z, and swipe', () => {
  const stylesCss = fs.readFileSync(path.resolve('app/styles.css'), 'utf8');
  const webAppSrc = fs.readFileSync(path.resolve('app/src/web-app.ts'), 'utf8');

  assert.match(webAppSrc, /createTaskSwipeIcon/);
  assert.match(webAppSrc, /task-swipe-badge/);
  assert.match(stylesCss, /\.task-swipe-badge/);

  assert.match(t('de', 'help.tipsBody'), /Strg\/Cmd\+Z/);
  assert.match(t('de', 'help.tipsBody'), /Wisch|wischen/i);
  assert.match(t('en', 'help.tipsBody'), /Cmd\/Ctrl\+Z/);
  assert.match(t('en', 'help.tipsBody'), /Swipe/i);

  assert.match(t('de', 'help.step3Body'), /Teilen/);
  assert.match(t('en', 'help.step3Body'), /Share/);
});

test('importer dialog includes clickable Microsoft export links and web-app wires extractInlineSchedule and touch long-press select', () => {
  const indexHtml = fs.readFileSync(path.resolve('app/index.html'), 'utf8');
  const webAppSrc = fs.readFileSync(path.resolve('app/src/web-app.ts'), 'utf8');

  assert.match(indexHtml, /class="import-quick-links"[\s\S]{0,400}href="https:\/\/outlook\.live\.com"/);
  assert.match(indexHtml, /class="import-quick-links"[\s\S]{0,700}href="https:\/\/account\.microsoft\.com\/privacy"/);
  assert.match(webAppSrc, /extractInlineSchedule/);
  assert.match(webAppSrc, /longPressTimer/);
  assert.match(webAppSrc, /suppressNextClickUntil/);
});

test('detail complete toggle, step multi-line paste, my-day quick-remove, and desktop 3-pane inspector markup', () => {
  const indexHtml = fs.readFileSync(path.resolve('app/index.html'), 'utf8');
  const stylesCss = fs.readFileSync(path.resolve('app/styles.css'), 'utf8');
  const webAppSrc = fs.readFileSync(path.resolve('app/src/web-app.ts'), 'utf8');
  assert.match(indexHtml, /id="detailCompleteBtn"[\s\S]{0,300}<span class="task-check-circle"/);
  assert.match(indexHtml, /id="detailStepsCount"/);
  assert.match(indexHtml, /id="suggestionsBreakdown"/);
  assert.match(stylesCss, /\.app-shell\.has-detail-pane/);
  assert.match(stylesCss, /#taskDetailDialog\.is-docked/);
  assert.match(stylesCss, /\.task-row\.is-inspector-active/);
  assert.match(stylesCss, /\.task-remove-myday-btn/);
  assert.match(stylesCss, /\.task-trailing-actions/);
  assert.match(stylesCss, /\.task-row\.has-leading-control/);
  assert.match(stylesCss, /\.task-check-btn\.is-completed \.task-check-circle/);
  assert.match(stylesCss, /#taskDetailDialog\.is-docked[\s\S]{0,120}transition:\s*none/);
  assert.match(stylesCss, /@media\s*\(min-width:\s*1080px\)\s*\{[\s\S]{0,160}#taskDetailDialog\s*\{[^}]*transition:\s*none/);
  assert.match(webAppSrc, /dialog\[open\]:not\(\.is-docked\)/);
  assert.match(
    webAppSrc,
    /function closeDockedTaskDialog\(\)[\s\S]{0,260}taskDialog\.close\(\)[\s\S]{0,260}taskDialog\.classList\.remove\('is-docked'\)/,
  );
});

test('guest joining owner shared default list (list-groceries-*) keeps foreign list isolated and syncs writes bidirectionally', async () => {
  const repo = new SqliteSyncRepository(':memory:');
  const server = createServerApp(loadServerConfig({ PORT: '0' }), repo);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const serverUrl = `http://127.0.0.1:${port}`;

    const storageA = createMemoryStorage();
    const storeA = new PlinglistStore({
      storage: storageA,
      locale: 'de',
      nodeId: 'owner-a',
      serverUrl,
    });
    const ownerGroceries = storeA.lists.find(
      (l) => l.deletedAt === null && l.id.startsWith('list-groceries-'),
    );
    assert.ok(ownerGroceries, 'Expected owner default groceries list');

    const { inviteUrl, list: sharedOwnerList } = storeA.shareList(
      ownerGroceries.id,
      'https://plinglist.app',
    );
    const taskEditTarget = storeA.addTask({
      title: 'Milch',
      listId: sharedOwnerList.id,
    });
    const taskCompleteTarget = storeA.addTask({
      title: 'Äpfel',
      listId: sharedOwnerList.id,
    });
    assert.equal((await storeA.syncWithServer()).synced, true);

    // Guest B in a fresh private browser window (different locale to also check localization isolation)
    const storageB = createMemoryStorage();
    const storeB = new PlinglistStore({
      storage: storageB,
      locale: 'en',
      nodeId: 'guest-b',
      serverUrl,
    });
    const guestOwnGroceries = storeB.lists.find(
      (l) => l.deletedAt === null && l.id.startsWith('list-groceries-'),
    );
    assert.ok(guestOwnGroceries, 'Expected guest own default groceries list');
    assert.notEqual(guestOwnGroceries.id, sharedOwnerList.id);

    const joined = await storeB.joinSharedListByToken(inviteUrl);
    assert.equal(joined.id, sharedOwnerList.id);
    assert.equal(joined.accessRole, 'editor');

    // Foreign joined list must survive consolidateWorkspaceLists and stay distinct from B's own groceries list
    const joinedInB = storeB.getActiveLists().find((l) => l.id === sharedOwnerList.id);
    assert.ok(joinedInB, 'Owner shared list must remain in guest active lists');
    assert.equal(joinedInB.accessRole, 'editor');
    assert.equal(joinedInB.inviteToken, sharedOwnerList.inviteToken);
    assert.ok(
      storeB.getActiveLists().some((l) => l.id === guestOwnGroceries.id),
      'Guest own groceries list must remain separate',
    );

    const pulledEditTask = storeB.tasks.find((t) => t.id === taskEditTarget.id);
    const pulledCompleteTask = storeB.tasks.find((t) => t.id === taskCompleteTarget.id);
    assert.equal(pulledEditTask?.listId, sharedOwnerList.id);
    assert.equal(pulledCompleteTask?.listId, sharedOwnerList.id);
    assert.equal(storeB.isSystemTasksList(sharedOwnerList.id), false);

    // Guest B creates a new task, edits A's existing task, and completes another task of A
    const guestNewTask = storeB.addTask({
      title: 'Hafermilch',
      listId: sharedOwnerList.id,
    });
    storeB.updateTask(taskEditTarget.id, {
      title: 'Bio-Milch',
      note: '2 Liter',
    });
    storeB.toggleTaskCompleted(taskCompleteTarget.id, '2027-01-02');
    assert.equal((await storeB.syncWithServer()).synced, true);

    // Reload B from storage and sync again
    const reloadedB = new PlinglistStore({
      storage: storageB,
      locale: 'en',
      nodeId: 'guest-b-reload',
      serverUrl,
    });
    assert.equal((await reloadedB.syncWithServer()).synced, true);
    assert.ok(reloadedB.getActiveLists().some((l) => l.id === sharedOwnerList.id));
    assert.equal(reloadedB.tasks.find((t) => t.id === guestNewTask.id)?.listId, sharedOwnerList.id);
    assert.equal(reloadedB.tasks.find((t) => t.id === taskEditTarget.id)?.title, 'Bio-Milch');
    assert.equal(reloadedB.tasks.find((t) => t.id === taskCompleteTarget.id)?.completed, true);

    // Reload A from storage and sync: A must receive all of B's writes
    const reloadedA = new PlinglistStore({
      storage: storageA,
      locale: 'de',
      nodeId: 'owner-a-reload',
      serverUrl,
    });
    const syncA = await reloadedA.syncWithServer();
    assert.equal(syncA.synced, true);
    const aSeesNew = reloadedA.tasks.find((t) => t.id === guestNewTask.id);
    const aSeesEdited = reloadedA.tasks.find((t) => t.id === taskEditTarget.id);
    const aSeesCompleted = reloadedA.tasks.find((t) => t.id === taskCompleteTarget.id);
    assert.equal(aSeesNew?.title, 'Hafermilch');
    assert.equal(aSeesNew?.listId, sharedOwnerList.id);
    assert.equal(aSeesEdited?.title, 'Bio-Milch');
    assert.equal(aSeesEdited?.note, '2 Liter');
    assert.equal(aSeesCompleted?.completed, true);

    // Backup import on B after deleting B's own groceries list must not merge into A's foreign list
    const backupJson = reloadedB.exportBackupJson();
    reloadedB.deleteList(guestOwnGroceries.id, { permanent: true });
    reloadedB.importJson(backupJson);
    assert.equal(
      reloadedB.getActiveLists().find((l) => l.id === sharedOwnerList.id)?.accessRole,
      'editor',
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    repo.close();
  }
});
