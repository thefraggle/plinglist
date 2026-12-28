import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  HlcClock,
  MERGEABLE_FIELDS,
  SCRUBBED_TOMBSTONE_MAX_AGE_DAYS,
  SHARED_RECENTLY_COMPLETED_WINDOW_MS,
  compareHlc,
  computeNextDueDate,
  computeNextReminderAt,
  computeSnoozedReminderIso,
  deriveSyncTopic,
  exportPlinglistBackupJson,
  exportPlinglistCsv,
  extractHashtags,
  extractInlineAssignee,
  extractInlineDueDate,
  extractInlineListMatch,
  extractInlineSchedule,
  parseQuickActionDeepLink,
  parseRecurrencePattern,
  filterPlannedTasks,
  filterTasksByFolderFocus,
  filterTasksByQuery,
  findTaskSearchMatchContext,
  formatCompletedRelativeLabel,
  formatHlc,
  formatRecurrencePattern,
  formatTasksAsMarkdownChecklist,
  getAllOpenTasks,
  getAssignedTasks,
  getDueReminderTasks,
  getListTasks,
  getMyDaySuggestions,
  getMyDayTasks,
  getPlannedTasks,
  getQuickAddSuggestions,
  getStarredTasks,
  importMicrosoftToDoCsv,
  importMicrosoftToDoJson,
  importPlinglistBackupJson,
  importWunderlistJson,
  isRecentlyCompletedTask,
  isTaskOverdue,
  summarizeMyDaySuggestions,
  isValidSyncTopic,
  mergeListLww,
  mergeTaskLww,
  normalizeFolderFocusFilter,
  normalizeSearchText,
  parseFolderFocusFilter,
  parseMultilineTaskLines,
  resolveQuickAddTargetListId,
  sha256Hex,
  sortCompletedTasks,
  sortTasksForView,
  splitVisibleTasksForList,
  type TaskItem,
  type TaskList,
} from '../src/index.ts';

function makeTask(overrides: Partial<TaskItem> = {}): TaskItem {
  return {
    id: 'task-1',
    listId: 'list-1',
    title: 'Hafermilch kaufen',
    completed: false,
    completedAt: null,
    starred: false,
    myDayDate: null,
    dueDate: null,
    reminderAt: null,
    recurrence: null,
    note: '',
    steps: [],
    createdAt: '2026-11-22T10:00:00Z',
    updatedAt: '2026-11-22T10:00:00Z',
    deletedAt: null,
    hlc: formatHlc(1000, 0, 'dev-a'),
    ...overrides,
  };
}

test('HlcClock stays strictly monotonic even with backwards wall clock', () => {
  const clock = new HlcClock('dev-a', 5000);
  const t1 = clock.now(5000);
  const t2 = clock.now(4000);
  const t3 = clock.receive(formatHlc(6000, 3, 'dev-b'), 4500);

  assert.equal(compareHlc(t1, t2), -1);
  assert.equal(compareHlc(t2, t3), -1);
});

test('mergeTaskLww combines offline completion and concurrent note edit without data loss', () => {
  const hlcBase = formatHlc(1000, 0, 'dev-a');
  const hlcComplete = formatHlc(2000, 0, 'dev-a');
  const hlcNote = formatHlc(2500, 0, 'dev-b');

  const local = makeTask({
    completed: true,
    completedAt: '2026-11-23T12:00:00Z',
    hlc: hlcComplete,
    fieldHlcs: {
      title: hlcBase,
      completed: hlcComplete,
      completedAt: hlcComplete,
      note: hlcBase,
    },
  });

  const incoming = makeTask({
    completed: false,
    completedAt: null,
    note: 'Bio Barista Edition',
    hlc: hlcNote,
    fieldHlcs: {
      title: hlcBase,
      completed: hlcBase,
      completedAt: hlcBase,
      note: hlcNote,
    },
  });

  const merged = mergeTaskLww(local, incoming);
  assert.equal(merged.completed, true);
  assert.equal(merged.completedAt, '2026-11-23T12:00:00Z');
  assert.equal(merged.note, 'Bio Barista Edition');
});

test('My Day resets at midnight and surfaces previous/overdue items in smart suggestions', () => {
  const yesterdayTask = makeTask({ id: 't-yesterday', myDayDate: '2026-11-22' });
  const todayTask = makeTask({ id: 't-today', myDayDate: '2026-11-23' });
  const overdueTask = makeTask({ id: 't-overdue', dueDate: '2026-11-21', starred: true });
  const completedTask = makeTask({ id: 't-done', dueDate: '2026-11-23', completed: true });

  const tasks = [yesterdayTask, todayTask, overdueTask, completedTask];

  assert.deepEqual(
    getMyDayTasks(tasks, '2026-11-23').map((t) => t.id),
    ['t-today'],
  );
  assert.deepEqual(
    getMyDaySuggestions(tasks, '2026-11-23').map((t) => t.id),
    ['t-yesterday', 't-overdue'],
  );
  assert.deepEqual(
    getStarredTasks(tasks).map((t) => t.id),
    ['t-overdue'],
  );
  assert.deepEqual(
    getPlannedTasks(tasks).map((t) => t.id),
    ['t-overdue'],
  );
  assert.equal(getListTasks(tasks, 'list-1').length, 4);
});

test('1-click importers preserve lists, steps, starred status, due dates, and notes', () => {
  const hlc = formatHlc(3000, 0, 'import');

  const wlJson = JSON.stringify({
    data: {
      lists: [{ id: 10, title: 'Einkauf' }],
      tasks: [
        {
          id: 99,
          list_id: 10,
          title: 'Kaffeebohnen',
          starred: true,
          due_date: '2026-11-25',
          recurrence_type: 'week',
        },
      ],
      subtasks: [{ id: 1, task_id: 99, title: 'Ganze Bohne', completed: false }],
      notes: [{ task_id: 99, content: 'Rösterei um die Ecke' }],
    },
  });

  const wlImported = importWunderlistJson(wlJson, hlc);
  assert.equal(wlImported.lists[0].title, 'Einkauf');
  assert.equal(wlImported.tasks[0].starred, true);
  assert.equal(wlImported.tasks[0].dueDate, '2026-11-25');
  assert.equal(wlImported.tasks[0].recurrence, 'weekly');
  assert.equal(wlImported.tasks[0].note, 'Rösterei um die Ecke');
  assert.equal(wlImported.tasks[0].steps[0].title, 'Ganze Bohne');

  const msJson = JSON.stringify({
    lists: [
      {
        id: 'abc',
        displayName: 'Haushalt',
        tasks: [
          {
            id: 't1',
            title: 'Zählerstand ablesen',
            status: 'notStarted',
            importance: 'high',
            dueDateTime: { dateTime: '2026-11-30T00:00:00' },
            isReminderOn: true,
            reminderDateTime: { dateTime: '2026-11-30T09:00:00.0000000', timeZone: 'Europe/Berlin' },
            body: { content: 'Strom & Gas' },
            checklistItems: [{ id: 'c1', displayName: 'Foto machen', isChecked: true }],
          },
          {
            id: 't2',
            title: 'Ohne aktiven Reminder',
            status: 'notStarted',
            isReminderOn: false,
            reminderDateTime: { dateTime: '2026-12-01T10:30:00.0000000', timeZone: 'UTC' },
          },
        ],
      },
    ],
  });

  const msImported = importMicrosoftToDoJson(msJson, hlc);
  assert.equal(msImported.lists[0].title, 'Haushalt');
  assert.equal(msImported.tasks[0].starred, true);
  assert.equal(msImported.tasks[0].dueDate, '2026-11-30');
  assert.equal(msImported.tasks[0].reminderAt, '2026-11-30T09:00');
  assert.equal(msImported.tasks[0].note, 'Strom & Gas');
  assert.equal(msImported.tasks[0].steps[0].completed, true);
  assert.equal(msImported.tasks[1].reminderAt, null);
});

