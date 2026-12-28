import type {
  IntervalRecurrenceUnit,
  PlannedFilterId,
  RecurrencePattern,
  RecurrenceUnit,
  SmartViewId,
  TaskItem,
  TaskList,
  TaskSortMode,
} from './types.ts';

export interface ParsedRecurrence {
  unit: RecurrenceUnit;
  interval: number;
}

const BASE_RECURRENCE_UNITS = new Set<string>([
  'daily',
  'weekdays',
  'weekly',
  'monthly',
  'yearly',
]);

export function parseRecurrencePattern(
  recurrence: string | null | undefined,
): ParsedRecurrence | null {
  if (!recurrence) return null;
  if (BASE_RECURRENCE_UNITS.has(recurrence)) {
    return { unit: recurrence as RecurrenceUnit, interval: 1 };
  }
  const match = recurrence.match(/^(daily|weekly|monthly|yearly):(\d+)$/);
  if (!match) return null;
  const interval = Number(match[2]);
  if (!Number.isInteger(interval) || interval < 1 || interval > 365) {
    return null;
  }
  return { unit: match[1] as IntervalRecurrenceUnit, interval };
}

export function formatRecurrencePattern(
  unit: RecurrenceUnit | '' | null | undefined,
  interval = 1,
): RecurrencePattern | null {
  if (!unit) return null;
  if (unit === 'weekdays') return 'weekdays';
  const clamped = Math.min(365, Math.max(1, Math.trunc(Number(interval) || 1)));
  return clamped === 1 ? unit : `${unit}:${clamped}`;
}

function isActive(task: TaskItem): boolean {
  return task.deletedAt === null;
}

/**
 * Advances a YYYY-MM-DD date string deterministically in UTC according to the recurrence pattern.
 */
