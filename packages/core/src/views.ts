import type {
  PlannedFilterId,
  RecurrencePattern,
  SmartViewId,
  TaskItem,
  TaskList,
  TaskSortMode,
} from './types.ts';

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
  const match = currentDueDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    throw new Error(`Invalid ISO calendar date: ${currentDueDate}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month, day));

  switch (recurrence) {
    case 'daily':
      date.setUTCDate(date.getUTCDate() + 1);
      break;
    case 'weekly':
      date.setUTCDate(date.getUTCDate() + 7);
      break;
    case 'weekdays': {
      do {
        date.setUTCDate(date.getUTCDate() + 1);
      } while (date.getUTCDay() === 0 || date.getUTCDay() === 6);
      break;
    }
    case 'monthly': {
      const totalMonths = year * 12 + month + 1;
      const targetYear = Math.floor(totalMonths / 12);
      const targetMonth = totalMonths % 12;
      const maxDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
      date.setUTCFullYear(targetYear, targetMonth, Math.min(day, maxDay));
      break;
    }
    case 'yearly': {
      const targetYear = year + 1;
      const maxDay = new Date(Date.UTC(targetYear, month + 1, 0)).getUTCDate();
      date.setUTCFullYear(targetYear, month, Math.min(day, maxDay));
      break;
    }
  }

  return date.toISOString().slice(0, 10);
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
  const regex = /(?:^|\s)(#[a-zA-Z0-9_\u00C0-\u017F-]+)/g;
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

export function filterTasksByQuery(tasks: TaskItem[], rawQuery: string): TaskItem[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return tasks;
  return tasks.filter((task) => {
    if (task.title.toLowerCase().includes(q)) return true;
    if (task.note.toLowerCase().includes(q)) return true;
    if (task.assignee && task.assignee.toLowerCase().includes(q.replace(/^@+/, ''))) return true;
    return task.steps.some((step) => step.title.toLowerCase().includes(q));
  });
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

/**
 * Resolves a relative keyword (today/heute, tomorrow/morgen, overmorrow/übermorgen,
 * next week/nächste woche) or an ISO calendar date into a validated YYYY-MM-DD string.
 */
export function resolveRelativeDueDateToken(
  rawToken: string,
  baseIsoDate: string,
): string | null {
  const token = rawToken.trim().toLowerCase().replace(/\s+/g, ' ');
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
  return null;
}

/**
 * Extracts a trailing due-date token (e.g. "tomorrow", "morgen", "2026-12-20")
 * from quick-add input while preserving solo-keyword task titles.
 */
export function extractInlineDueDate(
  rawTitle: string,
  baseIsoDate: string,
): { title: string; dueDate: string | null } {
  const trimmed = rawTitle.trim();
  if (!trimmed) return { title: '', dueDate: null };
  const match = trimmed.match(
    /(?:^|\s)(today|heute|tomorrow|morgen|übermorgen|uebermorgen|overmorrow|next\s+week|nächste\s+woche|naechste\s+woche|\d{4}-\d{2}-\d{2})$/i,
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