test('computeNextDueDate advances daily, weekly, weekdays, monthly and yearly cleanly', () => {
  assert.equal(computeNextDueDate('2026-11-23', 'daily'), '2026-11-24');
  assert.equal(computeNextDueDate('2026-11-23', 'weekly'), '2026-11-30');
  // 2026-11-27 is Friday -> next weekday is Monday 2026-11-30
  assert.equal(computeNextDueDate('2026-11-27', 'weekdays'), '2026-11-30');
  assert.equal(computeNextDueDate('2026-11-23', 'monthly'), '2026-12-23');
  assert.equal(computeNextDueDate('2026-11-23', 'yearly'), '2027-11-23');
});

test('mergeListLww selects newer HLC state while preserving earliest createdAt', () => {
  const local: TaskList = {
    id: 'list-1',
    title: 'Einkauf',
    shared: false,
    inviteToken: null,
    createdAt: '2026-11-22T09:00:00Z',
    updatedAt: '2026-11-22T09:00:00Z',
    deletedAt: null,
    hlc: formatHlc(1000, 0, 'dev-a'),
  };
  const incoming: TaskList = {
    id: 'list-1',
    title: 'Wocheneinkauf',
    shared: true,
    inviteToken: 'inv-123',
    createdAt: '2026-11-23T10:00:00Z',
    updatedAt: '2026-11-23T10:00:00Z',
    deletedAt: null,
    hlc: formatHlc(2000, 0, 'dev-b'),
  };

  const merged = mergeListLww(local, incoming);
  assert.equal(merged.title, 'Wocheneinkauf');
  assert.equal(merged.shared, true);
  assert.equal(merged.inviteToken, 'inv-123');
  assert.equal(merged.createdAt, '2026-11-22T09:00:00Z');
  assert.equal(merged.updatedAt, '2026-11-23T10:00:00Z');
});

test('importMicrosoftToDoCsv parses EN comma and DE semicolon CSV exports cleanly', () => {
  const hlc = formatHlc(4000, 0, 'csv');

  const enCsv = [
    'Subject,List Name,Status,Importance,Due Date,Notes',
    '"Buy ""fair"" coffee",Groceries,Not Started,High,2026-12-01,"Whole bean\nMedium roast"',
    'Archive taxes,Admin,Completed,Normal,2026-11-30,Done',
  ].join('\n');

  const enRes = importMicrosoftToDoCsv(enCsv, hlc);
  assert.equal(enRes.lists.length, 2);
  assert.equal(enRes.tasks.length, 2);
  assert.equal(enRes.tasks[0].title, 'Buy "fair" coffee');
  assert.equal(enRes.tasks[0].starred, true);
  assert.equal(enRes.tasks[0].dueDate, '2026-12-01');
  assert.equal(enRes.tasks[0].note, 'Whole bean\nMedium roast');
  assert.equal(enRes.tasks[1].completed, true);

  const deCsv = `\uFEFFBetreff;Liste;Erledigt;Priorität;Fälligkeitsdatum;Notizen\nSteuererklärung;Finanzen;ja;hoch;15.05.2027;Elster prüfen`;
  const deRes = importMicrosoftToDoCsv(deCsv, hlc);
  assert.equal(deRes.lists[0].title, 'Finanzen');
  assert.equal(deRes.tasks[0].completed, true);
  assert.equal(deRes.tasks[0].starred, true);
  assert.equal(deRes.tasks[0].dueDate, '2027-05-15');
  assert.equal(deRes.tasks[0].note, 'Elster prüfen');
});

test('getDueReminderTasks filters active uncompleted due reminders and respects firedKeys', () => {
  const nowMs = Date.parse('2026-11-24T10:30:00.000Z');
  const dueTask = makeTask({
    id: 't-due',
    reminderAt: '2026-11-24T10:25:00.000Z',
  });
  const futureTask = makeTask({
    id: 't-future',
    reminderAt: '2026-11-24T11:00:00.000Z',
  });
  const completedTask = makeTask({
    id: 't-done',
    completed: true,
    reminderAt: '2026-11-24T09:00:00.000Z',
  });
  const deletedTask = makeTask({
    id: 't-deleted',
    deletedAt: '2026-11-24T09:05:00.000Z',
    reminderAt: '2026-11-24T09:00:00.000Z',
  });

  const tasks = [dueTask, futureTask, completedTask, deletedTask];
  const due = getDueReminderTasks(tasks, nowMs);
  assert.deepEqual(
    due.map((t) => t.id),
    ['t-due'],
  );

  const firedKeys = new Set([`${dueTask.id}:${dueTask.reminderAt}`]);
  assert.deepEqual(getDueReminderTasks(tasks, nowMs, firedKeys), []);
});

test('getMyDayTasks includeDueToday, getAllOpenTasks, and sortTasksForView work cleanly', () => {
  const dueTodayTask = makeTask({ id: 't-due-today', dueDate: '2026-11-24', starred: false });
  const starredLater = makeTask({ id: 't-starred', dueDate: '2026-11-28', starred: true });
  const doneStarred = makeTask({ id: 't-done-star', completed: true, starred: true });
  const deletedTask = makeTask({ id: 't-del', deletedAt: '2026-11-24T08:00:00Z' });
  const tasks = [dueTodayTask, starredLater, doneStarred, deletedTask];

  assert.deepEqual(
    getMyDayTasks(tasks, '2026-11-24', true).map((t) => t.id),
    ['t-due-today'],
  );
  assert.deepEqual(
    getMyDaySuggestions(tasks, '2026-11-24', true).map((t) => t.id),
    [],
  );
  assert.deepEqual(
    getAllOpenTasks(tasks).map((t) => t.id),
    ['t-due-today', 't-starred'],
  );
  assert.deepEqual(
    sortTasksForView([dueTodayTask, starredLater], true).map((t) => t.id),
    ['t-starred', 't-due-today'],
  );
  assert.deepEqual(
    sortTasksForView([dueTodayTask, starredLater], false).map((t) => t.id),
    ['t-due-today', 't-starred'],
  );
});

test('filterTasksByQuery matches title, note, and step titles case-insensitively', () => {
  const t1 = makeTask({
    id: 't1',
    title: 'Kaffeebohnen kaufen',
    note: 'Rösterei um die Ecke',
    steps: [{ id: 's1', title: 'Espresso-Mahlgrad prüfen', completed: false, position: 0 }],
  });
  const t2 = makeTask({
    id: 't2',
    title: 'Steuererklärung',
    note: 'Belege sortieren',
    steps: [],
  });
  const tasks = [t1, t2];

  assert.deepEqual(filterTasksByQuery(tasks, '').map((t) => t.id), ['t1', 't2']);
  assert.deepEqual(filterTasksByQuery(tasks, '  ').map((t) => t.id), ['t1', 't2']);
  assert.deepEqual(filterTasksByQuery(tasks, 'KAFFEE').map((t) => t.id), ['t1']);
  assert.deepEqual(filterTasksByQuery(tasks, 'rösterei').map((t) => t.id), ['t1']);
  assert.deepEqual(filterTasksByQuery(tasks, 'MAHLGRAD').map((t) => t.id), ['t1']);
  assert.deepEqual(filterTasksByQuery(tasks, 'belege').map((t) => t.id), ['t2']);
  assert.deepEqual(filterTasksByQuery(tasks, 'unbekannt'), []);
});