export function computeNextDueDate(
  currentDueDate: string,
  recurrence: RecurrencePattern,
): string {
  const parsed = parseRecurrencePattern(recurrence);
  if (!parsed) {
    throw new Error(`Invalid recurrence pattern: ${recurrence}`);
  }
  const match = currentDueDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    throw new Error(`Invalid ISO calendar date: ${currentDueDate}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month, day));

  switch (parsed.unit) {
    case 'daily':
      date.setUTCDate(date.getUTCDate() + parsed.interval);
      break;
    case 'weekly':
      date.setUTCDate(date.getUTCDate() + 7 * parsed.interval);
      break;
    case 'weekdays': {
      do {
        date.setUTCDate(date.getUTCDate() + 1);
      } while (date.getUTCDay() === 0 || date.getUTCDay() === 6);
      break;
    }
    case 'monthly': {
      const totalMonths = year * 12 + month + parsed.interval;
      const targetYear = Math.floor(totalMonths / 12);
      const targetMonth = totalMonths % 12;
      const maxDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
      date.setUTCFullYear(targetYear, targetMonth, Math.min(day, maxDay));
      break;
    }
    case 'yearly': {
      const targetYear = year + parsed.interval;
      const maxDay = new Date(Date.UTC(targetYear, month + 1, 0)).getUTCDate();
      date.setUTCFullYear(targetYear, month, Math.min(day, maxDay));
      break;
    }
  }

  return date.toISOString().slice(0, 10);
}

/**
 * Advances a local YYYY-MM-DDTHH:mm reminder timestamp when a recurring task is completed,
 * keeping the same offset relative to dueDate (or advancing by the recurrence pattern).
 */
export function computeNextReminderAt(
  currentReminderAt: string | null,
  currentDueDate: string | null,
  nextDueDate: string,
  recurrence: RecurrencePattern,
): string | null {
  if (!currentReminderAt) return null;
  const match = currentReminderAt.trim().match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  if (!match) return null;
  const remDate = match[1];
  const timePart = match[2];

  if (currentDueDate && /^\d{4}-\d{2}-\d{2}$/.test(currentDueDate)) {
    if (remDate === currentDueDate) {
      return `${nextDueDate}T${timePart}`;
    }
    const curDueMs = Date.parse(`${currentDueDate}T00:00:00Z`);
    const nextDueMs = Date.parse(`${nextDueDate}T00:00:00Z`);
    const remDateMs = Date.parse(`${remDate}T00:00:00Z`);
    if (Number.isFinite(curDueMs) && Number.isFinite(nextDueMs) && Number.isFinite(remDateMs)) {
      const shifted = new Date(remDateMs + (nextDueMs - curDueMs));
      return `${shifted.toISOString().slice(0, 10)}T${timePart}`;
    }
  }

  return `${computeNextDueDate(remDate, recurrence)}T${timePart}`;
}

/**
 * Midnight reset is implicit and timezone-safe: a task is in "My Day" when
 * its myDayDate matches the user's current local calendar date (YYYY-MM-DD),
 * or optionally when its dueDate matches today.
 */
export function isMyDayTask(
  task: TaskItem,
  todayIsoDate: string,
  includeDueToday = false,
): boolean {
  if (!isActive(task)) return false;
  if (task.myDayDate === todayIsoDate) return true;
  return includeDueToday && !task.completed && task.dueDate === todayIsoDate;
}

export function getMyDayTasks(
  tasks: TaskItem[],
  todayIsoDate: string,
  includeDueToday = false,
): TaskItem[] {
  return tasks.filter((task) => isMyDayTask(task, todayIsoDate, includeDueToday));
}

/**
 * Smart suggestions for My Day: uncompleted active tasks not yet in today's My Day
 * that are overdue, due today (when not auto-included), or rolled over from an earlier My Day date.
 */
export function getMyDaySuggestions(
  tasks: TaskItem[],
  todayIsoDate: string,
  includeDueToday = false,
): TaskItem[] {
  return tasks.filter((task) => {
    if (!isActive(task) || task.completed || isMyDayTask(task, todayIsoDate, includeDueToday)) {
      return false;
    }
    const isDueOrOverdue =
      task.dueDate !== null &&
      (includeDueToday ? task.dueDate < todayIsoDate : task.dueDate <= todayIsoDate);
    const isFromPreviousMyDay = task.myDayDate !== null && task.myDayDate < todayIsoDate;
    return isDueOrOverdue || isFromPreviousMyDay;
  });
}

export interface MyDaySuggestionsSummary {
  totalCount: number;
  overdueCount: number;
  dueTodayCount: number;
  rolloverCount: number;
}

/**
 * Summarizes My Day suggestions into overdue, due-today, and rollover counts
 * so My Day can surface urgent deadlines without forcing auto-add.
 */
export function summarizeMyDaySuggestions(
  tasks: TaskItem[],
  todayIsoDate: string,
  includeDueToday = false,
): MyDaySuggestionsSummary {
  const items = getMyDaySuggestions(tasks, todayIsoDate, includeDueToday);
  let overdueCount = 0;
  let dueTodayCount = 0;
  for (const task of items) {
    if (task.dueDate !== null && task.dueDate < todayIsoDate) {
      overdueCount += 1;
    } else if (task.dueDate === todayIsoDate) {
      dueTodayCount += 1;
    }
  }
  return {
    totalCount: items.length,
    overdueCount,
    dueTodayCount,
    rolloverCount: items.length - overdueCount - dueTodayCount,
  };
}

export function getStarredTasks(tasks: TaskItem[]): TaskItem[] {
  return tasks.filter((task) => isActive(task) && task.starred && !task.completed);
}

export function isTaskOverdue(task: TaskItem, todayIsoDate: string): boolean {
  return (
    isActive(task) &&
    !task.completed &&
    task.dueDate !== null &&
    task.dueDate < todayIsoDate
  );
}

export function getPlannedTasks(tasks: TaskItem[]): TaskItem[] {
  return tasks
    .filter((task) => isActive(task) && !task.completed && task.dueDate !== null)
    .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));
}

export function filterPlannedTasks(
  tasks: TaskItem[],
  filter: PlannedFilterId,
  todayIsoDate: string,
): TaskItem[] {
  const base = getPlannedTasks(tasks);
  if (filter === 'all') return base;
  if (filter === 'overdue') {
    return base.filter((task) => task.dueDate! < todayIsoDate);
  }
  if (filter === 'today') {
    return base.filter((task) => task.dueDate === todayIsoDate);
  }
  const tomorrowIso = computeNextDueDate(todayIsoDate, 'daily');
  if (filter === 'tomorrow') {
    return base.filter((task) => task.dueDate === tomorrowIso);
  }
  const weekEndIso = computeNextDueDate(todayIsoDate, 'weekly');
  if (filter === 'this-week') {
    return base.filter((task) => task.dueDate! >= todayIsoDate && task.dueDate! <= weekEndIso);
  }
  return base.filter((task) => task.dueDate! > weekEndIso);
}

export function extractHashtags(text: string): string[] {
  const tags: string[] = [];
  const seen = new Set<string>();
  const regex = /(?:^|\s)(#[\p{L}\p{N}\p{M}_-]+)/gu;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const raw = match[1].trim();
    const key = raw.toLowerCase();
    if (raw.length > 1 && !seen.has(key)) {
      seen.add(key);
      tags.push(raw);
    }
  }
  return tags;
}

export function getAssignedTasks(
  tasks: TaskItem[],
  displayName?: string | null,
): TaskItem[] {
  const cleanName = (displayName ?? '').trim().replace(/^@+/, '').toLowerCase();
  return tasks.filter((task) => {
    if (!isActive(task) || task.completed) return false;
    const assignee = (task.assignee ?? '').trim().replace(/^@+/, '').toLowerCase();
    if (!cleanName) {
      return assignee.length > 0;
    }
    return assignee === cleanName || task.title.toLowerCase().includes(`@${cleanName}`);
  });
}

export function getAllOpenTasks(tasks: TaskItem[]): TaskItem[] {
  return tasks.filter((task) => isActive(task) && !task.completed);
}

/**
 * Normalizes text for accent- and NFD/NFC-tolerant search without stripping
 * non-Latin combining vowel signs (e.g. Hindi/Marathi/Bengali matras).
 */
export function normalizeSearchText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .normalize('NFC')
    .toLowerCase()
    .trim();
}

export function filterTasksByQuery(
  tasks: TaskItem[],
  rawQuery: string,
  options?: {
    listMetaById?: ReadonlyMap<string, { title: string; folder?: string | null }>;
  },
): TaskItem[] {
  const normalizedQuery = normalizeSearchText(rawQuery);
  if (!normalizedQuery) return tasks;
  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return tasks;

  const scored: Array<{ task: TaskItem; score: number; index: number }> = [];
  for (let i = 0; i < tasks.length; i += 1) {
    const task = tasks[i];
    const normTitle = normalizeSearchText(task.title);
    const normNote = normalizeSearchText(task.note);
    const normDue = normalizeSearchText(task.dueDate ?? '');
    const normAssignee = task.assignee ? normalizeSearchText(task.assignee.replace(/^@+/, '')) : '';
    const normSteps = task.steps.map((s) => normalizeSearchText(s.title));
    const listMeta = options?.listMetaById?.get(task.listId);
    const normList = listMeta
      ? normalizeSearchText(`${listMeta.title} ${listMeta.folder ?? ''}`)
      : '';

    const matchesAll = tokens.every((token) => {
      const cleanToken = token.startsWith('@') && token.length > 1 ? token.slice(1) : token;
      if (normTitle.includes(token)) return true;
      if (normNote.includes(token)) return true;
      if (normDue && normDue.includes(token)) return true;
      if (normAssignee && normAssignee.includes(cleanToken)) return true;
      if (normSteps.some((s) => s.includes(token))) return true;
      if (normList && normList.includes(token)) return true;
      return false;
    });
    if (!matchesAll) continue;

    let score = 1;
    if (normTitle === normalizedQuery) {
      score = 100;
    } else if (normTitle.startsWith(normalizedQuery)) {
      score = 80;
    } else if (tokens.every((t) => normTitle.split(/\s+/).some((w) => w.startsWith(t)))) {
      score = 60;
    } else if (tokens.every((t) => normTitle.includes(t))) {
      score = 40;
    } else if (normSteps.some((s) => tokens.some((t) => s.includes(t)))) {
      score = 20;
    } else if (normAssignee || normList) {
      score = 10;
    }
    scored.push({ task, score, index: i });
  }

  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.index - b.index));
  return scored.map((entry) => entry.task);
}

/**
 * Returns a short step or note snippet explaining why a task matched when
 * at least one search token is outside the task title.
 */
export function findTaskSearchMatchContext(task: TaskItem, rawQuery: string): string | null {
  const normalizedQuery = normalizeSearchText(rawQuery);
  if (!normalizedQuery) return null;
  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;
  const normTitle = normalizeSearchText(task.title);
  if (tokens.every((token) => normTitle.includes(token))) {
    return null;
  }

  for (const step of task.steps) {
    const normStep = normalizeSearchText(step.title);
    if (tokens.some((token) => normStep.includes(token))) {
      return step.title.length > 64 ? `${step.title.slice(0, 61)}...` : step.title;
    }
  }

  if (task.note.trim()) {
    const normNote = normalizeSearchText(task.note);
    if (tokens.some((token) => normNote.includes(token))) {
      const compact = task.note.replace(/\s+/g, ' ').trim();
      return compact.length > 64 ? `${compact.slice(0, 61)}...` : compact;
    }
  }
  return null;
}

function compareNullableStringsAsc(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a.localeCompare(b);
}

function comparePositions(a: TaskItem, b: TaskItem): number {
  const hasA = typeof a.position === 'number';
  const hasB = typeof b.position === 'number';
  if (hasA && hasB) return a.position! - b.position!;
  if (hasA) return -1;
  if (hasB) return 1;
  return 0;
}

export function sortTasksForView(
  tasks: TaskItem[],
  moveStarredToTop: boolean,
  sortMode: TaskSortMode = 'default',
): TaskItem[] {
  if (sortMode === 'due-date') {
    return [...tasks].sort((a, b) => {
      const dateCmp = compareNullableStringsAsc(a.dueDate, b.dueDate);
      if (dateCmp !== 0) return dateCmp;
      if (a.starred !== b.starred) return a.starred ? -1 : 1;
      return comparePositions(a, b);
    });
  }
  if (sortMode === 'starred') {
    return [...tasks].sort((a, b) => {
      if (a.starred !== b.starred) return a.starred ? -1 : 1;
      const dateCmp = compareNullableStringsAsc(a.dueDate, b.dueDate);
      if (dateCmp !== 0) return dateCmp;
      return comparePositions(a, b);
    });
  }
  if (sortMode === 'title') {
    return [...tasks].sort((a, b) => a.title.localeCompare(b.title));
  }

  const ordered = [...tasks].sort(comparePositions);
  if (!moveStarredToTop) {
    return ordered;
  }
  const starred: TaskItem[] = [];
  const rest: TaskItem[] = [];
  for (const task of ordered) {
    if (task.starred && !task.completed) {
      starred.push(task);
    } else {
      rest.push(task);
    }
  }
  return [...starred, ...rest];
}

export const SHARED_RECENTLY_COMPLETED_WINDOW_MS = 15 * 60 * 1000;
export const PRIVATE_COMPLETION_HOLD_MS = 1500;

export function isRecentlyCompletedTask(
  task: TaskItem,
  nowMs: number,
  windowMs = SHARED_RECENTLY_COMPLETED_WINDOW_MS,
): boolean {
  if (!isActive(task) || !task.completed || !task.completedAt) return false;
  const completedMs = Date.parse(task.completedAt);
  if (!Number.isFinite(completedMs)) return false;
  const ageMs = nowMs - completedMs;
  return ageMs < windowMs;
}

function getCompletedSortEpoch(task: TaskItem): number {
  const ts = Date.parse(task.completedAt ?? task.updatedAt);
  return Number.isFinite(ts) ? ts : 0;
}

export function sortCompletedTasks(tasks: TaskItem[]): TaskItem[] {
  return [...tasks].sort((a, b) => {
    const diff = getCompletedSortEpoch(b) - getCompletedSortEpoch(a);
    if (diff !== 0) return diff;
    return comparePositions(a, b);
  });
}

export interface SplitVisibleTasksOptions {
  sharedListIds: ReadonlySet<string>;
  nowMs: number;
  moveStarredToTop: boolean;
  sortMode?: TaskSortMode;
  windowMs?: number;
  privateHoldMs?: number;
}

export interface SplitVisibleTasksResult {
  openTasks: TaskItem[];
  recentCompletedTasks: TaskItem[];
  archivedCompletedTasks: TaskItem[];
  nextExpiryDelayMs: number | null;
}

/**
 * Splits visible tasks into open tasks (including private tasks checked off within
 * privateHoldMs so they stay in-place briefly), recently completed tasks in shared lists
 * (kept visible for windowMs so collaborators see what was just checked off),
 * and archived completed tasks sorted newest-first.
 */
export function splitVisibleTasksForList(
  tasks: TaskItem[],
  options: SplitVisibleTasksOptions,
): SplitVisibleTasksResult {
  const windowMs = options.windowMs ?? SHARED_RECENTLY_COMPLETED_WINDOW_MS;
  const privateHoldMs = options.privateHoldMs ?? PRIVATE_COMPLETION_HOLD_MS;
  const openRaw: TaskItem[] = [];
  const recentRaw: TaskItem[] = [];
  const archivedRaw: TaskItem[] = [];
  let nextExpiryDelayMs: number | null = null;

  for (const task of tasks) {
    if (!task.completed) {
      openRaw.push(task);
      continue;
    }
    const isShared = options.sharedListIds.has(task.listId);
    const holdWindowMs = isShared ? windowMs : privateHoldMs;
    if (holdWindowMs > 0 && isRecentlyCompletedTask(task, options.nowMs, holdWindowMs)) {
      if (isShared) {
        recentRaw.push(task);
      } else {
        openRaw.push(task);
      }
      const completedMs = Date.parse(task.completedAt!);
      const remainingMs = Math.max(0, completedMs + holdWindowMs - options.nowMs);
      if (nextExpiryDelayMs === null || remainingMs < nextExpiryDelayMs) {
        nextExpiryDelayMs = remainingMs;
      }
    } else {
      archivedRaw.push(task);
    }
  }

  return {
    openTasks: sortTasksForView(openRaw, options.moveStarredToTop, options.sortMode ?? 'default'),
    recentCompletedTasks: sortCompletedTasks(recentRaw),
    archivedCompletedTasks: sortCompletedTasks(archivedRaw),
    nextExpiryDelayMs,
  };
}

const CORE_BCP47_BY_LOCALE: Record<string, string> = {
  en: 'en-US',
  de: 'de-DE',
  pt: 'pt-BR',
  es: 'es-419',
  fr: 'fr-FR',
  it: 'it-IT',
  nl: 'nl-NL',
  pl: 'pl-PL',
  sv: 'sv-SE',
  da: 'da-DK',
  no: 'nb-NO',
  tr: 'tr-TR',
  uk: 'uk-UA',
  ru: 'ru-RU',
  ja: 'ja-JP',
  ko: 'ko-KR',
  'zh-CN': 'zh-CN',
  id: 'id-ID',
  vi: 'vi-VN',
  hi: 'hi-IN',
  bn: 'bn-BD',
  mr: 'mr-IN',
};

export function formatCompletedRelativeLabel(
  completedAt: string | null,
  nowMs: number,
  locale: string = 'en',
): string | null {
  if (!completedAt) return null;
  const completedMs = Date.parse(completedAt);
  if (!Number.isFinite(completedMs)) return null;

  const diffMs = Math.max(0, nowMs - completedMs);
  const diffMin = Math.floor(diffMs / 60_000);
  const diffHours = Math.floor(diffMin / 60);

  if (locale === 'de') {
    if (diffMin < 1) return 'gerade erledigt';
    if (diffMin < 60) return `vor ${diffMin} Min. erledigt`;
    if (diffHours < 24) return `vor ${diffHours} Std. erledigt`;
    const dateLabel = new Intl.DateTimeFormat('de-DE', {
      day: 'numeric',
      month: 'short',
    }).format(new Date(completedMs));
    return `erledigt am ${dateLabel}`;
  }

  if (locale === 'en') {
    if (diffMin < 1) return 'done just now';
    if (diffMin < 60) return `done ${diffMin}m ago`;
    if (diffHours < 24) return `done ${diffHours}h ago`;
    const dateLabel = new Intl.DateTimeFormat('en-US', {
      day: 'numeric',
      month: 'short',
    }).format(new Date(completedMs));
    return `done ${dateLabel}`;
  }

  const bcp47 = CORE_BCP47_BY_LOCALE[locale] ?? locale;
  const rtf = new Intl.RelativeTimeFormat(bcp47, { numeric: 'auto', style: 'short' });
  if (diffMin < 1) {
    return `✓ ${rtf.format(0, 'second')}`;
  }
  if (diffMin < 60) {
    return `✓ ${rtf.format(-diffMin, 'minute')}`;
  }
  if (diffHours < 24) {
    return `✓ ${rtf.format(-diffHours, 'hour')}`;
  }
  const dateLabel = new Intl.DateTimeFormat(bcp47, {
    day: 'numeric',
    month: 'short',
  }).format(new Date(completedMs));
  return `✓ ${dateLabel}`;
}

export type ParsedFolderFocus =
  | { mode: 'all' }
  | { mode: 'only'; folder: string }
  | { mode: 'exclude'; folder: string };

export function parseFolderFocusFilter(
  rawFilter: string | null | undefined,
  availableFolders?: ReadonlyArray<string>,
): ParsedFolderFocus {
  const value = (rawFilter ?? '').trim();
  let parsed: ParsedFolderFocus = { mode: 'all' };
  if (value.startsWith('folder:')) {
    const folder = value.slice('folder:'.length).trim();
    if (folder) parsed = { mode: 'only', folder };
  } else if (value.startsWith('exclude:')) {
    const folder = value.slice('exclude:'.length).trim();
    if (folder) parsed = { mode: 'exclude', folder };
  }
  if (parsed.mode !== 'all' && availableFolders) {
    const targetLower = parsed.folder.toLowerCase();
    const matched = availableFolders.find((f) => f.trim().toLowerCase() === targetLower);
    if (!matched) {
      return { mode: 'all' };
    }
    return { mode: parsed.mode, folder: matched.trim() };
  }
  return parsed;
}

export function normalizeFolderFocusFilter(
  rawFilter: string | null | undefined,
  availableFolders: ReadonlyArray<string>,
): string {
  const parsed = parseFolderFocusFilter(rawFilter, availableFolders);
  if (parsed.mode === 'only') return `folder:${parsed.folder}`;
  if (parsed.mode === 'exclude') return `exclude:${parsed.folder}`;
  return '';
}

export function filterTasksByFolderFocus(
  tasks: TaskItem[],
  lists: ReadonlyArray<Pick<TaskList, 'id' | 'folder'>>,
  rawFilter: string | null | undefined,
): TaskItem[] {
  const parsed = parseFolderFocusFilter(rawFilter);
  if (parsed.mode === 'all') return tasks;
  const targetLower = parsed.folder.toLowerCase();
  const folderByListId = new Map<string, string | null>();
  for (const list of lists) {
    folderByListId.set(list.id, list.folder?.trim().toLowerCase() || null);
  }
  return tasks.filter((task) => {
    const listFolder = folderByListId.get(task.listId) ?? null;
    if (parsed.mode === 'only') {
      return listFolder === targetLower;
    }
    return listFolder !== targetLower;
  });
}

export function resolveQuickAddTargetListId(options: {
  activeView: SmartViewId;
  activeListId: string;
  defaultTasksListId: string;
  lists: ReadonlyArray<Pick<TaskList, 'id' | 'folder' | 'accessRole'>>;
  folderFocus?: string | null;
}): string {
  if (options.activeView === 'lists') {
    return options.activeListId;
  }
  const parsed = parseFolderFocusFilter(options.folderFocus);
  if (parsed.mode === 'only') {
    const targetLower = parsed.folder.toLowerCase();
    const matchingWritable = options.lists.find(
      (list) =>
        list.accessRole !== 'viewer' &&
        (list.folder?.trim().toLowerCase() ?? null) === targetLower,
    );
    if (matchingWritable) {
      return matchingWritable.id;
    }
  }
  return options.defaultTasksListId;
}

/**
 * Extracts a trailing or inline `/listName` token (e.g. `/Groceries` or `/work-projects`)
 * without matching URLs (`https://...`), returning the matching writable list ID and cleaned title.
 */
export function extractInlineListMatch(
  rawTitle: string,
  lists: ReadonlyArray<Pick<TaskList, 'id' | 'title' | 'deletedAt' | 'accessRole'>>,
): { title: string; listId: string | null } {
  const writableLists = lists.filter(
    (list) => list.deletedAt === null && list.accessRole !== 'viewer',
  );
  if (writableLists.length === 0) {
    return { title: rawTitle.trim(), listId: null };
  }

  const tokenRegex = /(?:^|\s)\/([^\s/]+)(?=\s|$)/g;
  let matchedToken: { raw: string; key: string } | null = null;
  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(rawTitle)) !== null) {
    matchedToken = { raw: m[0], key: m[1].toLowerCase() };
  }
  if (!matchedToken) {
    return { title: rawTitle.trim(), listId: null };
  }

  const normalizeKey = (title: string): string => title.trim().toLowerCase();
  const slugKey = (title: string): string => normalizeKey(title).replace(/\s+/g, '-');

  let match = writableLists.find(
    (list) => normalizeKey(list.title) === matchedToken!.key || slugKey(list.title) === matchedToken!.key,
  );
  if (!match && matchedToken.key.length >= 2) {
    const prefixMatches = writableLists.filter((list) =>
      normalizeKey(list.title).startsWith(matchedToken!.key),
    );
    if (prefixMatches.length === 1) {
      match = prefixMatches[0];
    }
  }
  if (!match) {
    return { title: rawTitle.trim(), listId: null };
  }

  const cleaned = rawTitle
    .replace(matchedToken.raw, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!cleaned) {
    return { title: rawTitle.trim(), listId: null };
  }
  return { title: cleaned, listId: match.id };
}