test('planned filters, overdue detection, hashtags, assignees, sort modes, and Wunderlist folders work cleanly', () => {
  const today = '2026-11-26';
  const overdue = makeTask({ id: 't-over', dueDate: '2026-11-24', title: 'Steuern #finanzen', assignee: 'Daniel' });
  const dueToday = makeTask({ id: 't-today', dueDate: '2026-11-26', title: 'Brot @Daniel #einkauf', starred: true });
  const dueTomorrow = makeTask({ id: 't-tmr', dueDate: '2026-11-27', title: 'Alpha Task' });
  const dueWeek = makeTask({ id: 't-week', dueDate: '2026-12-01', title: 'Beta Task' });
  const dueLater = makeTask({ id: 't-later', dueDate: '2026-12-20', title: 'Urlaub planen' });
  const tasks = [overdue, dueToday, dueTomorrow, dueWeek, dueLater];

  assert.equal(isTaskOverdue(overdue, today), true);
  assert.equal(isTaskOverdue(dueToday, today), false);

  assert.deepEqual(filterPlannedTasks(tasks, 'all', today).map((t) => t.id), [
    't-over',
    't-today',
    't-tmr',
    't-week',
    't-later',
  ]);
  assert.deepEqual(filterPlannedTasks(tasks, 'overdue', today).map((t) => t.id), ['t-over']);
  assert.deepEqual(filterPlannedTasks(tasks, 'today', today).map((t) => t.id), ['t-today']);
  assert.deepEqual(filterPlannedTasks(tasks, 'tomorrow', today).map((t) => t.id), ['t-tmr']);
  assert.deepEqual(filterPlannedTasks(tasks, 'this-week', today).map((t) => t.id), [
    't-today',
    't-tmr',
    't-week',
  ]);
  assert.deepEqual(filterPlannedTasks(tasks, 'later', today).map((t) => t.id), ['t-later']);

  assert.deepEqual(extractHashtags('Steuern #finanzen #Einkauf #finanzen'), ['#finanzen', '#Einkauf']);
  assert.deepEqual(getAssignedTasks(tasks, 'daniel').map((t) => t.id), ['t-over', 't-today']);

  assert.deepEqual(sortTasksForView(tasks, false, 'title').map((t) => t.id), [
    't-tmr',
    't-week',
    't-today',
    't-over',
    't-later',
  ]);
  assert.deepEqual(sortTasksForView([overdue, dueToday], false, 'starred').map((t) => t.id), [
    't-today',
    't-over',
  ]);

  const wlWithFolders = importWunderlistJson(
    JSON.stringify({
      data: {
        folders: [{ id: 1, title: 'Workshops', list_ids: [10] }],
        lists: [{ id: 10, title: 'Workshop Q3' }],
        tasks: [],
      },
    }),
    formatHlc(5000, 0, 'wl'),
  );
  assert.equal(wlWithFolders.lists[0].folder, 'Workshops');
});

test('recently completed shared-list tasks stay in active view for 15 minutes, completed tasks sort by completedAt DESC, and relative labels format cleanly', () => {
  const nowMs = Date.parse('2026-11-29T21:30:00.000Z');
  assert.equal(SHARED_RECENTLY_COMPLETED_WINDOW_MS, 15 * 60 * 1000);

  const openTask = makeTask({ id: 't-open', listId: 'list-shared', position: 0 });
  const recentSharedTask = makeTask({
    id: 't-recent-shared',
    listId: 'list-shared',
    title: 'Milch',
    completed: true,
    completedAt: '2026-11-29T21:25:00.000Z', // 5 min ago
    updatedAt: '2026-11-29T21:25:00.000Z',
  });
  const expiredSharedTask = makeTask({
    id: 't-expired-shared',
    listId: 'list-shared',
    title: 'Brot',
    completed: true,
    completedAt: '2026-11-29T21:10:00.000Z', // 20 min ago
    updatedAt: '2026-11-29T21:10:00.000Z',
  });
  const olderSharedTask = makeTask({
    id: 't-older-shared',
    listId: 'list-shared',
    title: 'Butter',
    completed: true,
    completedAt: '2026-11-29T20:00:00.000Z',
    updatedAt: '2026-11-29T20:00:00.000Z',
  });
  const privateRecentTask = makeTask({
    id: 't-private-recent',
    listId: 'list-private',
    title: 'Kaffee',
    completed: true,
    completedAt: '2026-11-29T21:28:00.000Z', // 2 min ago, but list is not shared
    updatedAt: '2026-11-29T21:28:00.000Z',
  });
  const deletedRecentTask = makeTask({
    id: 't-deleted',
    listId: 'list-shared',
    completed: true,
    completedAt: '2026-11-29T21:29:00.000Z',
    deletedAt: '2026-11-29T21:29:30.000Z',
  });

  assert.equal(isRecentlyCompletedTask(recentSharedTask, nowMs), true);
  assert.equal(isRecentlyCompletedTask(expiredSharedTask, nowMs), false);
  assert.equal(isRecentlyCompletedTask(openTask, nowMs), false);
  assert.equal(isRecentlyCompletedTask(deletedRecentTask, nowMs), false);

  const sortedDone = sortCompletedTasks([olderSharedTask, expiredSharedTask, recentSharedTask]);
  assert.deepEqual(
    sortedDone.map((t) => t.id),
    ['t-recent-shared', 't-expired-shared', 't-older-shared'],
  );

  const sharedResult = splitVisibleTasksForList(
    [openTask, olderSharedTask, recentSharedTask, expiredSharedTask],
    {
      sharedListIds: new Set(['list-shared']),
      nowMs,
      moveStarredToTop: true,
      sortMode: 'default',
    },
  );
  assert.deepEqual(sharedResult.openTasks.map((t) => t.id), ['t-open']);
  assert.deepEqual(sharedResult.recentCompletedTasks.map((t) => t.id), ['t-recent-shared']);
  assert.deepEqual(sharedResult.archivedCompletedTasks.map((t) => t.id), [
    't-expired-shared',
    't-older-shared',
  ]);
  assert.equal(sharedResult.nextExpiryDelayMs, 10 * 60 * 1000);

  const privateResult = splitVisibleTasksForList([privateRecentTask], {
    sharedListIds: new Set(['list-shared']),
    nowMs,
    moveStarredToTop: true,
    sortMode: 'default',
  });
  assert.deepEqual(privateResult.recentCompletedTasks, []);
  assert.deepEqual(privateResult.archivedCompletedTasks.map((t) => t.id), ['t-private-recent']);
  assert.equal(privateResult.nextExpiryDelayMs, null);

  const privateOpen1 = makeTask({ id: 't-p1', listId: 'list-private', position: 1 });
  const privateHoldTask = makeTask({
    id: 't-p2-hold',
    listId: 'list-private',
    position: 2,
    completed: true,
    completedAt: '2026-11-29T21:29:59.500Z', // 500 ms ago -> stays in-place for 1.5s
    updatedAt: '2026-11-29T21:29:59.500Z',
  });
  const privateOpen3 = makeTask({ id: 't-p3', listId: 'list-private', position: 3 });
  const privateHoldResult = splitVisibleTasksForList(
    [privateOpen1, privateHoldTask, privateOpen3],
    {
      sharedListIds: new Set(['list-shared']),
      nowMs,
      moveStarredToTop: true,
      sortMode: 'default',
    },
  );
  assert.deepEqual(privateHoldResult.openTasks.map((t) => t.id), ['t-p1', 't-p2-hold', 't-p3']);
  assert.deepEqual(privateHoldResult.recentCompletedTasks, []);
  assert.deepEqual(privateHoldResult.archivedCompletedTasks, []);
  assert.equal(privateHoldResult.nextExpiryDelayMs, 1000);

  assert.equal(formatCompletedRelativeLabel('2026-11-29T21:29:40.000Z', nowMs, 'de'), 'gerade erledigt');
  assert.equal(formatCompletedRelativeLabel('2026-11-29T21:29:40.000Z', nowMs, 'en'), 'done just now');
  assert.equal(formatCompletedRelativeLabel('2026-11-29T21:25:00.000Z', nowMs, 'de'), 'vor 5 Min. erledigt');
  assert.equal(formatCompletedRelativeLabel('2026-11-29T21:25:00.000Z', nowMs, 'en'), 'done 5m ago');
  assert.equal(formatCompletedRelativeLabel('2026-11-29T19:30:00.000Z', nowMs, 'de'), 'vor 2 Std. erledigt');
  assert.equal(formatCompletedRelativeLabel('2026-11-29T19:30:00.000Z', nowMs, 'en'), 'done 2h ago');
  assert.match(formatCompletedRelativeLabel('2026-11-27T12:00:00.000Z', nowMs, 'de') ?? '', /^erledigt am /);
  assert.match(formatCompletedRelativeLabel('2026-11-27T12:00:00.000Z', nowMs, 'en') ?? '', /^done /);
  assert.equal(formatCompletedRelativeLabel(null, nowMs, 'de'), null);
});

test('folder focus filter supports all, only-folder, exclude-folder, auto-reset on missing folder, and smart quick-add target list resolution', () => {
  const lists: Array<Pick<TaskList, 'id' | 'folder' | 'accessRole'>> = [
    { id: 'list-tasks', folder: null, accessRole: 'owner' },
    { id: 'list-ro-work', folder: 'Arbeit', accessRole: 'viewer' },
    { id: 'list-work', folder: 'Arbeit', accessRole: 'owner' },
    { id: 'list-priv', folder: 'Privat', accessRole: 'owner' },
    { id: 'list-side', folder: 'Goork', accessRole: 'owner' },
  ];
  const tasks = [
    makeTask({ id: 't-default', listId: 'list-tasks' }),
    makeTask({ id: 't-work', listId: 'list-work' }),
    makeTask({ id: 't-priv', listId: 'list-priv' }),
    makeTask({ id: 't-side', listId: 'list-side' }),
  ];

  assert.deepEqual(parseFolderFocusFilter(''), { mode: 'all' });
  assert.deepEqual(parseFolderFocusFilter('folder:Arbeit', ['Arbeit', 'Privat']), {
    mode: 'only',
    folder: 'Arbeit',
  });
  assert.deepEqual(parseFolderFocusFilter('exclude:Privat', ['Arbeit', 'Privat']), {
    mode: 'exclude',
    folder: 'Privat',
  });
  assert.deepEqual(parseFolderFocusFilter('folder:Deleted', ['Arbeit', 'Privat']), { mode: 'all' });
  assert.equal(normalizeFolderFocusFilter('folder:Deleted', ['Arbeit', 'Privat']), '');
  assert.equal(normalizeFolderFocusFilter('exclude:Privat', ['Arbeit', 'Privat']), 'exclude:Privat');

  assert.deepEqual(
    filterTasksByFolderFocus(tasks, lists, '').map((t) => t.id),
    ['t-default', 't-work', 't-priv', 't-side'],
  );
  assert.deepEqual(
    filterTasksByFolderFocus(tasks, lists, 'folder:Arbeit').map((t) => t.id),
    ['t-work'],
  );
  assert.deepEqual(
    filterTasksByFolderFocus(tasks, lists, 'exclude:Privat').map((t) => t.id),
    ['t-default', 't-work', 't-side'],
  );

  // In a custom list view, activeListId always wins; in My Day with "folder:Arbeit", pick first writable list in Arbeit
  assert.equal(
    resolveQuickAddTargetListId({
      activeView: 'lists',
      activeListId: 'list-priv',
      defaultTasksListId: 'list-tasks',
      lists,
      folderFocus: 'folder:Arbeit',
    }),
    'list-priv',
  );
  assert.equal(
    resolveQuickAddTargetListId({
      activeView: 'my-day',
      activeListId: 'list-priv',
      defaultTasksListId: 'list-tasks',
      lists,
      folderFocus: 'folder:Arbeit',
    }),
    'list-work',
  );
  assert.equal(
    resolveQuickAddTargetListId({
      activeView: 'my-day',
      activeListId: 'list-priv',
      defaultTasksListId: 'list-tasks',
      lists,
      folderFocus: 'exclude:Privat',
    }),
    'list-tasks',
  );
});

test('sha256Hex and deriveSyncTopic produce deterministic 32-char capability hashes', () => {
  const vectors = [
    '',
    'abc',
    'Plinglist ÄÖÜ 🛒',
    'a'.repeat(120) + 'plinglist-multi-block-payload-check-0123456789',
  ];
  for (const input of vectors) {
    const expected = crypto.createHash('sha256').update(input, 'utf8').digest('hex');
    assert.equal(sha256Hex(input), expected);
  }

  const key = 'pling-111111-222222-333333-444444';
  const wsTopic = deriveSyncTopic('ws', key);
  const wsTrimmed = deriveSyncTopic('ws', `  ${key} \n`);
  const invTopic = deriveSyncTopic('inv', key);

  assert.equal(isValidSyncTopic(wsTopic), true);
  assert.equal(wsTopic.length, 32);
  assert.equal(wsTopic, wsTrimmed);
  assert.notEqual(wsTopic, invTopic);
  assert.equal(isValidSyncTopic(invTopic), true);
  assert.equal(deriveSyncTopic('ws', '   '), '');
  assert.equal(isValidSyncTopic('not-hex-!'), false);
  assert.equal(isValidSyncTopic(wsTopic.slice(0, 31)), false);
});

test('formatCompletedRelativeLabel supports additional locales via Intl and CSV importer handles PT/ES and Unicode lists', () => {
  const nowMs = Date.parse('2026-12-01T12:00:00.000Z');
  const fiveMinAgo = '2026-12-01T11:55:00.000Z';
  const ptLabel = formatCompletedRelativeLabel(fiveMinAgo, nowMs, 'pt');
  const esLabel = formatCompletedRelativeLabel(fiveMinAgo, nowMs, 'es');
  const jaLabel = formatCompletedRelativeLabel(fiveMinAgo, nowMs, 'ja');
  assert.ok(ptLabel && ptLabel.startsWith('✓ ') && ptLabel.includes('5'));
  assert.ok(esLabel && esLabel.startsWith('✓ ') && esLabel.includes('5'));
  assert.ok(jaLabel && jaLabel.startsWith('✓ ') && jaLabel.includes('5'));

  const hlc = formatHlc(5000, 0, 'imp');
  const ptCsv = [
    'Assunto;Categorias;Data de conclusão;Prioridade;Status;Notas',
    'Comprar leite;Mercado;2026-12-05;Alta;Concluída;Sem lactose',
  ].join('\n');
  const ptRes = importMicrosoftToDoCsv(ptCsv, hlc);
  assert.equal(ptRes.lists[0].title, 'Mercado');
  assert.equal(ptRes.tasks[0].title, 'Comprar leite');
  assert.equal(ptRes.tasks[0].dueDate, '2026-12-05');
  assert.equal(ptRes.tasks[0].starred, true);
  assert.equal(ptRes.tasks[0].completed, true);
  assert.equal(ptRes.tasks[0].note, 'Sem lactose');

  const esCsv = [
    'Asunto,Categorías,Fecha de vencimiento,Prioridad,Estado,Notas',
    'Llamar al dentista,Salud,2026-12-06,Alta,Completada,Confirmar hora',
  ].join('\n');
  const esRes = importMicrosoftToDoCsv(esCsv, hlc);
  assert.equal(esRes.lists[0].title, 'Salud');
  assert.equal(esRes.tasks[0].completed, true);

  const unicodeCsv = [
    '件名,リスト',
    '牛乳を買う,買い物',
    '会議の準備,仕事',
  ].join('\n');
  const uniRes = importMicrosoftToDoCsv(unicodeCsv, hlc);
  assert.equal(uniRes.lists.length, 2);
  assert.notEqual(uniRes.lists[0].id, uniRes.lists[1].id);
});

test('extractInlineAssignee extracts @name without matching emails and preserves solo @name', () => {
  assert.deepEqual(extractInlineAssignee('Kaffee mitbringen @Daniel'), {
    title: 'Kaffee mitbringen',
    assignee: 'Daniel',
  });
  assert.deepEqual(extractInlineAssignee('@Дмитро Купити хліб'), {
    title: 'Купити хліб',
    assignee: 'Дмитро',
  });
  assert.deepEqual(extractInlineAssignee('牛乳を買う @田中 今日'), {
    title: '牛乳を買う 今日',
    assignee: '田中',
  });
  assert.deepEqual(extractInlineAssignee('Mail an info@example.com senden'), {
    title: 'Mail an info@example.com senden',
    assignee: null,
  });
  assert.deepEqual(extractInlineAssignee('@Daniel'), {
    title: '@Daniel',
    assignee: 'Daniel',
  });
});