export function getListTasks(tasks: TaskItem[], listId: string): TaskItem[] {
  return tasks.filter((task) => isActive(task) && task.listId === listId);
}

/**
 * Returns active uncompleted tasks whose reminder timestamp has reached nowMs
 * and has not already been fired in the current session.
 */
export function getDueReminderTasks(
  tasks: TaskItem[],
  nowMs: number,
  firedKeys?: ReadonlySet<string>,
): TaskItem[] {
  return tasks.filter((task) => {
    if (!isActive(task) || task.completed || task.reminderAt === null) {
      return false;
    }
    const key = `${task.id}:${task.reminderAt}`;
    if (firedKeys?.has(key)) {
      return false;
    }
    const dueMs = Date.parse(task.reminderAt);
    return Number.isFinite(dueMs) && dueMs <= nowMs;
  });
}

/**
 * Extracts a standalone @name assignee token from quick-add input without
 * matching email addresses like user@example.com.
 */
export function extractInlineAssignee(rawTitle: string): {
  title: string;
  assignee: string | null;
} {
  const trimmed = rawTitle.trim();
  if (!trimmed) {
    return { title: '', assignee: null };
  }
  const match = trimmed.match(/(?:^|\s)@([\p{L}\p{N}_-]{1,32})(?=\s|$)/u);
  if (!match) {
    return { title: trimmed, assignee: null };
  }
  const assignee = match[1];
  const stripped = trimmed
    .replace(match[0], match[0].startsWith(' ') ? ' ' : '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return {
    title: stripped || trimmed,
    assignee,
  };
}