test('parseMultilineTaskLines parses bullets, numbered items, and markdown checkboxes', () => {
  const parsed = parseMultilineTaskLines(
    [
      '- [ ] Hafermilch',
      '- [x] Kaffeebohnen',
      '* Brot',
      '1. Äpfel',
      '2) Birnen',
      '   ',
      '✓ Joghurt',
    ].join('\r\n'),
  );
  assert.deepEqual(parsed, [
    { title: 'Hafermilch', completed: false },
    { title: 'Kaffeebohnen', completed: true },
    { title: 'Brot', completed: false },
    { title: 'Äpfel', completed: false },
    { title: 'Birnen', completed: false },
    { title: 'Joghurt', completed: true },
  ]);
  assert.equal(parseMultilineTaskLines('Single line only').length, 1);
});

test('exportPlinglistBackupJson, importPlinglistBackupJson, and exportPlinglistCsv preserve workspace data without invite secrets', () => {
  const hlc = formatHlc(9000, 0, 'bak');
  const lists: TaskList[] = [
    {
      id: 'list-tasks-abc',
      title: 'Aufgaben',
      folder: null,
      position: 0,
      shared: false,
      inviteToken: null,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
      deletedAt: null,
      hlc,
    },
    {
      id: 'list-work-1',
      title: 'Projekt, Q4',
      folder: 'Arbeit',
      position: 1,
      shared: true,
      inviteToken: 'inv-secret-123',
      readonlyInviteToken: 'inv-ro-456',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
      deletedAt: null,
      hlc,
    },
  ];
  const tasks: TaskItem[] = [
    makeTask({
      id: 'task-bak-1',
      listId: 'list-work-1',
      title: 'Release vorbereiten',
      starred: true,
      myDayDate: '2026-12-01',
      dueDate: '2026-12-05',
      reminderAt: '2026-12-05T09:00',
      recurrence: 'weekly',
      note: 'Notiz mit "Anführungszeichen"\nund Zeilenumbruch',
      assignee: 'Daniel',
      steps: [{ id: 'step-1', title: 'Changelog prüfen', completed: true, position: 0 }],
    }),
  ];

  const json = exportPlinglistBackupJson(lists, tasks);
  const parsed = JSON.parse(json) as { format: string; lists: TaskList[]; tasks: TaskItem[] };
  assert.equal(parsed.format, 'plinglist-backup-v1');
  assert.equal(parsed.lists[1].shared, false);
  assert.equal(parsed.lists[1].inviteToken, null);
  assert.equal(parsed.lists[1].readonlyInviteToken ?? null, null);

  const restored = importPlinglistBackupJson(json, formatHlc(9500, 0, 'res'));
  assert.equal(restored.lists.length, 2);
  assert.equal(restored.lists[1].folder, 'Arbeit');
  assert.equal(restored.tasks[0].steps[0].title, 'Changelog prüfen');
  assert.equal(restored.tasks[0].assignee, 'Daniel');
  assert.equal(restored.tasks[0].recurrence, 'weekly');

  const csv = exportPlinglistCsv(lists, tasks);
  const csvRestored = importMicrosoftToDoCsv(csv, formatHlc(9600, 0, 'csv'));
  assert.equal(csvRestored.lists[0].title, 'Projekt, Q4');
  assert.equal(csvRestored.tasks[0].title, 'Release vorbereiten');
  assert.equal(csvRestored.tasks[0].dueDate, '2026-12-05');
  assert.equal(csvRestored.tasks[0].starred, true);
  assert.match(csvRestored.tasks[0].note, /Notiz mit "Anführungszeichen"/);
});

test('formatTasksAsMarkdownChecklist and computeSnoozedReminderIso work cleanly', () => {
  const open = [
    makeTask({
      id: 't1',
      title: 'Hafermilch',
      dueDate: '2026-12-03',
      assignee: 'Daniel',
      steps: [
        { id: 's1', title: 'Barista-Edition', completed: true, position: 0 },
        { id: 's2', title: '2 Liter', completed: false, position: 1 },
      ],
    }),
  ];
  const done = [makeTask({ id: 't2', title: 'Kaffeebohnen', completed: true })];
  const md = formatTasksAsMarkdownChecklist('Einkauf', open, done);
  assert.equal(
    md,
    [
      '# Einkauf',
      '',
      '- [ ] Hafermilch (@Daniel, 2026-12-03)',
      '  - [x] Barista-Edition',
      '  - [ ] 2 Liter',
      '- [x] Kaffeebohnen',
    ].join('\n'),
  );

  const base = new Date(2026, 11, 2, 23, 30, 0, 0).getTime();
  assert.equal(computeSnoozedReminderIso(base, 'plus-1h'), '2026-12-03T00:30');
  assert.equal(computeSnoozedReminderIso(base, 'tomorrow-9am'), '2026-12-03T09:00');
});

test('extractInlineDueDate parses relative and ISO due dates at end of quick-add input', () => {
  assert.deepEqual(extractInlineDueDate('Hafermilch kaufen heute', '2026-12-02'), {
    title: 'Hafermilch kaufen',
    dueDate: '2026-12-02',
  });
  assert.deepEqual(extractInlineDueDate('Call Alex tomorrow', '2026-12-02'), {
    title: 'Call Alex',
    dueDate: '2026-12-03',
  });
  assert.deepEqual(extractInlineDueDate('Zahnarzt morgen', '2026-12-02'), {
    title: 'Zahnarzt',
    dueDate: '2026-12-03',
  });
  assert.deepEqual(extractInlineDueDate('Steuer übermorgen', '2026-12-02'), {
    title: 'Steuer',
    dueDate: '2026-12-04',
  });
  assert.deepEqual(extractInlineDueDate('Review next week', '2026-12-02'), {
    title: 'Review',
    dueDate: '2026-12-09',
  });
  assert.deepEqual(extractInlineDueDate('Review nächste woche', '2026-12-02'), {
    title: 'Review',
    dueDate: '2026-12-09',
  });
  assert.deepEqual(extractInlineDueDate('Release 2026-12-20', '2026-12-02'), {
    title: 'Release',
    dueDate: '2026-12-20',
  });
  assert.deepEqual(extractInlineDueDate('Ungültig 2026-02-30', '2026-12-02'), {
    title: 'Ungültig 2026-02-30',
    dueDate: null,
  });
  assert.deepEqual(extractInlineDueDate('Morgen', '2026-12-02'), {
    title: 'Morgen',
    dueDate: '2026-12-03',
  });
  assert.deepEqual(extractInlineDueDate('Today is a good day', '2026-12-02'), {
    title: 'Today is a good day',
    dueDate: null,
  });
});

test('parseQuickActionDeepLink supports web ?action=new and native plinglist://new prefill', () => {
  assert.deepEqual(
    parseQuickActionDeepLink(
      'https://plinglist.app/?action=new&title=Buy%20milk&due=tomorrow&starred=1',
      '2026-12-02',
    ),
    {
      action: 'new',
      title: 'Buy milk',
      dueDate: '2026-12-03',
      starred: true,
    },
  );
  assert.deepEqual(
    parseQuickActionDeepLink('plinglist://new?title=Call%20mom&due=2026-12-10', '2026-12-02'),
    {
      action: 'new',
      title: 'Call mom',
      dueDate: '2026-12-10',
      starred: false,
    },
  );
  assert.deepEqual(parseQuickActionDeepLink('plinglist://search', '2026-12-02'), {
    action: 'search',
    title: null,
    dueDate: null,
    starred: false,
  });
  assert.equal(parseQuickActionDeepLink('https://plinglist.app/?view=my-day', '2026-12-02'), null);
  assert.deepEqual(
    parseQuickActionDeepLink(
      'https://plinglist.app/?title=Great%20article&text=Read%20later&url=https%3A%2F%2Fexample.com',
      '2026-12-02',
    ),
    {
      action: 'new',
      title: 'Great article · Read later https://example.com',
      dueDate: null,
      starred: false,
    },
  );
  assert.deepEqual(
    parseQuickActionDeepLink(
      'https://plinglist.app/?text=https%3A%2F%2Fexample.com&url=https%3A%2F%2Fexample.com',
      '2026-12-02',
    ),
    {
      action: 'new',
      title: 'https://example.com',
      dueDate: null,
      starred: false,
    },
  );
});

test('extractInlineListMatch resolves /listName tokens without matching URLs or read-only lists', () => {
  const lists = [
    { id: 'l-tasks', title: 'Tasks', deletedAt: null, accessRole: 'owner' as const },
    { id: 'l-groceries', title: 'Groceries', deletedAt: null, accessRole: 'owner' as const },
    { id: 'l-work', title: 'Work Projects', deletedAt: null, accessRole: 'editor' as const },
    { id: 'l-ro', title: 'Readonly', deletedAt: null, accessRole: 'viewer' as const },
  ];

  assert.deepEqual(extractInlineListMatch('Buy oat milk /Groceries', lists), {
    title: 'Buy oat milk',
    listId: 'l-groceries',
  });
  assert.deepEqual(extractInlineListMatch('Send invoice /work-projects', lists), {
    title: 'Send invoice',
    listId: 'l-work',
  });
  assert.deepEqual(extractInlineListMatch('Check https://plinglist.app/guide', lists), {
    title: 'Check https://plinglist.app/guide',
    listId: null,
  });
  assert.deepEqual(extractInlineListMatch('Item /Readonly', lists), {
    title: 'Item /Readonly',
    listId: null,
  });
});

test('computeNextDueDate clamps month-end and leap-year dates without skipping months', () => {
  assert.equal(computeNextDueDate('2026-01-31', 'monthly'), '2026-02-28');
  assert.equal(computeNextDueDate('2024-01-31', 'monthly'), '2024-02-29');
  assert.equal(computeNextDueDate('2026-03-31', 'monthly'), '2026-04-30');
  assert.equal(computeNextDueDate('2026-12-31', 'monthly'), '2027-01-31');
  assert.equal(computeNextDueDate('2024-02-29', 'yearly'), '2025-02-28');
});

test('computeNextReminderAt, SCRUBBED_TOMBSTONE_MAX_AGE_DAYS, and completionHistory LWW merge work cleanly', () => {
  assert.equal(SCRUBBED_TOMBSTONE_MAX_AGE_DAYS, 90);
  assert.equal(computeNextReminderAt(null, '2026-12-01', '2026-12-08', 'weekly'), null);
  assert.equal(
    computeNextReminderAt('2026-12-01T09:30', '2026-12-01', '2026-12-08', 'weekly'),
    '2026-12-08T09:30',
  );
  assert.equal(
    computeNextReminderAt('2026-11-30T18:00', '2026-12-01', '2026-12-08', 'weekly'),
    '2026-12-07T18:00',
  );
  assert.equal(
    computeNextReminderAt('2026-12-01T08:15', null, '2026-12-08', 'weekly'),
    '2026-12-08T08:15',
  );

  const local = makeTask({
    completionHistory: ['2026-10-01', '2026-10-08', '2026-10-15', '2026-10-22'],
  });
  const incoming = makeTask({
    completionHistory: ['2026-10-15', '2026-10-29', '2026-11-05', '2026-11-12'],
  });
  const merged = mergeTaskLww(local, incoming);
  assert.deepEqual(merged.completionHistory, [
    '2026-10-08',
    '2026-10-15',
    '2026-10-22',
    '2026-10-29',
    '2026-11-05',
    '2026-11-12',
  ]);
});

test('normalizeSearchText, multi-token filterTasksByQuery ranking, and findTaskSearchMatchContext work across scripts', () => {
  assert.equal(normalizeSearchText('Müllstraße'.normalize('NFD')), 'mullstrasse');
  assert.equal(normalizeSearchText('खरीदारी'), 'खरीदारी');

  const listMetaById = new Map([
    ['l-shop', { title: 'Einkauf', folder: 'Familie' }],
    ['l-work', { title: 'Projekt Alpha', folder: 'Arbeit' }],
  ]);

  const tasks = [
    makeTask({
      id: 't-note',
      listId: 'l-shop',
      title: 'Wocheneinkauf',
      note: 'Bio Hafermilch vom Lidl mitbringen',
    }),
    makeTask({
      id: 't-prefix',
      listId: 'l-shop',
      title: 'Hafermilch Barista',
      steps: [{ id: 's1', title: '2 Packungen kaufen', completed: false, position: 0 }],
    }),
    makeTask({
      id: 't-exact',
      listId: 'l-shop',
      title: 'Milch',
    }),
    makeTask({
      id: 't-work',
      listId: 'l-work',
      title: 'Steuerbeleg prüfen',
      assignee: 'Daniel',
    }),
  ];

  const multi = filterTasksByQuery(tasks, 'hafermilch lidl', { listMetaById });
  assert.deepEqual(multi.map((t) => t.id), ['t-note']);

  const folderMatch = filterTasksByQuery(tasks, 'familie barista', { listMetaById });
  assert.deepEqual(folderMatch.map((t) => t.id), ['t-prefix']);

  const ranked = filterTasksByQuery(tasks, 'milch', { listMetaById });
  assert.equal(ranked[0].id, 't-exact');
  assert.equal(ranked[1].id, 't-prefix');

  assert.equal(findTaskSearchMatchContext(tasks[1], 'packungen'), '2 Packungen kaufen');
  assert.match(findTaskSearchMatchContext(tasks[0], 'lidl') ?? '', /Lidl/);
  assert.equal(findTaskSearchMatchContext(tasks[2], 'milch'), null);
});

test('getQuickAddSuggestions detects frequent items, cadence hints, and open duplicates', () => {
  const nowMs = Date.parse('2026-12-10T10:00:00Z');
  const tasks = [
    makeTask({
      id: 't-milk',
      listId: 'l-shop',
      title: 'Hafermilch',
      completed: true,
      completedAt: '2026-12-03T18:00:00Z',
      completionHistory: ['2026-11-12', '2026-11-19', '2026-11-26', '2026-12-03'],
    }),
    makeTask({
      id: 't-bread-1',
      listId: 'l-shop',
      title: 'Vollkornbrot',
      completed: true,
      completedAt: '2026-12-08T10:00:00Z',
    }),
    makeTask({
      id: 't-bread-2',
      listId: 'l-shop',
      title: 'Vollkornbrot',
      completed: true,
      completedAt: '2026-12-01T10:00:00Z',
    }),
    makeTask({
      id: 't-eggs',
      listId: 'l-shop',
      title: 'Eier',
      completed: false,
      completedAt: '2026-12-01T10:00:00Z',
      completionHistory: ['2026-11-20', '2026-12-01'],
    }),
    makeTask({
      id: 't-once',
      listId: 'l-shop',
      title: 'Backpapier',
      completed: true,
      completedAt: '2026-11-01T10:00:00Z',
    }),
  ];

  // Empty query on focus returns frequent completed items (cadence-due first, no already-open items, >=2 completions)
  const emptySuggestions = getQuickAddSuggestions(tasks, {
    listId: 'l-shop',
    query: '',
    nowMs,
  });
  assert.deepEqual(
    emptySuggestions.map((s) => s.title),
    ['Hafermilch', 'Vollkornbrot'],
  );
  assert.equal(emptySuggestions[0].kind, 'reactivate');
  assert.equal(emptySuggestions[0].cadenceDays, 7);
  assert.equal(emptySuggestions[0].isDueByCadence, true);

  // Typing matches both already-open duplicates and reactivatable completed items
  const typedOpen = getQuickAddSuggestions(tasks, {
    listId: 'l-shop',
    query: 'ei',
    nowMs,
  });
  assert.equal(typedOpen[0].kind, 'already-open');
  assert.equal(typedOpen[0].taskId, 't-eggs');

  const typedMilk = getQuickAddSuggestions(tasks, {
    listId: 'l-shop',
    query: 'hafer',
    nowMs,
  });
  assert.equal(typedMilk[0].kind, 'reactivate');
  assert.equal(typedMilk[0].taskId, 't-milk');
});