/**
 * Parses pasted multi-line checklists (bullets, numbered lists, Markdown [ ] / [x])
 * into individual task entries while ignoring blank lines.
 */
export function parseMultilineTaskLines(
  rawText: string,
): Array<{ title: string; completed: boolean }> {
  const results: Array<{ title: string; completed: boolean }> = [];
  for (const rawLine of rawText.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line) continue;

    let completed = false;
    // Strip optional list bullet or numbering first (e.g. "- ", "* ", "• ", "1. ", "1) ")
    line = line.replace(/^(?:[-*•]|\d+[.)])\s+/, '').trim();

    // Detect & strip Markdown / Unicode checkbox markers
    const checkedMatch = line.match(/^(?:\[[xX]\]|[✓✔☑])\s*(.*)$/);
    if (checkedMatch) {
      completed = true;
      line = checkedMatch[1].trim();
    } else {
      const uncheckedMatch = line.match(/^(?:\[\s?\]|[☐○])\s*(.*)$/);
      if (uncheckedMatch) {
        line = uncheckedMatch[1].trim();
      }
    }

    if (line) {
      results.push({ title: line, completed });
    }
  }
  return results;
}

/**
 * Formats a list view as a portable Markdown checklist for quick clipboard sharing.
 */
export function formatTasksAsMarkdownChecklist(
  title: string,
  openTasks: readonly TaskItem[],
  completedTasks: readonly TaskItem[] = [],
): string {
  const lines: string[] = [`# ${title.trim() || 'Plinglist'}`, ''];
  const appendTask = (task: TaskItem, checked: boolean): void => {
    const meta: string[] = [];
    if (task.assignee?.trim()) meta.push(`@${task.assignee.trim()}`);
    if (task.dueDate) meta.push(task.dueDate);
    const suffix = meta.length > 0 ? ` (${meta.join(', ')})` : '';
    lines.push(`- [${checked ? 'x' : ' '}] ${task.title}${suffix}`);
    for (const step of task.steps) {
      lines.push(`  - [${step.completed ? 'x' : ' '}] ${step.title}`);
    }
  };
  for (const task of openTasks) appendTask(task, false);
  for (const task of completedTasks) appendTask(task, true);
  return lines.join('\n');
}