test('extractHashtags supports Cyrillic, CJK, Devanagari, and Vietnamese scripts', () => {
  assert.deepEqual(
    extractHashtags('Milch #покупки #買い物 #खरीदारी #muasắm'),
    ['#покупки', '#買い物', '#खरीदारी', '#muasắm'],
  );
});

test('HlcClock rolls over counter > 99999 into wallMs + 1 on now() and receive()', () => {
  assert.equal(MERGEABLE_FIELDS.length, 14);
  const clock = new HlcClock('dev-roll', 1_000_000, 99_999);
  const rolled = clock.now(1_000_000);
  assert.equal(rolled, formatHlc(1_000_001, 0, 'dev-roll'));

  const remoteMax = formatHlc(2_000_000, 99_999, 'dev-remote');
  const clock2 = new HlcClock('dev-roll', 2_000_000, 10);
  const received = clock2.receive(remoteMax, 2_000_000);
  assert.equal(received, formatHlc(2_000_001, 0, 'dev-roll'));
});

test('importPlinglistBackupJson preserves completionHistory and importMicrosoftToDoJson normalizes reminder timezones', () => {
  const backup = exportPlinglistBackupJson(
    [
      {
        id: 'l-1',
        title: 'Einkauf',
        folder: null,
        shared: false,
        inviteToken: null,
        createdAt: '2026-12-01T10:00:00Z',
        updatedAt: '2026-12-01T10:00:00Z',
        deletedAt: null,
        hlc: '000000000001000:00000:dev-1',
      },
    ],
    [
      makeTask({
        id: 't-1',
        listId: 'l-1',
        title: 'Milch',
        completionHistory: ['2026-11-20', '2026-11-27', '2026-12-04'],
      }),
    ],
  );
  const imported = importPlinglistBackupJson(backup, '000000000001000:00000:dev-1');
  assert.deepEqual(imported.tasks[0]?.completionHistory, [
    '2026-11-20',
    '2026-11-27',
    '2026-12-04',
  ]);

  const msTodoJson = JSON.stringify({
    lists: [
      {
        id: 'ms-l-1',
        displayName: 'Tasks',
        tasks: [
          {
            id: 'ms-t-1',
            title: 'UTC Reminder',
            isReminderOn: true,
            reminderDateTime: { dateTime: '2026-12-10T09:00:00.0000000', timeZone: 'UTC' },
          },
          {
            id: 'ms-t-2',
            title: 'Berlin Local Reminder',
            isReminderOn: true,
            reminderDateTime: {
              dateTime: '2026-12-10T09:00:00.0000000',
              timeZone: 'Europe/Berlin',
            },
          },
        ],
      },
    ],
  });
  const msImported = importMicrosoftToDoJson(msTodoJson, '000000000001000:00000:dev-1');
  assert.equal(msImported.tasks[0]?.reminderAt, '2026-12-10T09:00:00.000Z');
  assert.equal(msImported.tasks[1]?.reminderAt, '2026-12-10T09:00');
});

test('importMicrosoftToDoJson handles Graph recurrence variants, HTML bodies, and defaultList', () => {
  const json = JSON.stringify({
    lists: [
      {
        id: 'ms-default-123',
        displayName: 'Tasks',
        wellknownListName: 'defaultList',
        tasks: [
          {
            id: 't-abs-month',
            title: 'Rent',
            recurrence: { pattern: { type: 'absoluteMonthly' } },
            body: {
              contentType: 'html',
              content:
                '<html><head><style>body{color:red}</style></head><body><div>Line 1<br>Line 2 &amp; Link: https://example.com</div><p>Para 2</p></body></html>',
            },
          },
          {
            id: 't-rel-year',
            title: 'Tax',
            recurrence: { pattern: { type: 'relativeYearly' } },
          },
          {
            id: 't-weekdays',
            title: 'Standup',
            recurrence: {
              pattern: {
                type: 'weekly',
                daysOfWeek: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
              },
            },
          },
          {
            id: 't-weekly',
            title: 'Gym',
            recurrence: {
              pattern: {
                type: 'weekly',
                daysOfWeek: ['monday', 'thursday'],
              },
            },
          },
        ],
      },
    ],
  });

  const res = importMicrosoftToDoJson(json, '000000000001000:00000:dev-1');
  assert.equal(res.lists[0]?.id, 'list-tasks');
  assert.equal(res.tasks[0]?.listId, 'list-tasks');
  assert.equal(res.tasks[0]?.recurrence, 'monthly');
  assert.equal(
    res.tasks[0]?.note,
    'Line 1\nLine 2 & Link: https://example.com\nPara 2',
  );
  assert.equal(res.tasks[1]?.recurrence, 'yearly');
  assert.equal(res.tasks[2]?.recurrence, 'weekdays');
  assert.equal(res.tasks[3]?.recurrence, 'weekly');
});

test('getQuickAddSuggestions excludes dismissed reactivate titles while keeping already-open duplicate guard', () => {
  const baseHlc = '000000000001000:00000:dev-1';
  const tasks = [
    {
      id: 'c-1',
      listId: 'list-groceries',
      title: 'Oat milk',
      completed: true,
      completedAt: '2026-12-01T10:00:00.000Z',
      starred: false,
      myDayDate: null,
      dueDate: null,
      reminderAt: null,
      recurrence: null,
      note: '',
      steps: [],
      createdAt: '2026-12-01T09:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
      deletedAt: null,
      hlc: baseHlc,
      completionHistory: ['2026-11-24', '2026-12-01'],
    },
    {
      id: 'c-2',
      listId: 'list-groceries',
      title: 'Coffee beans',
      completed: true,
      completedAt: '2026-12-02T10:00:00.000Z',
      starred: false,
      myDayDate: null,
      dueDate: null,
      reminderAt: null,
      recurrence: null,
      note: '',
      steps: [],
      createdAt: '2026-12-02T09:00:00.000Z',
      updatedAt: '2026-12-02T10:00:00.000Z',
      deletedAt: null,
      hlc: baseHlc,
      completionHistory: ['2026-11-25', '2026-12-02'],
    },
  ];
  const nowMs = Date.parse('2026-12-16T12:00:00.000Z');
  const dismissedTitles = new Set(['oat milk']);

  const emptySuggestions = getQuickAddSuggestions(tasks, {
    listId: 'list-groceries',
    query: '',
    nowMs,
    dismissedTitles,
  });
  assert.deepEqual(
    emptySuggestions.map((s) => s.title),
    ['Coffee beans'],
  );

  const typedDismissed = getQuickAddSuggestions(tasks, {
    listId: 'list-groceries',
    query: 'oat',
    nowMs,
    dismissedTitles,
  });
  assert.equal(typedDismissed.length, 0);

  // If the user explicitly creates an open task with the same title, duplicate guard still warns
  const withOpenTask = [
    ...tasks,
    {
      ...tasks[0],
      id: 'o-1',
      completed: false,
      completedAt: null,
    },
  ];
  const typedOpen = getQuickAddSuggestions(withOpenTask, {
    listId: 'list-groceries',
    query: 'oat',
    nowMs,
    dismissedTitles,
  });
  assert.equal(typedOpen.length, 1);
  assert.equal(typedOpen[0]?.kind, 'already-open');
});