/**
 * Computes a local YYYY-MM-DDTHH:mm reminder timestamp for snooze presets.
 */
export function computeSnoozedReminderIso(
  nowMs: number,
  mode: 'plus-1h' | 'tomorrow-9am',
): string {
  const pad2 = (n: number): string => String(n).padStart(2, '0');
  const target = new Date(nowMs);
  if (mode === 'plus-1h') {
    target.setTime(nowMs + 60 * 60 * 1000);
    return `${target.getFullYear()}-${pad2(target.getMonth() + 1)}-${pad2(target.getDate())}T${pad2(target.getHours())}:${pad2(target.getMinutes())}`;
  }
  target.setDate(target.getDate() + 1);
  return `${target.getFullYear()}-${pad2(target.getMonth() + 1)}-${pad2(target.getDate())}T09:00`;
}

export interface QuickActionDeepLink {
  action: 'new' | 'search';
  title: string | null;
  dueDate: string | null;
  starred: boolean;
}

function isValidIsoCalendarDate(isoDate: string): boolean {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

const EN_MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function resolveMonthDayWithRollover(
  month: number,
  day: number,
  baseIsoDate: string,
): string | null {
  if (!Number.isInteger(month) || !Number.isInteger(day) || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const baseYear = Number(baseIsoDate.slice(0, 4));
  const pad2 = (n: number): string => String(n).padStart(2, '0');
  for (let offset = 0; offset <= 4; offset += 1) {
    const candidate = `${baseYear + offset}-${pad2(month)}-${pad2(day)}`;
    if (isValidIsoCalendarDate(candidate) && candidate >= baseIsoDate) {
      return candidate;
    }
  }
  return null;
}

/**
 * Resolves a relative keyword (today/heute, tomorrow/morgen, overmorrow/übermorgen,
 * next week/nächste woche), short date (DD.MM., MMM D), or ISO calendar date
 * into a validated YYYY-MM-DD string.
 */
export function resolveRelativeDueDateToken(
  rawToken: string,
  baseIsoDate: string,
): string | null {
  const token = rawToken
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^(?:on|due|am)\s+/, '');
  if (!token || !isValidIsoCalendarDate(baseIsoDate)) return null;
  if (token === 'today' || token === 'heute') return baseIsoDate;
  if (token === 'tomorrow' || token === 'morgen') {
    return computeNextDueDate(baseIsoDate, 'daily');
  }
  if (token === 'übermorgen' || token === 'uebermorgen' || token === 'overmorrow') {
    return computeNextDueDate(computeNextDueDate(baseIsoDate, 'daily'), 'daily');
  }
  if (token === 'next week' || token === 'nächste woche' || token === 'naechste woche') {
    return computeNextDueDate(baseIsoDate, 'weekly');
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(token) && isValidIsoCalendarDate(token)) {
    return token;
  }
  const deFullMatch = token.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (deFullMatch) {
    const pad2 = (n: number): string => String(n).padStart(2, '0');
    const candidate = `${deFullMatch[3]}-${pad2(Number(deFullMatch[2]))}-${pad2(Number(deFullMatch[1]))}`;
    return isValidIsoCalendarDate(candidate) ? candidate : null;
  }
  const deShortMatch = token.match(/^(\d{1,2})\.(\d{1,2})\.$/);
  if (deShortMatch) {
    return resolveMonthDayWithRollover(Number(deShortMatch[2]), Number(deShortMatch[1]), baseIsoDate);
  }
  const enMonthMatch = token.match(
    /^(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)\s+(\d{1,2})$/,
  );
  if (enMonthMatch) {
    return resolveMonthDayWithRollover(
      EN_MONTHS[enMonthMatch[1]],
      Number(enMonthMatch[2]),
      baseIsoDate,
    );
  }
  return null;
}

/**
 * Extracts a trailing due-date token (e.g. "tomorrow", "morgen", "15.01.", "jan 15", "2026-12-20")
 * from quick-add input while preserving solo-keyword task titles.
 */
export function extractInlineDueDate(
  rawTitle: string,
  baseIsoDate: string,
): { title: string; dueDate: string | null } {
  const trimmed = rawTitle.trim();
  if (!trimmed) return { title: '', dueDate: null };
  const match = trimmed.match(
    /(?:^|\s)((?:(?:on|due|am)\s+)?(?:today|heute|tomorrow|morgen|übermorgen|uebermorgen|overmorrow|next\s+week|nächste\s+woche|naechste\s+woche|\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}\.(?:\d{4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)\s+\d{1,2}))$/i,
  );
  if (!match) return { title: trimmed, dueDate: null };
  const dueDate = resolveRelativeDueDateToken(match[1], baseIsoDate);
  if (!dueDate) return { title: trimmed, dueDate: null };
  const stripped = trimmed.slice(0, match.index).trim();
  return {
    title: stripped || trimmed,
    dueDate,
  };
}

function extractTrailingTime(text: string): { rest: string; time: string | null } {
  const pad2 = (n: number): string => String(n).padStart(2, '0');
  const amPmMatch = text.match(/(?:^|\s)(?:at\s+)?(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)$/i);
  if (amPmMatch && amPmMatch.index !== undefined) {
    let hour = Number(amPmMatch[1]);
    const minute = Number(amPmMatch[2] ?? '0');
    const meridiem = amPmMatch[3].toLowerCase();
    if (meridiem === 'am') {
      if (hour === 12) hour = 0;
    } else if (hour < 12) {
      hour += 12;
    }
    return {
      rest: text.slice(0, amPmMatch.index).trim(),
      time: `${pad2(hour)}:${pad2(minute)}`,
    };
  }
  const time24Match = text.match(/(?:^|\s)(?:(?:um|at)\s+)?([01]?\d|2[0-3]):([0-5]\d)(?:\s*uhr)?$/i);
  if (time24Match && time24Match.index !== undefined) {
    return {
      rest: text.slice(0, time24Match.index).trim(),
      time: `${pad2(Number(time24Match[1]))}:${pad2(Number(time24Match[2]))}`,
    };
  }
  const deHourMatch = text.match(/(?:^|\s)um\s+([01]?\d|2[0-3])\s*uhr$/i);
  if (deHourMatch && deHourMatch.index !== undefined) {
    return {
      rest: text.slice(0, deHourMatch.index).trim(),
      time: `${pad2(Number(deHourMatch[1]))}:00`,
    };
  }
  return { rest: text, time: null };
}

/**
 * Extracts a trailing reminder time (e.g. "09:00", "at 9am", "um 9 Uhr") and/or
 * due-date token from quick-add input while preserving solo-keyword titles.
 */
export function extractInlineSchedule(
  rawTitle: string,
  baseIsoDate: string,
): { title: string; dueDate: string | null; reminderTime: string | null; reminderAt: string | null } {
  const trimmed = rawTitle.trim();
  if (!trimmed) {
    return { title: '', dueDate: null, reminderTime: null, reminderAt: null };
  }
  const { rest, time } = extractTrailingTime(trimmed);
  const dueParsed = extractInlineDueDate(time ? rest : trimmed, baseIsoDate);
  const finalTitle = time ? (dueParsed.dueDate ? (rest ? dueParsed.title : '') : rest) || trimmed : dueParsed.title;
  const effectiveRemDate = dueParsed.dueDate ?? baseIsoDate;
  const reminderAt = time && isValidIsoCalendarDate(effectiveRemDate) ? `${effectiveRemDate}T${time}` : null;
  return {
    title: finalTitle,
    dueDate: dueParsed.dueDate,
    reminderTime: time,
    reminderAt,
  };
}

/**
 * Parses web (?action=new&title=...&due=...&starred=1) and native
 * (plinglist://new?title=...) quick-action deep links into prefill data.
 */
export function parseQuickActionDeepLink(
  rawUrl: string,
  baseIsoDate: string,
): QuickActionDeepLink | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const rawTitle = parsed.searchParams.get('title')?.trim() ?? '';
  const rawText = parsed.searchParams.get('text')?.trim() ?? '';
  const rawShareUrl = parsed.searchParams.get('url')?.trim() ?? '';
  const hasSharePayload = Boolean(rawTitle || rawText || rawShareUrl);

  let action = parsed.searchParams.get('action')?.trim().toLowerCase() ?? null;
  if (!action && parsed.protocol === 'plinglist:') {
    const target = (parsed.hostname || parsed.pathname.replace(/^\/+/, '')).toLowerCase();
    if (target === 'new' || target === 'search') {
      action = target;
    }
  }
  if (!action && hasSharePayload) {
    action = 'new';
  }
  if (action !== 'new' && action !== 'search') {
    return null;
  }
  if (action === 'search') {
    return { action: 'search', title: null, dueDate: null, starred: false };
  }

  let titleParts: string[] = [];
  if (rawTitle) titleParts.push(rawTitle);
  if (rawText && rawText !== rawTitle && rawText !== rawShareUrl) {
    titleParts.push(rawText);
  }
  let combined = titleParts.join(' · ');
  if (rawShareUrl && !combined.includes(rawShareUrl)) {
    combined = combined ? `${combined} ${rawShareUrl}` : rawShareUrl;
  }
  const title = combined || null;
  const rawDue = parsed.searchParams.get('due')?.trim();
  const dueDate = rawDue ? resolveRelativeDueDateToken(rawDue, baseIsoDate) : null;
  const starredRaw = parsed.searchParams.get('starred')?.trim().toLowerCase();
  const starred = starredRaw === '1' || starredRaw === 'true';

  return { action: 'new', title, dueDate, starred };
}