test('importMicrosoftToDoJson preserves out-of-range numeric HTML entities without throwing RangeError', () => {
  const json = JSON.stringify({
    lists: [
      {
        id: 'ms-list-invalid-entity',
        displayName: 'Notes',
        tasks: [
          {
            id: 'ms-task-1',
            title: 'Entity edge case',
            body: {
              contentType: 'html',
              content: '<p>Valid: &#65; &#x1F600; | Invalid: &#1234567; &#xFFFFFF; &#999999999999999999999999999;</p>',
            },
          },
        ],
      },
    ],
  });

  const res = importMicrosoftToDoJson(json, '000000000001000:00000:dev-1');
  assert.equal(
    res.tasks[0]?.note,
    'Valid: A 😀 | Invalid: &#1234567; &#xFFFFFF; &#999999999999999999999999999;',
  );
});

test('custom recurrence intervals: parse, format, computeNextDueDate, computeNextReminderAt, and importers', () => {
  assert.deepEqual(parseRecurrencePattern('weekly'), { unit: 'weekly', interval: 1 });
  assert.deepEqual(parseRecurrencePattern('weekly:2'), { unit: 'weekly', interval: 2 });
  assert.deepEqual(parseRecurrencePattern('daily:1'), { unit: 'daily', interval: 1 });
  assert.equal(parseRecurrencePattern('weekdays:2'), null);
  assert.equal(parseRecurrencePattern('weekly:0'), null);
  assert.equal(parseRecurrencePattern('weekly:999'), null);
  assert.equal(parseRecurrencePattern('bogus'), null);

  assert.equal(formatRecurrencePattern('weekly', 1), 'weekly');
  assert.equal(formatRecurrencePattern('weekly', 2), 'weekly:2');
  assert.equal(formatRecurrencePattern('weekdays', 3), 'weekdays');
  assert.equal(formatRecurrencePattern('daily', 500), 'daily:365');
  assert.equal(formatRecurrencePattern('', 2), null);

  assert.equal(computeNextDueDate('2026-12-01', 'daily:3'), '2026-12-04');
  assert.equal(computeNextDueDate('2026-12-01', 'weekly:2'), '2026-12-15');
  assert.equal(computeNextDueDate('2025-11-30', 'monthly:3'), '2026-02-28');
  assert.equal(computeNextDueDate('2024-02-29', 'yearly:2'), '2026-02-28');
  assert.equal(
    computeNextReminderAt('2026-12-01T09:30', '2026-12-01', '2026-12-15', 'weekly:2'),
    '2026-12-15T09:30',
  );

  const msJson = JSON.stringify({
    lists: [
      {
        id: 'ms-l1',
        displayName: 'Routines',
        tasks: [
          {
            id: 'ms-t1',
            title: 'Biweekly sync',
            recurrence: { pattern: { type: 'weekly', interval: 2, daysOfWeek: ['monday'] } },
          },
          {
            id: 'ms-t2',
            title: 'Quarterly review',
            recurrence: { pattern: { type: 'absoluteMonthly', interval: 3 } },
          },
          {
            id: 'ms-t3',
            title: 'Workday standup',
            recurrence: {
              pattern: {
                type: 'weekly',
                interval: 1,
                daysOfWeek: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
              },
            },
          },
        ],
      },
    ],
  });
  const msRes = importMicrosoftToDoJson(msJson, '000000000001000:00000:dev-1');
  assert.equal(msRes.tasks[0]?.recurrence, 'weekly:2');
  assert.equal(msRes.tasks[1]?.recurrence, 'monthly:3');
  assert.equal(msRes.tasks[2]?.recurrence, 'weekdays');

  const wlJson = JSON.stringify({
    data: {
      lists: [{ id: 1, title: 'Chores' }],
      tasks: [{ id: 10, list_id: 1, title: 'Wash sheets', recurrence_type: 'week', recurrence_count: 2 }],
    },
  });
  const wlRes = importWunderlistJson(wlJson, '000000000001000:00000:dev-1');
  assert.equal(wlRes.tasks[0]?.recurrence, 'weekly:2');

  const backupJson = exportPlinglistBackupJson(msRes.lists, [
    msRes.tasks[0]!,
    { ...msRes.tasks[1]!, recurrence: 'invalid:99' as unknown as 'monthly' },
  ]);
  const restored = importPlinglistBackupJson(backupJson, '000000000001001:00000:dev-1');
  assert.equal(restored.tasks[0]?.recurrence, 'weekly:2');
  assert.equal(restored.tasks[1]?.recurrence, null);
});


test('extractInlineDueDate supports DD.MM. & month names and extractInlineSchedule parses inline reminder times', () => {
  assert.deepEqual(extractInlineDueDate('Steuererklärung 15.01.', '2026-12-22'), {
    title: 'Steuererklärung',
    dueDate: '2027-01-15',
  });
  assert.deepEqual(extractInlineDueDate('Zahnarzt 28.12.', '2026-12-22'), {
    title: 'Zahnarzt',
    dueDate: '2026-12-28',
  });
  assert.deepEqual(extractInlineDueDate('Vertrag 15.03.2027', '2026-12-22'), {
    title: 'Vertrag',
    dueDate: '2027-03-15',
  });
  assert.deepEqual(extractInlineDueDate('Renew passport jan 15', '2026-12-22'), {
    title: 'Renew passport',
    dueDate: '2027-01-15',
  });
  assert.deepEqual(extractInlineDueDate('Milk 3.5', '2026-12-22'), {
    title: 'Milk 3.5',
    dueDate: null,
  });

  assert.deepEqual(extractInlineSchedule('Zahnarzt morgen 09:00', '2026-12-22'), {
    title: 'Zahnarzt',
    dueDate: '2026-12-23',
    reminderTime: '09:00',
    reminderAt: '2026-12-23T09:00',
  });
  assert.deepEqual(extractInlineSchedule('Zahnarzt morgen um 9 Uhr', '2026-12-22'), {
    title: 'Zahnarzt',
    dueDate: '2026-12-23',
    reminderTime: '09:00',
    reminderAt: '2026-12-23T09:00',
  });
  assert.deepEqual(extractInlineSchedule('Call dentist tomorrow at 2:30pm', '2026-12-22'), {
    title: 'Call dentist',
    dueDate: '2026-12-23',
    reminderTime: '14:30',
    reminderAt: '2026-12-23T14:30',
  });
  assert.deepEqual(extractInlineSchedule('Standup at 9am', '2026-12-22'), {
    title: 'Standup',
    dueDate: null,
    reminderTime: '09:00',
    reminderAt: '2026-12-22T09:00',
  });
  assert.deepEqual(extractInlineSchedule('Buy 3 apples', '2026-12-22'), {
    title: 'Buy 3 apples',
    dueDate: null,
    reminderTime: null,
    reminderAt: null,
  });
});

test('summarizeMyDaySuggestions counts overdue, dueToday, and rollover tasks separately', () => {
  const today = '2026-12-28';
  const tasks = [
    makeTask({ id: 'overdue', title: 'Overdue', dueDate: '2026-12-27', myDayDate: null }),
    makeTask({ id: 'due-today', title: 'Due today', dueDate: today, myDayDate: null }),
    makeTask({ id: 'rollover', title: 'Yesterday My Day', dueDate: null, myDayDate: '2026-12-27' }),
    makeTask({ id: 'already-in-my-day', title: 'Today My Day', dueDate: '2026-12-26', myDayDate: today }),
    makeTask({ id: 'done', title: 'Completed overdue', dueDate: '2026-12-25', completed: true }),
  ];

  assert.deepEqual(summarizeMyDaySuggestions(tasks, today, false), {
    totalCount: 3,
    overdueCount: 1,
    dueTodayCount: 1,
    rolloverCount: 1,
  });

  assert.deepEqual(summarizeMyDaySuggestions(tasks, today, true), {
    totalCount: 2,
    overdueCount: 1,
    dueTodayCount: 0,
    rolloverCount: 1,
  });
});