export interface QuickAddSuggestion {
  kind: 'already-open' | 'reactivate';
  taskId: string;
  title: string;
  completedCount: number;
  cadenceDays: number | null;
  isDueByCadence: boolean;
  lastCompletedMs: number;
}

/**
 * Computes list-local quick-add suggestions from existing open items (duplicate guard)
 * and completed history (1-tap reactivation + deterministic cadence hints).
 */
export function getQuickAddSuggestions(
  tasks: readonly TaskItem[],
  options: {
    listId: string;
    query: string;
    nowMs: number;
    limit?: number;
    dismissedTitles?: ReadonlySet<string>;
  },
): QuickAddSuggestion[] {
  const limit = options.limit ?? 5;
  const listTasks = tasks.filter(
    (t) => t.deletedAt === null && t.listId === options.listId && t.title.trim().length > 0,
  );
  if (listTasks.length === 0) return [];

  interface GroupBucket {
    normTitle: string;
    displayTitle: string;
    openTask: TaskItem | null;
    completedTasks: TaskItem[];
    completionDays: Set<string>;
    lastCompletedMs: number;
  }

  const groups = new Map<string, GroupBucket>();
  for (const task of listTasks) {
    const normTitle = normalizeSearchText(task.title);
    if (!normTitle) continue;
    let bucket = groups.get(normTitle);
    if (!bucket) {
      bucket = {
        normTitle,
        displayTitle: task.title.trim(),
        openTask: null,
        completedTasks: [],
        completionDays: new Set<string>(),
        lastCompletedMs: 0,
      };
      groups.set(normTitle, bucket);
    }
    if (!task.completed) {
      if (!bucket.openTask) bucket.openTask = task;
    } else {
      bucket.completedTasks.push(task);
      const completedMs = Date.parse(task.completedAt ?? task.updatedAt);
      if (Number.isFinite(completedMs) && completedMs > bucket.lastCompletedMs) {
        bucket.lastCompletedMs = completedMs;
        bucket.displayTitle = task.title.trim();
      }
      if (task.completedAt && /^\d{4}-\d{2}-\d{2}/.test(task.completedAt)) {
        bucket.completionDays.add(task.completedAt.slice(0, 10));
      }
    }
    for (const day of task.completionHistory ?? []) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
        bucket.completionDays.add(day);
        const dayMs = Date.parse(`${day}T12:00:00Z`);
        if (Number.isFinite(dayMs) && dayMs > bucket.lastCompletedMs && !task.completedAt) {
          bucket.lastCompletedMs = dayMs;
        }
      }
    }
  }

  const buildSuggestion = (bucket: GroupBucket): QuickAddSuggestion | null => {
    const sortedDays = Array.from(bucket.completionDays).sort();
    const completedCount = Math.max(bucket.completedTasks.length, sortedDays.length);
    let cadenceDays: number | null = null;
    let isDueByCadence = false;
    if (sortedDays.length >= 3) {
      const diffs: number[] = [];
      for (let i = 1; i < sortedDays.length; i += 1) {
        const prevMs = Date.parse(`${sortedDays[i - 1]}T00:00:00Z`);
        const curMs = Date.parse(`${sortedDays[i]}T00:00:00Z`);
        const diffDays = Math.round((curMs - prevMs) / 86_400_000);
        if (diffDays >= 1) diffs.push(diffDays);
      }
      if (diffs.length >= 2) {
        diffs.sort((a, b) => a - b);
        const median = diffs[Math.floor(diffs.length / 2)];
        if (median >= 1 && median <= 60) {
          cadenceDays = median;
          if (bucket.lastCompletedMs > 0) {
            isDueByCadence = options.nowMs - bucket.lastCompletedMs >= cadenceDays * 0.85 * 86_400_000;
          }
        }
      }
    }

    if (bucket.openTask) {
      return {
        kind: 'already-open',
        taskId: bucket.openTask.id,
        title: bucket.openTask.title,
        completedCount,
        cadenceDays,
        isDueByCadence: false,
        lastCompletedMs: bucket.lastCompletedMs,
      };
    }

    if (bucket.completedTasks.length === 0) return null;
    if (options.dismissedTitles?.has(bucket.normTitle)) return null;
    const newestCompleted = [...bucket.completedTasks].sort(
      (a, b) => Date.parse(b.completedAt ?? b.updatedAt) - Date.parse(a.completedAt ?? a.updatedAt),
    )[0];

    return {
      kind: 'reactivate',
      taskId: newestCompleted.id,
      title: newestCompleted.title,
      completedCount,
      cadenceDays,
      isDueByCadence,
      lastCompletedMs: bucket.lastCompletedMs,
    };
  };

  let cleanQuery = options.query.trim();
  if (cleanQuery) {
    const stripped = cleanQuery
      .replace(/(?:^|\s)\/[^\s/]+(?=\s|$)/g, ' ')
      .replace(/(?:^|\s)@[\p{L}\p{N}_-]{1,32}(?=\s|$)/gu, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (stripped) cleanQuery = stripped;
  }
  const normalizedQuery = normalizeSearchText(cleanQuery);

  if (!normalizedQuery) {
    const frequent: QuickAddSuggestion[] = [];
    for (const bucket of groups.values()) {
      const suggestion = buildSuggestion(bucket);
      if (suggestion && suggestion.kind === 'reactivate' && suggestion.completedCount >= 2) {
        frequent.push(suggestion);
      }
    }
    frequent.sort((a, b) => {
      if (a.isDueByCadence !== b.isDueByCadence) return a.isDueByCadence ? -1 : 1;
      if (b.completedCount !== a.completedCount) return b.completedCount - a.completedCount;
      return b.lastCompletedMs - a.lastCompletedMs;
    });
    return frequent.slice(0, limit);
  }

  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
  const ranked: Array<{ suggestion: QuickAddSuggestion; score: number }> = [];
  for (const bucket of groups.values()) {
    if (!tokens.every((token) => bucket.normTitle.includes(token))) {
      continue;
    }
    const suggestion = buildSuggestion(bucket);
    if (!suggestion) continue;
    let score = 10;
    if (bucket.normTitle === normalizedQuery) {
      score = 100;
    } else if (bucket.normTitle.startsWith(normalizedQuery)) {
      score = 80;
    } else if (tokens.every((t) => bucket.normTitle.split(/\s+/).some((w) => w.startsWith(t)))) {
      score = 60;
    }
    if (suggestion.kind === 'already-open') score += 5;
    if (suggestion.isDueByCadence) score += 3;
    ranked.push({ suggestion, score });
  }

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.suggestion.completedCount !== a.suggestion.completedCount) {
      return b.suggestion.completedCount - a.suggestion.completedCount;
    }
    return b.suggestion.lastCompletedMs - a.suggestion.lastCompletedMs;
  });

  return ranked.slice(0, limit).map((entry) => entry.suggestion);
}
