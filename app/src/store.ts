import {
  FREE_MAX_OWNED_SHARED_LISTS,
  FREE_TRASH_RETENTION_DAYS,
  HlcClock,
  SCRUBBED_TOMBSTONE_MAX_AGE_DAYS,
  compareHlc,
  computeNextDueDate,
  computeNextReminderAt,
  deriveSyncTopic,
  exportPlinglistBackupJson,
  exportPlinglistCsv,
  importMicrosoftToDoCsv,
  importMicrosoftToDoJson,
  importPlinglistBackupJson,
  importWunderlistJson,
  mergeListLww,
  mergeTaskLww,
  normalizeSearchText,
  sha256Hex,
  type HlcTimestamp,
  type ListAccessRole,
  type RecurrencePattern,
  type TaskItem,
  type TaskList,
} from '../../packages/core/src/index.ts';
import {
  DEFAULT_SERVER_URL,
  OFFICIAL_APP_ORIGIN,
  extractInviteTokenFromInput,
  extractSyncKeyFromInput,
  getDefaultServerUrl,
  isNativeShellOrigin,
  isOfficialCloudOrigin,
  normalizeServerUrl,
} from './config.ts';
import { LOCALE_META, normalizeSupportedLocale, type SupportedLocale } from './i18n.ts';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type PlinglistTheme = 'system' | 'light' | 'dark' | 'oled';

export function normalizeThemePreference(value: unknown): PlinglistTheme {
  return value === 'light' || value === 'dark' || value === 'oled' ? value : 'system';
}

export interface PlinglistPreferences {
  addNewTasksOnTop: boolean;
  moveStarredToTop: boolean;
  confirmBeforeDelete: boolean;
  autoAddDueTodayToMyDay: boolean;
  autoHideEmptySmartLists: boolean;
  showAllSmartList: boolean;
  telemetryEnabled: boolean;
  telemetryOptedOut?: boolean;
  syncEnabled: boolean;
  displayName: string;
  folderFocus: string;
  collapsedFolders: string[];
  localListFolders: Record<string, string>;
  dismissedSuggestions: string[];
  theme: PlinglistTheme;
}

export const DEFAULT_PREFERENCES: PlinglistPreferences = {
  addNewTasksOnTop: true,
  moveStarredToTop: true,
  confirmBeforeDelete: true,
  autoAddDueTodayToMyDay: true,
  autoHideEmptySmartLists: false,
  showAllSmartList: false,
  telemetryEnabled: true,
  telemetryOptedOut: false,
  syncEnabled: true,
  displayName: '',
  folderFocus: '',
  collapsedFolders: [],
  localListFolders: {},
  dismissedSuggestions: [],
  theme: 'system',
};

export type StoreEntitlementPlan = 'free' | 'pro_yearly' | 'pro_lifetime';

export class SharedListLimitError extends Error {
  readonly code = 'SHARED_LIST_LIMIT_REACHED';

  constructor() {
    super(
      `Free plan allows up to ${FREE_MAX_OWNED_SHARED_LISTS} active own shared list`,
    );
    this.name = 'SharedListLimitError';
  }
}

export class ProEntitlementRequiredError extends Error {
  readonly code = 'PRO_ENTITLEMENT_REQUIRED';

  constructor(feature = 'this feature') {
    super(`Plinglist Pro entitlement required for ${feature}`);
    this.name = 'ProEntitlementRequiredError';
  }
}

interface PersistedState {
  version: 1;
  userId?: string;
  syncKey?: string;
  cursorHlc?: HlcTimestamp | null;
  entitlementPlan?: StoreEntitlementPlan;
  leftListIds?: string[];
  locale: SupportedLocale;
  serverUrl: string;
  soundEnabled: boolean;
  preferences?: Partial<PlinglistPreferences>;
  lists: TaskList[];
  tasks: TaskItem[];
}

export interface AddTaskInput {
  id?: string;
  title: string;
  listId: string;
  starred?: boolean;
  myDayDate?: string | null;
  dueDate?: string | null;
  reminderAt?: string | null;
  recurrence?: RecurrencePattern | null;
  note?: string;
  assignee?: string | null;
  steps?: Array<{ title: string; completed?: boolean }>;
}

const STORAGE_KEY = 'plinglist.local.v1';
const CORRUPT_BACKUP_KEY = 'plinglist.local.corrupt_backup';

const DEFAULT_TASKS_TITLES = new Set(Object.values(LOCALE_META).map((m) => m.defaultTasksTitle));
const DEFAULT_GROCERIES_TITLES = new Set(
  Object.values(LOCALE_META).map((m) => m.defaultGroceriesTitle),
);
const STARTER_PLING_TITLES = new Set(Object.values(LOCALE_META).map((m) => m.starterPlingTitle));
const STARTER_INFO_TITLES = new Set(Object.values(LOCALE_META).map((m) => m.starterInfoTitle));
const STARTER_INFO_NOTES = new Set(Object.values(LOCALE_META).map((m) => m.websiteOriginUrl));

function createId(prefix: string): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function random96BitHex(): string {
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    const bytes = new Uint8Array(12);
    globalThis.crypto.getRandomValues(bytes);
    let hex = '';
    for (let i = 0; i < bytes.length; i += 1) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    return hex;
  }
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 24);
  }
  return `${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`
    .padEnd(24, '0')
    .slice(0, 24);
}

function createInviteToken(prefix: 'inv' | 'inv-ro' = 'inv'): string {
  return `${prefix}-${random96BitHex()}`;
}

const MS_PER_DAY = 86_400_000;

function isTaskScrubbed(task: TaskItem): boolean {
  return task.deletedAt !== null && task.title === '' && task.note === '' && task.steps.length === 0;
}

function isListScrubbed(list: TaskList): boolean {
  return list.deletedAt !== null && list.title === '';
}

function isWithinRetentionWindow(deletedAt: string | null, nowMs: number, retentionDays: number): boolean {
  if (!deletedAt) return false;
  const deletedMs = Date.parse(deletedAt);
  if (!Number.isFinite(deletedMs)) return false;
  return nowMs - deletedMs <= retentionDays * MS_PER_DAY;
}

export function generateSyncKey(): string {
  const raw = random96BitHex();
  return `pling-${raw.slice(0, 6)}-${raw.slice(6, 12)}-${raw.slice(12, 18)}-${raw.slice(18, 24)}`;
}

export function deriveWorkspaceSuffix(syncKey: string): string {
  let hash = 2166136261;
  for (let i = 0; i < syncKey.length; i += 1) {
    hash ^= syncKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36).padStart(7, '0');
}

export function getLocalIsoDate(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Local-First synchronous store: all reads & mutations hit memory + local storage
 * immediately (< 16 ms) while tagging every change with monotonic HLC timestamps.
 */
export class PlinglistStore {
  private readonly storage: StorageLike | null;
  private readonly onLocalMutation?: () => void;
  private readonly clock: HlcClock;
  lists: TaskList[] = [];
  tasks: TaskItem[] = [];
  userId: string = createId('usr');
  readonly clientId: string = createId('cli');
  syncKey: string = generateSyncKey();
  cursorHlc: HlcTimestamp | null = null;
  private lastPushedHlc: HlcTimestamp | null = null;
  entitlementPlan: StoreEntitlementPlan = 'free';
  leftListIds: string[] = [];
  lastSyncErrorCode: string | null = null;
  locale: SupportedLocale = 'de';
  serverUrl: string = getDefaultServerUrl();
  soundEnabled = true;
  preferences: PlinglistPreferences = { ...DEFAULT_PREFERENCES };
  lastStorageError: string | null = null;

  constructor(options?: {
    storage?: StorageLike | null;
    locale?: SupportedLocale;
    nodeId?: string;
    serverUrl?: string;
    syncKey?: string;
    onLocalMutation?: () => void;
  }) {
    this.storage = options?.storage ?? null;
    this.onLocalMutation = options?.onLocalMutation;
    let persistedUserId: string | undefined;
    if (!options?.nodeId && this.storage) {
      try {
        const raw = this.storage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as { userId?: unknown };
          if (typeof parsed?.userId === 'string' && parsed.userId.trim()) {
            persistedUserId = parsed.userId.trim();
            this.userId = persistedUserId;
          }
        }
      } catch {
        // load() below will back up and recover corrupt storage
      }
    }
    this.clock = new HlcClock(options?.nodeId ?? persistedUserId ?? this.userId);
    if (options?.locale) {
      this.locale = options.locale;
    }
    if (options?.serverUrl) {
      this.serverUrl = normalizeServerUrl(options.serverUrl);
    }
    if (options?.syncKey?.trim()) {
      this.syncKey = options.syncKey.trim();
    }

    const loaded = this.load();
    if (!loaded) {
      this.seedDefaults();
      this.persist();
    }
    if (!this.isTelemetrySupported()) {
      this.preferences.telemetryEnabled = false;
    }
  }

  private seedDefaults(hlcOverride?: HlcTimestamp): void {
    const timestampIso =
      hlcOverride === '000000000000000:00000:init'
        ? '1970-01-01T00:00:00.000Z'
        : new Date().toISOString();
    const hlc = hlcOverride ?? this.clock.now();
    const suffix = deriveWorkspaceSuffix(this.syncKey);
    const localeMeta = LOCALE_META[this.locale] ?? LOCALE_META.en;
    this.lists = [
      {
        id: `list-tasks-${suffix}`,
        title: localeMeta.defaultTasksTitle,
        shared: false,
        inviteToken: null,
        createdAt: timestampIso,
        updatedAt: timestampIso,
        deletedAt: null,
        hlc,
      },
      {
        id: `list-groceries-${suffix}`,
        title: localeMeta.defaultGroceriesTitle,
        shared: false,
        inviteToken: null,
        createdAt: timestampIso,
        updatedAt: timestampIso,
        deletedAt: null,
        hlc,
      },
    ];
  }

  getDefaultTasksListId(): string {
    const active = this.getActiveLists();
    const systemList = active.find(
      (list) =>
        !this.isForeignJoinedList(list) &&
        (list.id === 'list-tasks' || list.id.startsWith('list-tasks-')),
    );
    const ownFallback = active.find((list) => !this.isForeignJoinedList(list));
    return (
      systemList?.id ??
      ownFallback?.id ??
      active[0]?.id ??
      `list-tasks-${deriveWorkspaceSuffix(this.syncKey)}`
    );
  }

  isSystemTasksList(listId: string): boolean {
    const existing = this.lists.find((item) => item.id === listId);
    if (existing && this.isForeignJoinedList(existing)) {
      return false;
    }
    return (
      listId === 'list-tasks' ||
      listId.startsWith('list-tasks-') ||
      listId === this.getDefaultTasksListId()
    );
  }

  private consolidateWorkspaceLists(): boolean {
    const suffix = deriveWorkspaceSuffix(this.syncKey);
    const nowIso = new Date().toISOString();
    let changed = false;
    const foreignListIds = new Set(
      this.lists.filter((l) => this.isForeignJoinedList(l)).map((l) => l.id),
    );

    const remapTasksToList = (
      matchesListId: (id: string) => boolean,
      canonicalId: string,
    ): void => {
      for (const task of this.tasks) {
        if (
          !foreignListIds.has(task.listId) &&
          matchesListId(task.listId) &&
          task.listId !== canonicalId
        ) {
          const hlc = this.clock.now();
          task.listId = canonicalId;
          task.hlc = hlc;
          task.updatedAt = nowIso;
          task.fieldHlcs = { ...task.fieldHlcs, listId: hlc };
          changed = true;
        }
      }
    };

    const isTasksId = (id: string): boolean => id === 'list-tasks' || id.startsWith('list-tasks-');
    const canonicalTasksId = `list-tasks-${suffix}`;
    const taskLists = this.lists.filter((l) => !this.isForeignJoinedList(l) && isTasksId(l.id));
    if (taskLists.length > 0) {
      const keeper = taskLists.find((l) => l.id === canonicalTasksId) ?? taskLists[0];
      const needsUpdate =
        keeper.id !== canonicalTasksId ||
        taskLists.length > 1 ||
        keeper.shared ||
        keeper.inviteToken !== null ||
        keeper.deletedAt !== null;
      if (needsUpdate) {
        keeper.id = canonicalTasksId;
        keeper.shared = false;
        keeper.inviteToken = null;
        keeper.deletedAt = null;
        keeper.updatedAt = nowIso;
        keeper.hlc = this.clock.now();
        this.lists = this.lists.filter(
          (l) => this.isForeignJoinedList(l) || !isTasksId(l.id) || l === keeper,
        );
        changed = true;
      }
      remapTasksToList(isTasksId, canonicalTasksId);
    }

    const isGroceriesId = (id: string): boolean =>
      id === 'list-groceries' || id.startsWith('list-groceries-');
    const canonicalGroceriesId = `list-groceries-${suffix}`;
    const groceryLists = this.lists.filter(
      (l) => !this.isForeignJoinedList(l) && isGroceriesId(l.id),
    );
    if (groceryLists.length > 0) {
      const activeGroceries = groceryLists.filter((l) => l.deletedAt === null);
      const keeper =
        activeGroceries.find((l) => l.id === canonicalGroceriesId) ??
        activeGroceries[0] ??
        groceryLists.find((l) => l.id === canonicalGroceriesId) ??
        groceryLists[0];
      if (keeper.id !== canonicalGroceriesId || groceryLists.length > 1) {
        keeper.id = canonicalGroceriesId;
        keeper.updatedAt = nowIso;
        keeper.hlc = this.clock.now();
        this.lists = this.lists.filter(
          (l) => this.isForeignJoinedList(l) || !isGroceriesId(l.id) || l === keeper,
        );
        changed = true;
      }
      remapTasksToList(isGroceriesId, canonicalGroceriesId);
    }

    return changed;
  }

  /**
   * Translates untouched default lists and starter tasks when the app locale changes
   * (or heals stale persisted defaults on load), while preserving user-customized titles.
   */
  private localizeDefaultWorkspaceContent(): boolean {
    const targetMeta = LOCALE_META[this.locale] ?? LOCALE_META.en;
    const nowIso = new Date().toISOString();
    let changed = false;
    const foreignListIds = new Set(
      this.lists.filter((l) => this.isForeignJoinedList(l)).map((l) => l.id),
    );

    for (const list of this.lists) {
      if (list.deletedAt !== null || this.isForeignJoinedList(list)) continue;
      if (list.id === 'list-tasks' || list.id.startsWith('list-tasks-')) {
        if (DEFAULT_TASKS_TITLES.has(list.title) && list.title !== targetMeta.defaultTasksTitle) {
          list.title = targetMeta.defaultTasksTitle;
          list.updatedAt = nowIso;
          list.hlc = this.clock.now();
          changed = true;
        }
      } else if (
        !list.shared &&
        (list.id === 'list-groceries' || list.id.startsWith('list-groceries-')) &&
        DEFAULT_GROCERIES_TITLES.has(list.title) &&
        list.title !== targetMeta.defaultGroceriesTitle
      ) {
        list.title = targetMeta.defaultGroceriesTitle;
        list.updatedAt = nowIso;
        list.hlc = this.clock.now();
        changed = true;
      }
    }

    for (const task of this.tasks) {
      if (task.deletedAt !== null || foreignListIds.has(task.listId)) continue;
      if (STARTER_PLING_TITLES.has(task.title) && task.title !== targetMeta.starterPlingTitle) {
        const hlc = this.clock.now();
        task.title = targetMeta.starterPlingTitle;
        task.updatedAt = nowIso;
        task.hlc = hlc;
        task.fieldHlcs = { ...task.fieldHlcs, title: hlc };
        changed = true;
      } else if (STARTER_INFO_TITLES.has(task.title)) {
        const titleNeedsUpdate = task.title !== targetMeta.starterInfoTitle;
        const noteNeedsUpdate =
          (task.note === '' || STARTER_INFO_NOTES.has(task.note)) &&
          task.note !== targetMeta.websiteOriginUrl;
        if (titleNeedsUpdate || noteNeedsUpdate) {
          const nextFieldHlcs = { ...task.fieldHlcs };
          if (titleNeedsUpdate) {
            const titleHlc = this.clock.now();
            task.title = targetMeta.starterInfoTitle;
            task.hlc = titleHlc;
            nextFieldHlcs.title = titleHlc;
          }
          if (noteNeedsUpdate) {
            const noteHlc = this.clock.now();
            task.note = targetMeta.websiteOriginUrl;
            task.hlc = noteHlc;
            nextFieldHlcs.note = noteHlc;
          }
          task.updatedAt = nowIso;
          task.fieldHlcs = nextFieldHlcs;
          changed = true;
        }
      }
    }

    return changed;
  }

  private load(): boolean {
    if (!this.storage) return false;
    let raw: string | null = null;
    try {
      raw = this.storage.getItem(STORAGE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw) as PersistedState;
      if (parsed.version !== 1 || !Array.isArray(parsed.lists) || !Array.isArray(parsed.tasks)) {
        try {
          this.storage.setItem(CORRUPT_BACKUP_KEY, raw);
        } catch {
          // Ignore storage quota errors
        }
        return false;
      }
      this.userId = parsed.userId || this.userId;
      const rawSyncKey = parsed.syncKey?.trim() || this.syncKey;
      const cleanedSyncKey = extractSyncKeyFromInput(rawSyncKey) || this.syncKey;
      const migratedLegacySyncKeyUrl = cleanedSyncKey !== rawSyncKey;
      this.syncKey = cleanedSyncKey;
      this.cursorHlc = migratedLegacySyncKeyUrl ? null : (parsed.cursorHlc ?? null);
      this.entitlementPlan =
        parsed.entitlementPlan === 'pro_yearly' || parsed.entitlementPlan === 'pro_lifetime'
          ? parsed.entitlementPlan
          : 'free';
      this.leftListIds = Array.isArray(parsed.leftListIds)
        ? parsed.leftListIds.filter((id): id is string => typeof id === 'string')
        : [];
      this.locale = normalizeSupportedLocale(parsed.locale, 'de');
      const loadedServerUrl = parsed.serverUrl
        ? normalizeServerUrl(parsed.serverUrl)
        : getDefaultServerUrl();
      const webOrigin =
        typeof globalThis.window !== 'undefined' ? globalThis.window.location?.origin : undefined;
      const migratedLegacyApiUrl =
        loadedServerUrl === DEFAULT_SERVER_URL &&
        !isNativeShellOrigin(webOrigin) &&
        Boolean(webOrigin && (webOrigin.startsWith('http://') || webOrigin.startsWith('https://')));
      this.serverUrl = migratedLegacyApiUrl ? getDefaultServerUrl() : loadedServerUrl;
      this.soundEnabled = parsed.soundEnabled !== false;
      this.preferences = {
        ...DEFAULT_PREFERENCES,
        ...(parsed.preferences ?? {}),
        collapsedFolders: Array.isArray(parsed.preferences?.collapsedFolders)
          ? parsed.preferences.collapsedFolders.filter((f): f is string => typeof f === 'string')
          : [],
        dismissedSuggestions: Array.isArray(parsed.preferences?.dismissedSuggestions)
          ? parsed.preferences.dismissedSuggestions.filter((s): s is string => typeof s === 'string')
          : [],
        localListFolders:
          parsed.preferences?.localListFolders &&
          typeof parsed.preferences.localListFolders === 'object' &&
          !Array.isArray(parsed.preferences.localListFolders)
            ? { ...parsed.preferences.localListFolders }
            : {},
        theme: normalizeThemePreference(parsed.preferences?.theme),
      };
      if (this.isTelemetrySupported() && parsed.preferences?.telemetryOptedOut !== true) {
        // Re-enable telemetry on native shell upgrades where previous builds saved telemetryEnabled=false by default.
        this.preferences.telemetryEnabled = true;
      }
      this.lists = parsed.lists;
      this.tasks = parsed.tasks;
      for (const list of this.lists) {
        this.clock.receive(list.hlc);
      }
      for (const task of this.tasks) {
        this.clock.receive(task.hlc);
      }
      const consolidated = this.consolidateWorkspaceLists();
      const localizedDefaults = this.localizeDefaultWorkspaceContent();
      const purgedCount = this.purgeExpiredTrash();
      if (
        consolidated ||
        localizedDefaults ||
        migratedLegacyApiUrl ||
        migratedLegacySyncKeyUrl ||
        purgedCount > 0
      ) {
        this.persist(true);
      }
      return this.lists.length > 0;
    } catch {
      if (raw) {
        try {
          this.storage.setItem(CORRUPT_BACKUP_KEY, raw);
        } catch {
          // Ignore storage quota errors
        }
      }
      return false;
    }
  }

  /**
   * Merges external localStorage updates (e.g. from another browser tab) into memory
   * using LWW without triggering persist() or onLocalMutation loops.
   */
  reloadFromStorage(): boolean {
    if (!this.storage) return false;
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw) as PersistedState;
      if (parsed.version !== 1 || !Array.isArray(parsed.lists) || !Array.isArray(parsed.tasks)) {
        return false;
      }
      const prevSyncKey = this.syncKey;
      let syncKeyChanged = false;
      if (parsed.syncKey?.trim()) {
        const cleaned = extractSyncKeyFromInput(parsed.syncKey.trim());
        if (cleaned) {
          syncKeyChanged = cleaned !== prevSyncKey;
          this.syncKey = cleaned;
        }
      }
      if (parsed.cursorHlc !== undefined) {
        this.cursorHlc = parsed.cursorHlc;
      }
      if (parsed.entitlementPlan === 'pro_yearly' || parsed.entitlementPlan === 'pro_lifetime' || parsed.entitlementPlan === 'free') {
        this.entitlementPlan = parsed.entitlementPlan;
      }
      if (Array.isArray(parsed.leftListIds)) {
        this.leftListIds = parsed.leftListIds.filter((id): id is string => typeof id === 'string');
      }
      this.locale = normalizeSupportedLocale(parsed.locale, this.locale);
      if (parsed.serverUrl) {
        this.serverUrl = normalizeServerUrl(parsed.serverUrl);
      }
      if (typeof parsed.soundEnabled === 'boolean') {
        this.soundEnabled = parsed.soundEnabled;
      }
      if (parsed.preferences) {
        this.preferences = {
          ...DEFAULT_PREFERENCES,
          ...parsed.preferences,
          collapsedFolders: Array.isArray(parsed.preferences.collapsedFolders)
            ? parsed.preferences.collapsedFolders.filter((f): f is string => typeof f === 'string')
            : [],
          dismissedSuggestions: Array.isArray(parsed.preferences.dismissedSuggestions)
            ? parsed.preferences.dismissedSuggestions.filter((s): s is string => typeof s === 'string')
            : [],
          theme: normalizeThemePreference(parsed.preferences.theme),
        };
      }

      if (syncKeyChanged) {
        this.lists = parsed.lists.map((l) => {
          this.clock.receive(l.hlc);
          return l;
        });
        this.tasks = parsed.tasks.map((t) => {
          this.clock.receive(t.hlc);
          return t;
        });
        this.lastPushedHlc = null;
      } else {
        for (const incomingList of parsed.lists) {
          this.clock.receive(incomingList.hlc);
          const idx = this.lists.findIndex((l) => l.id === incomingList.id);
          if (idx >= 0) {
            this.lists[idx] = mergeListLww(this.lists[idx], incomingList);
          } else {
            this.lists.push(incomingList);
          }
        }
        for (const incomingTask of parsed.tasks) {
          this.clock.receive(incomingTask.hlc);
          const idx = this.tasks.findIndex((t) => t.id === incomingTask.id);
          if (idx >= 0) {
            this.tasks[idx] = mergeTaskLww(this.tasks[idx], incomingTask);
          } else {
            this.tasks.unshift(incomingTask);
          }
        }
      }
      this.consolidateWorkspaceLists();
      return true;
    } catch {
      return false;
    }
  }

  private persist(fromRemoteSync = false): void {
    if (this.storage) {
      const payload: PersistedState = {
        version: 1,
        userId: this.userId,
        syncKey: this.syncKey,
        cursorHlc: this.cursorHlc,
        entitlementPlan: this.entitlementPlan,
        leftListIds: this.leftListIds,
        locale: this.locale,
        serverUrl: this.serverUrl,
        soundEnabled: this.soundEnabled,
        preferences: this.preferences,
        lists: this.lists,
        tasks: this.tasks,
      };
      try {
        this.storage.setItem(STORAGE_KEY, JSON.stringify(payload));
        this.lastStorageError = null;
      } catch (err) {
        this.lastStorageError =
          err instanceof Error ? err.message : 'STORAGE_WRITE_FAILED';
      }
    }
    if (!fromRemoteSync) {
      this.onLocalMutation?.();
    }
  }

  isPro(): boolean {
    return this.entitlementPlan === 'pro_yearly' || this.entitlementPlan === 'pro_lifetime';
  }

  isForeignJoinedList(list: TaskList): boolean {
    return list.accessRole === 'editor' || list.accessRole === 'viewer';
  }

  isReadOnlyList(listId: string): boolean {
    const list = this.lists.find((item) => item.id === listId && item.deletedAt === null);
    return list?.accessRole === 'viewer';
  }

  private assertListWritable(listId: string): void {
    if (this.isReadOnlyList(listId)) {
      throw new Error('Cannot modify a read-only shared list');
    }
  }

  private requireTask(taskId: string): TaskItem {
    const task = this.tasks.find((item) => item.id === taskId && item.deletedAt === null);
    if (!task) {
      throw new Error(`Task not found: ${taskId}`);
    }
    return task;
  }

  private requireWritableTask(taskId: string): TaskItem {
    const task = this.requireTask(taskId);
    this.assertListWritable(task.listId);
    return task;
  }

  private scrubTaskFields(task: TaskItem, nowIso: string, hlc: HlcTimestamp): void {
    task.title = '';
    task.note = '';
    task.steps = [];
    task.dueDate = null;
    task.reminderAt = null;
    task.myDayDate = null;
    task.starred = false;
    task.assignee = null;
    task.deletedAt = nowIso;
    task.updatedAt = nowIso;
    task.hlc = hlc;
    task.fieldHlcs = {
      ...task.fieldHlcs,
      title: hlc,
      note: hlc,
      steps: hlc,
      dueDate: hlc,
      reminderAt: hlc,
      myDayDate: hlc,
      starred: hlc,
      assignee: hlc,
      deletedAt: hlc,
    };
  }

  private scrubListFields(list: TaskList, nowIso: string, hlc: HlcTimestamp): void {
    list.title = '';
    list.shared = false;
    list.inviteToken = null;
    list.readonlyInviteToken = null;
    list.deletedAt = nowIso;
    list.updatedAt = nowIso;
    list.hlc = hlc;
  }

  getActiveLists(): TaskList[] {
    return this.lists.filter((list) => list.deletedAt === null);
  }

  getCustomLists(): TaskList[] {
    return this.getActiveLists()
      .filter((list) => !this.isSystemTasksList(list.id))
      .sort((a, b) => {
        const hasA = typeof a.position === 'number';
        const hasB = typeof b.position === 'number';
        if (hasA && hasB) return a.position! - b.position!;
        if (hasA) return -1;
        if (hasB) return 1;
        return 0;
      });
  }

  moveListOrder(draggedListId: string, targetListId: string): boolean {
    if (
      draggedListId === targetListId ||
      this.isSystemTasksList(draggedListId) ||
      this.isSystemTasksList(targetListId)
    ) {
      return false;
    }
    const customLists = this.getCustomLists();
    const dragged = customLists.find((l) => l.id === draggedListId);
    const target = customLists.find((l) => l.id === targetListId);
    if (!dragged || !target) return false;

    const orderedIds = customLists.map((l) => l.id);
    const fromIdx = orderedIds.indexOf(draggedListId);
    const toIdx = orderedIds.indexOf(targetListId);
    if (fromIdx < 0 || toIdx < 0) return false;

    orderedIds.splice(fromIdx, 1);
    orderedIds.splice(toIdx, 0, draggedListId);

    const nowIso = new Date().toISOString();
    const hlc = this.clock.now();
    const targetFolder = this.getEffectiveListFolder(target);
    const draggedFolder = this.getEffectiveListFolder(dragged);
    if (draggedFolder !== targetFolder) {
      if (this.isForeignJoinedList(dragged)) {
        const nextLocal = { ...(this.preferences.localListFolders ?? {}) };
        if (targetFolder) {
          nextLocal[dragged.id] = targetFolder;
        } else {
          delete nextLocal[dragged.id];
        }
        this.preferences = { ...this.preferences, localListFolders: nextLocal };
      } else {
        dragged.folder = targetFolder;
      }
    }
    orderedIds.forEach((id, index) => {
      const item = this.lists.find((l) => l.id === id);
      if (item) {
        item.position = index;
        if (!this.isForeignJoinedList(item)) {
          item.updatedAt = nowIso;
          item.hlc = hlc;
        }
      }
    });
    this.persist();
    return true;
  }

  nudgeListOrder(listId: string, direction: 'up' | 'down'): boolean {
    if (this.isSystemTasksList(listId)) return false;
    const customLists = this.getCustomLists();
    const current = customLists.find((l) => l.id === listId);
    if (!current) return false;
    const currentFolder = this.getEffectiveListFolder(current);
    const siblings = customLists.filter((l) => this.getEffectiveListFolder(l) === currentFolder);
    const idx = siblings.findIndex((l) => l.id === listId);
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx < 0 || targetIdx < 0 || targetIdx >= siblings.length) {
      return false;
    }
    return this.moveListOrder(listId, siblings[targetIdx].id);
  }

  getEffectiveListFolder(list: Pick<TaskList, 'id' | 'folder' | 'accessRole'>): string | null {
    if (list.accessRole === 'editor' || list.accessRole === 'viewer') {
      const localOverride = this.preferences.localListFolders?.[list.id]?.trim();
      if (localOverride) return localOverride;
    }
    return list.folder?.trim() || null;
  }

  setListFolder(listId: string, folder: string | null): TaskList | null {
    if (this.isSystemTasksList(listId)) return null;
    const list = this.lists.find((item) => item.id === listId && item.deletedAt === null);
    if (!list) return null;
    const nextFolder = folder?.trim() || null;
    if (this.isForeignJoinedList(list)) {
      const currentLocal = this.preferences.localListFolders?.[listId]?.trim() || null;
      if (currentLocal === nextFolder) return list;
      const nextMap = { ...(this.preferences.localListFolders ?? {}) };
      if (nextFolder) {
        nextMap[listId] = nextFolder;
      } else {
        delete nextMap[listId];
      }
      this.preferences = { ...this.preferences, localListFolders: nextMap };
      this.persist(true);
      return list;
    }
    if ((list.folder?.trim() || null) === nextFolder) return list;
    list.folder = nextFolder;
    list.updatedAt = new Date().toISOString();
    list.hlc = this.clock.now();
    this.persist();
    return list;
  }

  renameFolder(oldFolder: string, nextFolder: string | null): number {
    const oldClean = oldFolder.trim();
    const oldLower = oldClean.toLowerCase();
    const nextClean = nextFolder?.trim() || null;
    if (!oldClean || (nextClean && nextClean === oldClean)) return 0;

    const nowIso = new Date().toISOString();
    const hlc = this.clock.now();
    let updatedCount = 0;

    for (const list of this.lists) {
      if (list.deletedAt !== null || this.isSystemTasksList(list.id) || this.isForeignJoinedList(list)) {
        continue;
      }
      if ((list.folder?.trim() || '').toLowerCase() === oldLower) {
        list.folder = nextClean;
        list.updatedAt = nowIso;
        list.hlc = hlc;
        updatedCount += 1;
      }
    }

    const nextLocal = { ...(this.preferences.localListFolders ?? {}) };
    let localChanged = false;
    for (const [id, folderVal] of Object.entries(nextLocal)) {
      if (folderVal.trim().toLowerCase() === oldLower) {
        if (nextClean) {
          nextLocal[id] = nextClean;
        } else {
          delete nextLocal[id];
        }
        localChanged = true;
        updatedCount += 1;
      }
    }

    const nextCollapsed = (this.preferences.collapsedFolders ?? [])
      .map((f) => (f.trim().toLowerCase() === oldLower ? nextClean : f))
      .filter((f): f is string => Boolean(f));

    let nextFocus = this.preferences.folderFocus;
    if (nextFocus.toLowerCase() === `folder:${oldLower}`) {
      nextFocus = nextClean ? `folder:${nextClean}` : '';
    } else if (nextFocus.toLowerCase() === `exclude:${oldLower}`) {
      nextFocus = nextClean ? `exclude:${nextClean}` : '';
    }

    if (updatedCount > 0 || localChanged || nextFocus !== this.preferences.folderFocus) {
      this.preferences = {
        ...this.preferences,
        localListFolders: nextLocal,
        collapsedFolders: Array.from(new Set(nextCollapsed)),
        folderFocus: nextFocus,
      };
      this.persist(updatedCount === 0);
    }
    return updatedCount;
  }

  getOwnedSharedLists(): TaskList[] {
    return this.getActiveLists().filter((list) => list.shared && !this.isForeignJoinedList(list));
  }

  canShareAnotherOwnedList(targetListId?: string): boolean {
    if (this.isPro()) {
      return true;
    }
    const ownedShared = this.getOwnedSharedLists();
    return (
      ownedShared.length < FREE_MAX_OWNED_SHARED_LISTS ||
      (targetListId !== undefined && ownedShared.some((list) => list.id === targetListId))
    );
  }

  addList(title: string, folder?: string | null): TaskList {
    const raw = title.trim();
    if (!raw) {
      throw new Error('List title must not be empty');
    }
    let cleanTitle = raw;
    let cleanFolder = folder?.trim() || null;
    if (folder === undefined && raw.includes(' / ')) {
      const [prefix, ...rest] = raw.split(' / ');
      const candidateTitle = rest.join(' / ').trim();
      if (prefix.trim() && candidateTitle) {
        cleanFolder = prefix.trim();
        cleanTitle = candidateTitle;
      }
    }
    const nowIso = new Date().toISOString();
    const list: TaskList = {
      id: createId('list'),
      title: cleanTitle,
      folder: cleanFolder,
      shared: false,
      inviteToken: null,
      readonlyInviteToken: null,
      accessRole: 'owner',
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
      hlc: this.clock.now(),
    };
    this.lists.push(list);
    this.persist();
    return list;
  }

  renameList(listId: string, nextTitle: string, nextFolder?: string | null): TaskList {
    if (this.isSystemTasksList(listId)) {
      throw new Error('Cannot rename the default tasks list');
    }
    this.assertListWritable(listId);
    const clean = nextTitle.trim();
    if (!clean) {
      throw new Error('List title must not be empty');
    }
    const list = this.lists.find((item) => item.id === listId && item.deletedAt === null);
    if (!list) {
      throw new Error(`List not found: ${listId}`);
    }
    list.title = clean;
    if (nextFolder !== undefined) {
      list.folder = nextFolder?.trim() || null;
    }
    list.updatedAt = new Date().toISOString();
    list.hlc = this.clock.now();
    this.persist();
    return list;
  }

  duplicateList(listId: string, customTitle?: string): TaskList {
    const source = this.lists.find((item) => item.id === listId && item.deletedAt === null);
    if (!source) {
      throw new Error(`List not found: ${listId}`);
    }
    const nowIso = new Date().toISOString();
    const listHlc = this.clock.now();
    const duplicatedList: TaskList = {
      id: createId('list'),
      title: customTitle?.trim() || `${source.title} (2)`,
      folder: this.getEffectiveListFolder(source) ?? null,
      shared: false,
      inviteToken: null,
      readonlyInviteToken: null,
      accessRole: 'owner',
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
      hlc: listHlc,
    };
    this.lists.push(duplicatedList);

    const sourceTasks = this.tasks.filter(
      (task) => task.listId === listId && task.deletedAt === null,
    );
    for (const src of sourceTasks) {
      const hlc = this.clock.now();
      const cloned: TaskItem = {
        id: createId('task'),
        listId: duplicatedList.id,
        title: src.title,
        completed: false,
        completedAt: null,
        starred: src.starred,
        myDayDate: null,
        dueDate: src.dueDate,
        reminderAt: null,
        recurrence: src.recurrence,
        note: src.note,
        steps: src.steps.map((s, idx) => ({
          id: createId('step'),
          title: s.title,
          completed: false,
          position: idx,
        })),
        assignee: src.assignee ?? null,
        ...(typeof src.position === 'number' ? { position: src.position } : {}),
        createdAt: nowIso,
        updatedAt: nowIso,
        deletedAt: null,
        hlc,
        fieldHlcs: {
          listId: hlc,
          title: hlc,
          completed: hlc,
          completedAt: hlc,
          starred: hlc,
          myDayDate: hlc,
          dueDate: hlc,
          reminderAt: hlc,
          recurrence: hlc,
          note: hlc,
          steps: hlc,
          assignee: hlc,
          ...(typeof src.position === 'number' ? { position: hlc } : {}),
          deletedAt: hlc,
        },
      };
      this.tasks.push(cloned);
    }
    this.persist();
    return duplicatedList;
  }

  getListFolders(): string[] {
    const folders = new Set<string>();
    for (const list of this.getCustomLists()) {
      const folder = this.getEffectiveListFolder(list);
      if (folder) folders.add(folder);
    }
    return Array.from(folders).sort((a, b) => a.localeCompare(b));
  }

  deleteList(listId: string, options?: { permanent?: boolean }): void {
    if (this.isSystemTasksList(listId)) {
      throw new Error('Cannot delete the default tasks list');
    }
    const list = this.lists.find((item) => item.id === listId && item.deletedAt === null);
    if (!list) {
      throw new Error(`List not found: ${listId}`);
    }
    if (this.getActiveLists().length <= 1) {
      throw new Error('Cannot delete the last remaining list');
    }
    if (this.isForeignJoinedList(list)) {
      this.leaveSharedList(listId);
      return;
    }
    if (list.shared) {
      throw new Error('Cannot delete an actively shared list');
    }
    const nowIso = new Date().toISOString();
    const hlc = this.clock.now();
    if (options?.permanent) {
      this.scrubListFields(list, nowIso, hlc);
      for (const task of this.tasks) {
        if (task.listId === listId && !isTaskScrubbed(task)) {
          this.scrubTaskFields(task, nowIso, hlc);
        }
      }
    } else {
      list.shared = false;
      list.inviteToken = null;
      list.readonlyInviteToken = null;
      list.deletedAt = nowIso;
      list.updatedAt = nowIso;
      list.hlc = hlc;

      for (const task of this.tasks) {
        if (task.listId === listId && task.deletedAt === null) {
          task.deletedAt = nowIso;
          task.updatedAt = nowIso;
          task.hlc = hlc;
          task.fieldHlcs = {
            ...task.fieldHlcs,
            deletedAt: hlc,
          };
        }
      }
    }
    this.persist();
  }

  getPairingUrl(appOrigin = 'https://plinglist.app'): string {
    const cleanOrigin = appOrigin.replace(/\/+$/, '');
    return `${cleanOrigin}/?pair=${encodeURIComponent(this.syncKey)}`;
  }

  getInviteUrl(
    listId: string,
    appOrigin?: string,
    options?: { readOnly?: boolean },
  ): string | null {
    const list = this.lists.find((item) => item.id === listId && item.deletedAt === null);
    if (!list || !list.shared) {
      return null;
    }
    const token = options?.readOnly ? list.readonlyInviteToken : list.inviteToken;
    if (!token) {
      return null;
    }
    return appOrigin
      ? `${appOrigin.replace(/\/+$/, '')}/?join=${encodeURIComponent(token)}`
      : `${this.serverUrl}/join/${token}`;
  }

  shareList(
    listId: string,
    appOrigin?: string,
    options?: { readOnly?: boolean },
  ): { list: TaskList; inviteUrl: string } {
    if (this.isSystemTasksList(listId)) {
      throw new Error('Cannot share the default tasks list');
    }
    const list = this.lists.find((item) => item.id === listId && item.deletedAt === null);
    if (!list) {
      throw new Error(`List not found: ${listId}`);
    }
    if (!this.canShareAnotherOwnedList(listId)) {
      throw new SharedListLimitError();
    }
    list.shared = true;
    list.inviteToken = list.inviteToken ?? createInviteToken('inv');
    if (options?.readOnly) {
      list.readonlyInviteToken = list.readonlyInviteToken ?? createInviteToken('inv-ro');
    }
    list.updatedAt = new Date().toISOString();
    list.hlc = this.clock.now();
    this.persist();
    const activeToken = options?.readOnly ? list.readonlyInviteToken! : list.inviteToken;
    const inviteUrl = appOrigin
      ? `${appOrigin.replace(/\/+$/, '')}/?join=${encodeURIComponent(activeToken)}`
      : `${this.serverUrl}/join/${activeToken}`;
    return {
      list,
      inviteUrl,
    };
  }

  unshareList(listId: string): TaskList {
    const list = this.lists.find((item) => item.id === listId && item.deletedAt === null);
    if (!list) {
      throw new Error(`List not found: ${listId}`);
    }
    list.shared = false;
    list.inviteToken = null;
    list.readonlyInviteToken = null;
    list.updatedAt = new Date().toISOString();
    list.hlc = this.clock.now();
    this.persist();
    return list;
  }

  leaveSharedList(listId: string): void {
    const list = this.lists.find((item) => item.id === listId);
    if (!list) return;
    this.lists = this.lists.filter((item) => item.id !== listId);
    this.tasks = this.tasks.filter((task) => task.listId !== listId);
    if (!this.leftListIds.includes(listId)) {
      this.leftListIds.push(listId);
    }
    this.persist();
  }

  addTask(input: AddTaskInput): TaskItem {
    this.assertListWritable(input.listId);
    const cleanTitle = input.title.trim();
    if (!cleanTitle) {
      throw new Error('Task title must not be empty');
    }
    const nowIso = new Date().toISOString();
    const hlc = this.clock.now();
    const cleanAssignee = input.assignee?.trim().replace(/^@+/, '') || null;
    const taskId = input.id?.trim() || createId('task');
    const existingTaskIdx = this.tasks.findIndex((t) => t.id === taskId);
    if (existingTaskIdx >= 0) {
      this.tasks.splice(existingTaskIdx, 1);
    }
    const task: TaskItem = {
      id: taskId,
      listId: input.listId,
      title: cleanTitle,
      completed: false,
      completedAt: null,
      starred: Boolean(input.starred),
      myDayDate: input.myDayDate ?? null,
      dueDate: input.dueDate ?? null,
      reminderAt: input.reminderAt ?? null,
      recurrence: input.recurrence ?? null,
      note: input.note ?? '',
      steps: (input.steps ?? [])
        .map((s, idx) => ({
          id: createId('step'),
          title: s.title.trim(),
          completed: Boolean(s.completed),
          position: idx,
        }))
        .filter((s) => s.title.length > 0),
      assignee: cleanAssignee,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
      hlc,
      fieldHlcs: {
        listId: hlc,
        title: hlc,
        completed: hlc,
        completedAt: hlc,
        starred: hlc,
        myDayDate: hlc,
        dueDate: hlc,
        reminderAt: hlc,
        recurrence: hlc,
        note: hlc,
        steps: hlc,
        assignee: hlc,
        deletedAt: hlc,
      },
    };
    if (this.preferences.addNewTasksOnTop) {
      this.tasks.unshift(task);
    } else {
      this.tasks.push(task);
    }
    this.persist();
    return task;
  }

  private appendCompletionHistory(task: TaskItem, isoDate: string): void {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return;
    task.completionHistory = Array.from(new Set([...(task.completionHistory ?? []), isoDate]))
      .sort()
      .slice(-6);
  }

  private spawnNextRecurringTask(task: TaskItem, todayIsoDate: string): TaskItem | null {
    if (!task.recurrence) return null;
    const baseDue = task.dueDate ?? todayIsoDate;
    const nextDueDate = computeNextDueDate(baseDue, task.recurrence);
    const deterministicId = `task-rec-${sha256Hex(`${task.id}:${nextDueDate}`).slice(0, 12)}`;
    const existing = this.tasks.find((t) => t.id === deterministicId && t.deletedAt === null);
    if (existing) {
      return existing;
    }
    const nextReminderAt = computeNextReminderAt(
      task.reminderAt,
      task.dueDate,
      nextDueDate,
      task.recurrence,
    );
    return this.addTask({
      id: deterministicId,
      title: task.title,
      listId: task.listId,
      starred: task.starred,
      myDayDate: task.myDayDate === todayIsoDate ? nextDueDate : null,
      dueDate: nextDueDate,
      reminderAt: nextReminderAt,
      recurrence: task.recurrence,
      note: task.note,
      assignee: task.assignee ?? null,
      steps: task.steps.map((step) => ({ title: step.title, completed: false })),
    });
  }

  toggleTaskCompleted(
    taskId: string,
    todayIsoDate = getLocalIsoDate(),
  ): { completedTask: TaskItem; nextRecurringTask: TaskItem | null } {
    const task = this.requireWritableTask(taskId);
    const nowIso = new Date().toISOString();
    const hlc = this.clock.now();
    const nextCompleted = !task.completed;

    task.completed = nextCompleted;
    task.completedAt = nextCompleted ? nowIso : null;
    if (nextCompleted) {
      this.appendCompletionHistory(task, todayIsoDate);
    }
    task.updatedAt = nowIso;
    task.hlc = hlc;
    task.fieldHlcs = {
      ...task.fieldHlcs,
      completed: hlc,
      completedAt: hlc,
    };

    let nextRecurringTask: TaskItem | null = null;
    if (nextCompleted && task.recurrence) {
      nextRecurringTask = this.spawnNextRecurringTask(task, todayIsoDate);
    } else {
      if (!nextCompleted && task.recurrence) {
        const baseDue = task.dueDate ?? todayIsoDate;
        const nextDueDate = computeNextDueDate(baseDue, task.recurrence);
        const deterministicId = `task-rec-${sha256Hex(`${task.id}:${nextDueDate}`).slice(0, 12)}`;
        if (deterministicId !== task.id) {
          const spawned = this.tasks.find(
            (item) => item.id === deterministicId && !item.completed && item.deletedAt === null,
          );
          if (spawned) {
            this.scrubTaskFields(spawned, nowIso, this.clock.now());
          }
        }
      }
      this.persist();
    }

    return { completedTask: task, nextRecurringTask };
  }

  undoTaskCompletion(
    taskId: string,
    spawnedRecurringTaskId?: string | null,
    previousCompletionHistory?: readonly string[],
  ): TaskItem | null {
    const task = this.tasks.find((item) => item.id === taskId && item.deletedAt === null);
    if (!task) return null;
    const list = this.lists.find((item) => item.id === task.listId && item.deletedAt === null);
    if (!list || list.accessRole === 'viewer') return null;
    const nowIso = new Date().toISOString();
    const hlc = this.clock.now();

    task.completed = false;
    task.completedAt = null;
    if (previousCompletionHistory !== undefined) {
      task.completionHistory = [...previousCompletionHistory];
    }
    task.updatedAt = nowIso;
    task.hlc = hlc;
    task.fieldHlcs = {
      ...task.fieldHlcs,
      completed: hlc,
      completedAt: hlc,
    };

    if (spawnedRecurringTaskId && spawnedRecurringTaskId !== taskId) {
      const spawned = this.tasks.find((item) => item.id === spawnedRecurringTaskId);
      if (spawned && !spawned.completed && spawned.deletedAt === null) {
        this.scrubTaskFields(spawned, nowIso, this.clock.now());
      }
    }

    this.persist();
    return task;
  }

  /**
   * Reopens a completed task in place instead of spawning duplicate history entries.
   */
  reactivateTask(
    taskId: string,
    patch?: {
      starred?: boolean;
      myDayDate?: string | null;
      dueDate?: string | null;
      assignee?: string | null;
    },
  ): TaskItem {
    const task = this.requireWritableTask(taskId);
    const nowIso = new Date().toISOString();
    const hlc = this.clock.now();
    const nextFieldHlcs = { ...task.fieldHlcs, completed: hlc, completedAt: hlc };

    task.completed = false;
    task.completedAt = null;
    if (task.steps.length > 0) {
      task.steps = task.steps.map((s) => ({ ...s, completed: false }));
      nextFieldHlcs.steps = hlc;
    }
    if (patch?.starred !== undefined && patch.starred !== task.starred) {
      task.starred = patch.starred;
      nextFieldHlcs.starred = hlc;
    }
    if (patch?.myDayDate !== undefined && patch.myDayDate !== task.myDayDate) {
      task.myDayDate = patch.myDayDate;
      nextFieldHlcs.myDayDate = hlc;
    }
    if (patch?.dueDate !== undefined && patch.dueDate !== task.dueDate) {
      task.dueDate = patch.dueDate;
      nextFieldHlcs.dueDate = hlc;
    }
    if (patch?.assignee !== undefined) {
      const cleanAssignee = patch.assignee?.trim().replace(/^@+/, '') || null;
      if (cleanAssignee !== task.assignee) {
        task.assignee = cleanAssignee;
        nextFieldHlcs.assignee = hlc;
      }
    }
    task.updatedAt = nowIso;
    task.hlc = hlc;
    task.fieldHlcs = nextFieldHlcs;

    const idx = this.tasks.findIndex((t) => t.id === task.id);
    if (idx > 0 && this.preferences.addNewTasksOnTop) {
      this.tasks.splice(idx, 1);
      this.tasks.unshift(task);
    }
    this.persist();
    return task;
  }

  toggleTaskStarred(taskId: string): TaskItem {
    const task = this.requireWritableTask(taskId);
    const hlc = this.clock.now();
    task.starred = !task.starred;
    task.updatedAt = new Date().toISOString();
    task.hlc = hlc;
    task.fieldHlcs = { ...task.fieldHlcs, starred: hlc };
    this.persist();
    return task;
  }

  toggleTaskMyDay(taskId: string, todayIsoDate = getLocalIsoDate()): TaskItem {
    const task = this.requireWritableTask(taskId);
    const hlc = this.clock.now();
    task.myDayDate = task.myDayDate === todayIsoDate ? null : todayIsoDate;
    task.updatedAt = new Date().toISOString();
    task.hlc = hlc;
    task.fieldHlcs = { ...task.fieldHlcs, myDayDate: hlc };
    this.persist();
    return task;
  }

  updateTask(
    taskId: string,
    patch: Partial<
      Pick<
        TaskItem,
        'title' | 'dueDate' | 'reminderAt' | 'recurrence' | 'note' | 'listId' | 'assignee' | 'position'
      >
    >,
  ): TaskItem {
    const task = this.requireWritableTask(taskId);
    if (patch.listId !== undefined) {
      this.assertListWritable(patch.listId);
    }

    const nextTitle = patch.title !== undefined ? patch.title.trim() : undefined;
    const nextAssignee =
      patch.assignee !== undefined
        ? patch.assignee?.trim().replace(/^@+/, '') || null
        : undefined;

    const titleChanged = Boolean(nextTitle && nextTitle !== task.title);
    const dueDateChanged = patch.dueDate !== undefined && patch.dueDate !== task.dueDate;
    const reminderChanged = patch.reminderAt !== undefined && patch.reminderAt !== task.reminderAt;
    const recurrenceChanged =
      patch.recurrence !== undefined && patch.recurrence !== task.recurrence;
    const noteChanged = patch.note !== undefined && patch.note !== task.note;
    const listChanged = patch.listId !== undefined && patch.listId !== task.listId;
    const assigneeChanged = nextAssignee !== undefined && nextAssignee !== task.assignee;
    const positionChanged = patch.position !== undefined && patch.position !== task.position;

    if (
      !titleChanged &&
      !dueDateChanged &&
      !reminderChanged &&
      !recurrenceChanged &&
      !noteChanged &&
      !listChanged &&
      !assigneeChanged &&
      !positionChanged
    ) {
      return task;
    }

    const hlc = this.clock.now();
    const fieldHlcs = { ...task.fieldHlcs };

    if (titleChanged && nextTitle) {
      task.title = nextTitle;
      fieldHlcs.title = hlc;
    }
    if (dueDateChanged && patch.dueDate !== undefined) {
      task.dueDate = patch.dueDate;
      fieldHlcs.dueDate = hlc;
    }
    if (reminderChanged && patch.reminderAt !== undefined) {
      task.reminderAt = patch.reminderAt;
      fieldHlcs.reminderAt = hlc;
    }
    if (recurrenceChanged && patch.recurrence !== undefined) {
      task.recurrence = patch.recurrence;
      fieldHlcs.recurrence = hlc;
    }
    if (noteChanged && patch.note !== undefined) {
      task.note = patch.note;
      fieldHlcs.note = hlc;
    }
    if (listChanged && patch.listId !== undefined) {
      task.listId = patch.listId;
      fieldHlcs.listId = hlc;
    }
    if (assigneeChanged && nextAssignee !== undefined) {
      task.assignee = nextAssignee;
      fieldHlcs.assignee = hlc;
    }
    if (positionChanged && patch.position !== undefined) {
      task.position = patch.position;
      fieldHlcs.position = hlc;
    }

    task.updatedAt = new Date().toISOString();
    task.hlc = hlc;
    task.fieldHlcs = fieldHlcs;
    this.persist();
    return task;
  }

  clearCompletedTasks(listId?: string): number {
    const nowIso = new Date().toISOString();
    const hlc = this.clock.now();
    let cleared = 0;
    for (const task of this.tasks) {
      if (
        task.deletedAt === null &&
        task.completed &&
        (!listId || task.listId === listId) &&
        !this.isReadOnlyList(task.listId)
      ) {
        task.deletedAt = nowIso;
        task.updatedAt = nowIso;
        task.hlc = hlc;
        task.fieldHlcs = { ...task.fieldHlcs, deletedAt: hlc };
        cleared += 1;
      }
    }
    if (cleared > 0) {
      this.persist();
    }
    return cleared;
  }

  moveTaskOrder(
    draggedTaskId: string,
    targetTaskId: string,
    orderedVisibleIds?: string[],
  ): boolean {
    if (draggedTaskId === targetTaskId) return false;
    const dragged = this.requireWritableTask(draggedTaskId);
    const target = this.requireTask(targetTaskId);
    if (!dragged || !target) return false;

    const baseIds =
      orderedVisibleIds && orderedVisibleIds.length > 0
        ? orderedVisibleIds.filter((id) =>
            this.tasks.some((t) => t.id === id && t.deletedAt === null),
          )
        : this.tasks.filter((t) => t.deletedAt === null && !t.completed).map((t) => t.id);

    const fromIdx = baseIds.indexOf(draggedTaskId);
    const toIdx = baseIds.indexOf(targetTaskId);
    if (fromIdx < 0 || toIdx < 0) return false;

    baseIds.splice(fromIdx, 1);
    baseIds.splice(toIdx, 0, draggedTaskId);

    const nowIso = new Date().toISOString();
    const hlc = this.clock.now();
    baseIds.forEach((id, index) => {
      const item = this.tasks.find((t) => t.id === id);
      if (item && !this.isReadOnlyList(item.listId)) {
        item.position = index;
        item.updatedAt = nowIso;
        item.hlc = hlc;
        item.fieldHlcs = { ...item.fieldHlcs, position: hlc };
      }
    });
    this.persist();
    return true;
  }

  addTaskStep(taskId: string, stepTitle: string): TaskItem {
    const clean = stepTitle.trim();
    if (!clean) {
      throw new Error('Step title must not be empty');
    }
    const task = this.requireWritableTask(taskId);
    const hlc = this.clock.now();
    task.steps.push({
      id: createId('step'),
      title: clean,
      completed: false,
      position: task.steps.length,
    });
    task.updatedAt = new Date().toISOString();
    task.hlc = hlc;
    task.fieldHlcs = { ...task.fieldHlcs, steps: hlc };
    this.persist();
    return task;
  }

  toggleTaskStep(taskId: string, stepId: string): TaskItem {
    const task = this.requireWritableTask(taskId);
    const step = task.steps.find((s) => s.id === stepId);
    if (!step) {
      throw new Error(`Step not found: ${stepId}`);
    }
    const hlc = this.clock.now();
    step.completed = !step.completed;
    task.updatedAt = new Date().toISOString();
    task.hlc = hlc;
    task.fieldHlcs = { ...task.fieldHlcs, steps: hlc };
    this.persist();
    return task;
  }

  updateTaskStepTitle(taskId: string, stepId: string, nextTitle: string): TaskItem {
    const clean = nextTitle.trim();
    if (!clean) {
      throw new Error('Step title must not be empty');
    }
    const task = this.requireWritableTask(taskId);
    const step = task.steps.find((s) => s.id === stepId);
    if (!step) {
      throw new Error(`Step not found: ${stepId}`);
    }
    if (step.title === clean) {
      return task;
    }
    const hlc = this.clock.now();
    step.title = clean;
    task.updatedAt = new Date().toISOString();
    task.hlc = hlc;
    task.fieldHlcs = { ...task.fieldHlcs, steps: hlc };
    this.persist();
    return task;
  }

  deleteTaskStep(taskId: string, stepId: string): TaskItem {
    const task = this.requireWritableTask(taskId);
    const hlc = this.clock.now();
    task.steps = task.steps
      .filter((s) => s.id !== stepId)
      .map((s, index) => ({ ...s, position: index }));
    task.updatedAt = new Date().toISOString();
    task.hlc = hlc;
    task.fieldHlcs = { ...task.fieldHlcs, steps: hlc };
    this.persist();
    return task;
  }

  deleteTask(taskId: string, options?: { permanent?: boolean }): void {
    const task = this.requireWritableTask(taskId);
    const nowIso = new Date().toISOString();
    const hlc = this.clock.now();
    if (options?.permanent) {
      this.scrubTaskFields(task, nowIso, hlc);
    } else {
      task.deletedAt = nowIso;
      task.updatedAt = nowIso;
      task.hlc = hlc;
      task.fieldHlcs = {
        ...task.fieldHlcs,
        deletedAt: hlc,
      };
    }
    this.persist();
  }

  private getWritableTasks(taskIds: readonly string[]): TaskItem[] {
    const idSet = new Set(taskIds);
    return this.tasks.filter(
      (task) => idSet.has(task.id) && task.deletedAt === null && !this.isReadOnlyList(task.listId),
    );
  }

  batchCompleteTasks(
    taskIds: readonly string[],
    completed = true,
    todayIsoDate = getLocalIsoDate(),
  ): number {
    const targets = this.getWritableTasks(taskIds).filter((task) => task.completed !== completed);
    if (targets.length === 0) return 0;
    const nowIso = new Date().toISOString();
    const recurringToSpawn: TaskItem[] = [];
    for (const task of targets) {
      const hlc = this.clock.now();
      task.completed = completed;
      task.completedAt = completed ? nowIso : null;
      if (completed) {
        this.appendCompletionHistory(task, todayIsoDate);
      }
      task.updatedAt = nowIso;
      task.hlc = hlc;
      task.fieldHlcs = {
        ...task.fieldHlcs,
        completed: hlc,
        completedAt: hlc,
      };
      if (completed && task.recurrence) {
        recurringToSpawn.push(task);
      }
    }
    for (const task of recurringToSpawn) {
      this.spawnNextRecurringTask(task, todayIsoDate);
    }
    if (recurringToSpawn.length === 0) {
      this.persist();
    }
    return targets.length;
  }

  batchMoveTasks(taskIds: readonly string[], targetListId: string): number {
    this.assertListWritable(targetListId);
    const targets = this.getWritableTasks(taskIds).filter((task) => task.listId !== targetListId);
    if (targets.length === 0) return 0;
    const nowIso = new Date().toISOString();
    for (const task of targets) {
      const hlc = this.clock.now();
      task.listId = targetListId;
      task.updatedAt = nowIso;
      task.hlc = hlc;
      task.fieldHlcs = { ...task.fieldHlcs, listId: hlc };
    }
    this.persist();
    return targets.length;
  }

  batchSetMyDay(
    taskIds: readonly string[],
    inMyDay: boolean,
    todayIsoDate = getLocalIsoDate(),
  ): number {
    const nextValue = inMyDay ? todayIsoDate : null;
    const targets = this.getWritableTasks(taskIds).filter((task) => task.myDayDate !== nextValue);
    if (targets.length === 0) return 0;
    const nowIso = new Date().toISOString();
    for (const task of targets) {
      const hlc = this.clock.now();
      task.myDayDate = nextValue;
      task.updatedAt = nowIso;
      task.hlc = hlc;
      task.fieldHlcs = { ...task.fieldHlcs, myDayDate: hlc };
    }
    this.persist();
    return targets.length;
  }

  batchDeleteTasks(taskIds: readonly string[]): string[] {
    const targets = this.getWritableTasks(taskIds);
    if (targets.length === 0) return [];
    const nowIso = new Date().toISOString();
    const deletedIds: string[] = [];
    for (const task of targets) {
      const hlc = this.clock.now();
      task.deletedAt = nowIso;
      task.updatedAt = nowIso;
      task.hlc = hlc;
      task.fieldHlcs = { ...task.fieldHlcs, deletedAt: hlc };
      deletedIds.push(task.id);
    }
    this.persist();
    return deletedIds;
  }

  getDeletedLists(
    nowMs = Date.now(),
    retentionDays = FREE_TRASH_RETENTION_DAYS,
  ): TaskList[] {
    return this.lists.filter(
      (list) =>
        !this.isSystemTasksList(list.id) &&
        !isListScrubbed(list) &&
        list.title.trim().length > 0 &&
        isWithinRetentionWindow(list.deletedAt, nowMs, retentionDays),
    );
  }

  getDeletedTasks(
    nowMs = Date.now(),
    retentionDays = FREE_TRASH_RETENTION_DAYS,
  ): TaskItem[] {
    return this.tasks.filter(
      (task) =>
        !isTaskScrubbed(task) &&
        task.title.trim().length > 0 &&
        isWithinRetentionWindow(task.deletedAt, nowMs, retentionDays),
    );
  }

  restoreList(listId: string): TaskList {
    const list = this.lists.find((item) => item.id === listId && item.deletedAt !== null);
    if (!list || isListScrubbed(list)) {
      throw new Error(`Deleted list not recoverable: ${listId}`);
    }
    const nowIso = new Date().toISOString();
    const hlc = this.clock.now();
    list.deletedAt = null;
    list.updatedAt = nowIso;
    list.hlc = hlc;

    for (const task of this.tasks) {
      if (task.listId === listId && task.deletedAt !== null && !isTaskScrubbed(task)) {
        task.deletedAt = null;
        task.updatedAt = nowIso;
        task.hlc = hlc;
        task.fieldHlcs = { ...task.fieldHlcs, deletedAt: hlc };
      }
    }
    this.persist();
    return list;
  }

  restoreTask(taskId: string): TaskItem {
    const task = this.tasks.find((item) => item.id === taskId && item.deletedAt !== null);
    if (!task || isTaskScrubbed(task)) {
      throw new Error(`Deleted task not recoverable: ${taskId}`);
    }
    const nowIso = new Date().toISOString();
    const hlc = this.clock.now();

    const parentList = this.lists.find((item) => item.id === task.listId);
    if (parentList && parentList.deletedAt !== null) {
      if (!isListScrubbed(parentList)) {
        parentList.deletedAt = null;
        parentList.updatedAt = nowIso;
        parentList.hlc = hlc;
      } else {
        task.listId = this.getDefaultTasksListId();
        task.fieldHlcs = { ...task.fieldHlcs, listId: hlc };
      }
    } else if (!parentList) {
      task.listId = this.getDefaultTasksListId();
      task.fieldHlcs = { ...task.fieldHlcs, listId: hlc };
    }

    task.deletedAt = null;
    task.updatedAt = nowIso;
    task.hlc = hlc;
    task.fieldHlcs = { ...task.fieldHlcs, deletedAt: hlc };
    this.persist();
    return task;
  }

  permanentlyDeleteTask(taskId: string): void {
    const task = this.tasks.find((item) => item.id === taskId);
    if (!task) {
      throw new Error(`Task not found: ${taskId}`);
    }
    this.assertListWritable(task.listId);
    const nowIso = new Date().toISOString();
    const hlc = this.clock.now();
    this.scrubTaskFields(task, nowIso, hlc);
    this.persist();
  }

  permanentlyDeleteList(listId: string): void {
    if (this.isSystemTasksList(listId)) {
      throw new Error('Cannot delete the default tasks list');
    }
    const list = this.lists.find((item) => item.id === listId);
    if (!list) {
      throw new Error(`List not found: ${listId}`);
    }
    const nowIso = new Date().toISOString();
    const hlc = this.clock.now();
    this.scrubListFields(list, nowIso, hlc);
    for (const task of this.tasks) {
      if (task.listId === listId && !isTaskScrubbed(task)) {
        this.scrubTaskFields(task, nowIso, hlc);
      }
    }
    this.persist();
  }

  emptyTrash(): { scrubbedLists: number; scrubbedTasks: number } {
    const nowIso = new Date().toISOString();
    const hlc = this.clock.now();
    let scrubbedLists = 0;
    let scrubbedTasks = 0;

    for (const list of this.lists) {
      if (list.deletedAt !== null && !isListScrubbed(list) && !this.isSystemTasksList(list.id)) {
        this.scrubListFields(list, nowIso, hlc);
        scrubbedLists += 1;
      }
    }
    for (const task of this.tasks) {
      if (task.deletedAt !== null && !isTaskScrubbed(task)) {
        this.scrubTaskFields(task, nowIso, hlc);
        scrubbedTasks += 1;
      }
    }
    if (scrubbedLists > 0 || scrubbedTasks > 0) {
      this.persist();
    }
    return { scrubbedLists, scrubbedTasks };
  }

  purgeExpiredTrash(
    nowMs = Date.now(),
    retentionDays = FREE_TRASH_RETENTION_DAYS,
  ): number {
    const nowIso = new Date(nowMs).toISOString();
    let purged = 0;

    for (const list of this.lists) {
      if (
        list.deletedAt !== null &&
        !isListScrubbed(list) &&
        !isWithinRetentionWindow(list.deletedAt, nowMs, retentionDays)
      ) {
        this.scrubListFields(list, nowIso, this.clock.now(nowMs));
        purged += 1;
      }
    }
    for (const task of this.tasks) {
      if (
        task.deletedAt !== null &&
        !isTaskScrubbed(task) &&
        !isWithinRetentionWindow(task.deletedAt, nowMs, retentionDays)
      ) {
        this.scrubTaskFields(task, nowIso, this.clock.now(nowMs));
        purged += 1;
      }
    }
    const canGcSyncedTombstone = (hlc: HlcTimestamp): boolean =>
      !this.preferences.syncEnabled ||
      (this.lastPushedHlc !== null && compareHlc(hlc, this.lastPushedHlc) <= 0);

    const beforeLists = this.lists.length;
    this.lists = this.lists.filter((list) => {
      if (
        list.deletedAt !== null &&
        isListScrubbed(list) &&
        !isWithinRetentionWindow(list.deletedAt, nowMs, SCRUBBED_TOMBSTONE_MAX_AGE_DAYS) &&
        canGcSyncedTombstone(list.hlc)
      ) {
        return false;
      }
      return true;
    });
    const beforeTasks = this.tasks.length;
    this.tasks = this.tasks.filter((task) => {
      if (
        task.deletedAt !== null &&
        isTaskScrubbed(task) &&
        !isWithinRetentionWindow(task.deletedAt, nowMs, SCRUBBED_TOMBSTONE_MAX_AGE_DAYS) &&
        canGcSyncedTombstone(task.hlc)
      ) {
        return false;
      }
      return true;
    });
    purged += beforeLists - this.lists.length + (beforeTasks - this.tasks.length);

    if (purged > 0) {
      this.persist();
    }
    return purged;
  }

  exportBackupJson(): string {
    return exportPlinglistBackupJson(this.lists, this.tasks);
  }

  exportBackupCsv(): string {
    return exportPlinglistCsv(this.lists, this.tasks);
  }

  importJson(rawInput: string): { importedLists: number; importedTasks: number } {
    const trimmed = rawInput.replace(/^\uFEFF/, '').trim();
    const hlc = this.clock.now();

    let result;
    let isPlinglistBackup = false;
    if (trimmed.startsWith('{')) {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && parsed.format === 'plinglist-backup-v1') {
        result = importPlinglistBackupJson(trimmed, hlc);
        isPlinglistBackup = true;
      } else if (parsed && typeof parsed === 'object' && 'data' in parsed) {
        result = importWunderlistJson(trimmed, hlc);
      } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.lists)) {
        result = importMicrosoftToDoJson(trimmed, hlc);
      } else {
        throw new Error('Unsupported export format');
      }
    } else {
      result = importMicrosoftToDoCsv(trimmed, hlc);
    }

    const suffix = deriveWorkspaceSuffix(this.syncKey);
    const scopeId = (id: string): string => (id.endsWith(`-${suffix}`) ? id : `${id}-${suffix}`);
    const defaultTasksId = this.getDefaultTasksListId();
    const existingGroceriesList = this.lists.find(
      (l) =>
        l.deletedAt === null &&
        !this.isForeignJoinedList(l) &&
        (l.id === 'list-groceries' || l.id.startsWith('list-groceries-')),
    );
    const remappedListIds = new Map<string, string>();
    const existingListIds = new Set(this.lists.map((l) => l.id));
    let importedLists = 0;
    for (const rawList of result.lists) {
      if (
        rawList.id === 'list-tasks' ||
        (isPlinglistBackup && rawList.id.startsWith('list-tasks-'))
      ) {
        remappedListIds.set(rawList.id, defaultTasksId);
        continue;
      }
      if (
        isPlinglistBackup &&
        existingGroceriesList &&
        (rawList.id === 'list-groceries' || rawList.id.startsWith('list-groceries-'))
      ) {
        remappedListIds.set(rawList.id, existingGroceriesList.id);
        continue;
      }
      const scopedId =
        isPlinglistBackup && existingListIds.has(rawList.id) ? rawList.id : scopeId(rawList.id);
      remappedListIds.set(rawList.id, scopedId);
      const list: TaskList = {
        ...rawList,
        id: scopedId,
      };
      if (!existingListIds.has(list.id)) {
        this.lists.push(list);
        existingListIds.add(list.id);
        importedLists += 1;
      }
    }

    const existingTasksById = new Map(this.tasks.map((task) => [task.id, task]));
    let importedTasks = 0;
    for (const rawTask of result.tasks) {
      const targetListId = remappedListIds.get(rawTask.listId) ?? scopeId(rawTask.listId);
      const scopedTaskId =
        isPlinglistBackup && existingTasksById.has(rawTask.id)
          ? rawTask.id
          : scopeId(rawTask.id);
      const task: TaskItem = {
        ...rawTask,
        id: scopedTaskId,
        listId: targetListId,
      };
      const existing = existingTasksById.get(task.id);
      if (existing) {
        const merged = mergeTaskLww(existing, task);
        const index = this.tasks.findIndex((t) => t.id === task.id);
        this.tasks[index] = merged;
      } else {
        this.tasks.unshift(task);
        importedTasks += 1;
      }
    }

    this.persist();
    return { importedLists, importedTasks };
  }

  setLocale(locale: SupportedLocale): void {
    this.locale = normalizeSupportedLocale(locale, this.locale);
    this.localizeDefaultWorkspaceContent();
    this.persist();
  }

  setServerUrl(url: string): string {
    const normalized = normalizeServerUrl(url);
    if (normalized !== this.serverUrl) {
      this.cursorHlc = null;
      this.lastPushedHlc = null;
    }
    this.serverUrl = normalized;
    this.persist();
    return normalized;
  }

  setSoundEnabled(enabled: boolean): void {
    this.soundEnabled = enabled;
    this.persist();
  }

  isTelemetrySupported(locationOrigin?: string): boolean {
    if (isOfficialCloudOrigin(locationOrigin)) {
      return true;
    }
    const origin =
      locationOrigin ??
      (typeof globalThis.window !== 'undefined' ? globalThis.window.location?.origin : undefined);
    return (
      isNativeShellOrigin(origin) &&
      (this.serverUrl === DEFAULT_SERVER_URL || this.serverUrl === OFFICIAL_APP_ORIGIN)
    );
  }

  isTelemetryActive(locationOrigin?: string): boolean {
    return this.isTelemetrySupported(locationOrigin) && Boolean(this.preferences.telemetryEnabled);
  }

  setPreferences(patch: Partial<PlinglistPreferences>): PlinglistPreferences {
    const next = {
      ...this.preferences,
      ...patch,
      theme: normalizeThemePreference(patch.theme !== undefined ? patch.theme : this.preferences.theme),
    };
    if (this.isTelemetrySupported()) {
      if (patch.telemetryEnabled !== undefined) {
        next.telemetryOptedOut = !patch.telemetryEnabled;
      }
    } else {
      next.telemetryEnabled = false;
    }
    this.preferences = next;
    this.persist();
    return this.preferences;
  }

  forceFullSync(): void {
    this.cursorHlc = null;
    this.lastPushedHlc = null;
  }

  setSyncKey(nextSyncKey: string, options?: { forceReset?: boolean }): string {
    const clean = extractSyncKeyFromInput(nextSyncKey);
    if (clean.length < 8) {
      throw new Error('Sync-Key must be at least 8 characters');
    }
    const prevSyncKey = this.syncKey;
    this.syncKey = clean;
    this.cursorHlc = null;
    this.lastPushedHlc = null;

    if (clean !== prevSyncKey || options?.forceReset) {
      this.tasks = [];
      this.leftListIds = [];
      this.entitlementPlan = 'free';
      this.lastSyncErrorCode = null;
      this.seedDefaults('000000000000000:00000:init');
    } else {
      this.consolidateWorkspaceLists();
    }

    this.persist();
    return clean;
  }

  async pairWithSyncKey(
    nextSyncKey: string,
    fetchImpl: typeof fetch = fetch,
    options?: { replaceOldestDevice?: boolean },
  ): Promise<{ synced: boolean; pulledTasks: number; cleanKey: string }> {
    const snapshot = {
      syncKey: this.syncKey,
      cursorHlc: this.cursorHlc,
      lastPushedHlc: this.lastPushedHlc,
      lists: structuredClone(this.lists),
      tasks: structuredClone(this.tasks),
      leftListIds: [...this.leftListIds],
      entitlementPlan: this.entitlementPlan,
      lastSyncErrorCode: this.lastSyncErrorCode,
      preferences: structuredClone(this.preferences),
    };
    const cleanKey = this.setSyncKey(nextSyncKey, { forceReset: true });
    try {
      const res = await this.syncWithServer(fetchImpl, options ?? { replaceOldestDevice: true });
      if (!res.synced) {
        const failedErrorCode = this.lastSyncErrorCode ?? 'PAIR_SYNC_FAILED';
        this.syncKey = snapshot.syncKey;
        this.cursorHlc = snapshot.cursorHlc;
        this.lastPushedHlc = snapshot.lastPushedHlc;
        this.lists = snapshot.lists;
        this.tasks = snapshot.tasks;
        this.leftListIds = snapshot.leftListIds;
        this.entitlementPlan = snapshot.entitlementPlan;
        this.lastSyncErrorCode = failedErrorCode;
        this.preferences = snapshot.preferences;
        this.persist();
      }
      return { ...res, cleanKey };
    } catch {
      this.syncKey = snapshot.syncKey;
      this.cursorHlc = snapshot.cursorHlc;
      this.lastPushedHlc = snapshot.lastPushedHlc;
      this.lists = snapshot.lists;
      this.tasks = snapshot.tasks;
      this.leftListIds = snapshot.leftListIds;
      this.entitlementPlan = snapshot.entitlementPlan;
      this.lastSyncErrorCode = 'NETWORK_ERROR';
      this.preferences = snapshot.preferences;
      this.persist();
      return { synced: false, pulledTasks: 0, cleanKey };
    }
  }

  applyServerSync(response: {
    serverLists?: TaskList[];
    serverTasks: TaskItem[];
    revokedListIds?: string[];
    cursorHlc: HlcTimestamp | null;
  }): { pulledLists: number; pulledTasks: number; revokedLists: number } {
    let pulledLists = 0;
    let pulledTasks = 0;

    for (const incomingList of response.serverLists ?? []) {
      this.clock.receive(incomingList.hlc);
      const index = this.lists.findIndex((l) => l.id === incomingList.id);
      if (index >= 0) {
        const prevLocalPos = this.lists[index].position;
        const wasForeign = this.isForeignJoinedList(this.lists[index]);
        const merged = mergeListLww(this.lists[index], incomingList);
        if (wasForeign && typeof prevLocalPos === 'number') {
          merged.position = prevLocalPos;
        }
        this.lists[index] = merged;
      } else {
        this.lists.push(incomingList);
      }
      pulledLists += 1;
    }

    for (const incomingTask of response.serverTasks) {
      this.clock.receive(incomingTask.hlc);
      const index = this.tasks.findIndex((item) => item.id === incomingTask.id);
      if (index >= 0) {
        this.tasks[index] = mergeTaskLww(this.tasks[index], incomingTask);
      } else {
        this.tasks.unshift(incomingTask);
      }
      pulledTasks += 1;
    }

    let revokedLists = 0;
    for (const revokedId of response.revokedListIds ?? []) {
      if (this.isSystemTasksList(revokedId)) continue;
      if (this.lists.some((l) => l.id === revokedId)) {
        this.lists = this.lists.filter((l) => l.id !== revokedId);
        this.tasks = this.tasks.filter((t) => t.listId !== revokedId);
        revokedLists += 1;
      }
    }

    if (response.cursorHlc) {
      this.cursorHlc = response.cursorHlc;
    }

    this.consolidateWorkspaceLists();
    this.persist(true);
    return { pulledLists, pulledTasks, revokedLists };
  }

  async syncWithServer(
    fetchFn: typeof fetch = globalThis.fetch,
    options?: { replaceOldestDevice?: boolean },
  ): Promise<{ synced: boolean; pulledLists: number; pulledTasks: number; revokedLists: number }> {
    if (!this.preferences.syncEnabled) {
      return { synced: false, pulledLists: 0, pulledTasks: 0, revokedLists: 0 };
    }

    const allInviteTokens: Record<string, string> = {};
    for (const list of this.lists) {
      const token =
        list.accessRole === 'viewer'
          ? (list.readonlyInviteToken ?? list.inviteToken)
          : (list.inviteToken ?? list.readonlyInviteToken);
      if (token) {
        allInviteTokens[list.id] = token;
      }
    }

    const sendFullSnapshot = this.cursorHlc === null || this.lastPushedHlc === null;
    const pushedThreshold = this.lastPushedHlc;
    const clientLists = (
      sendFullSnapshot
        ? this.lists
        : this.lists.filter((l) => compareHlc(l.hlc, pushedThreshold!) > 0)
    ).map((l) => ({ ...l }));
    const clientTasks = (
      sendFullSnapshot
        ? this.tasks
        : this.tasks.filter((t) => compareHlc(t.hlc, pushedThreshold!) > 0)
    ).map((t) => ({ ...t }));
    const sentHlcs: HlcTimestamp[] = [
      ...clientLists.map((l) => l.hlc),
      ...clientTasks.map((t) => t.hlc),
    ];
    const pendingLeaveListIds = [...this.leftListIds];

    const SYNC_LIST_BATCH_SIZE = 500;
    const SYNC_TASK_BATCH_SIZE = 1500;
    const SYNC_MAX_LIST_IDS_PER_BATCH = 1000;
    const SYNC_LEAVE_BATCH_SIZE = 500;

    const listChunks: TaskList[][] = [];
    for (let i = 0; i < clientLists.length; i += SYNC_LIST_BATCH_SIZE) {
      listChunks.push(clientLists.slice(i, i + SYNC_LIST_BATCH_SIZE));
    }

    const taskChunks: TaskItem[][] = [];
    let currentTaskChunk: TaskItem[] = [];
    let currentTaskListIds = new Set<string>();
    for (const task of clientTasks) {
      const addsNewListId = !currentTaskListIds.has(task.listId);
      if (
        currentTaskChunk.length >= SYNC_TASK_BATCH_SIZE ||
        (addsNewListId && currentTaskListIds.size >= SYNC_MAX_LIST_IDS_PER_BATCH)
      ) {
        taskChunks.push(currentTaskChunk);
        currentTaskChunk = [];
        currentTaskListIds = new Set<string>();
      }
      currentTaskChunk.push(task);
      currentTaskListIds.add(task.listId);
    }
    if (currentTaskChunk.length > 0) {
      taskChunks.push(currentTaskChunk);
    }

    interface SyncBatchPayload {
      lists: TaskList[];
      tasks: TaskItem[];
      listIds: string[];
      listIdSet: Set<string>;
      leaveListIds?: string[];
    }

    const batches: SyncBatchPayload[] = [];
    const pushBatch = (lists: TaskList[], tasks: TaskItem[]): void => {
      const listIdSet = new Set<string>();
      for (const l of lists) listIdSet.add(l.id);
      for (const t of tasks) listIdSet.add(t.listId);
      batches.push({
        lists,
        tasks,
        listIds: Array.from(listIdSet),
        listIdSet,
      });
    };

    if (listChunks.length <= 1 && taskChunks.length >= 1) {
      const combinedLists = listChunks[0] ?? [];
      const firstTasks = taskChunks[0];
      const combinedListIds = new Set<string>();
      for (const l of combinedLists) combinedListIds.add(l.id);
      for (const t of firstTasks) combinedListIds.add(t.listId);
      if (combinedListIds.size <= SYNC_MAX_LIST_IDS_PER_BATCH) {
        pushBatch(combinedLists, firstTasks);
        for (let i = 1; i < taskChunks.length; i += 1) {
          pushBatch([], taskChunks[i]);
        }
      } else {
        if (combinedLists.length > 0) pushBatch(combinedLists, []);
        for (const chunk of taskChunks) {
          pushBatch([], chunk);
        }
      }
    } else {
      for (const chunk of listChunks) {
        pushBatch(chunk, []);
      }
      for (const chunk of taskChunks) {
        pushBatch([], chunk);
      }
    }

    const coveredListIds = new Set<string>();
    for (const batch of batches) {
      for (const id of batch.listIdSet) {
        coveredListIds.add(id);
      }
    }

    const uncoveredListIds = this.lists
      .map((l) => l.id)
      .filter((id) => !coveredListIds.has(id));

    let uncoveredIdx = 0;
    for (const batch of batches) {
      while (
        uncoveredIdx < uncoveredListIds.length &&
        batch.listIds.length < SYNC_MAX_LIST_IDS_PER_BATCH
      ) {
        const nextId = uncoveredListIds[uncoveredIdx];
        uncoveredIdx += 1;
        if (!batch.listIdSet.has(nextId)) {
          batch.listIdSet.add(nextId);
          batch.listIds.push(nextId);
        }
      }
    }
    while (uncoveredIdx < uncoveredListIds.length) {
      const slice = uncoveredListIds.slice(uncoveredIdx, uncoveredIdx + SYNC_MAX_LIST_IDS_PER_BATCH);
      uncoveredIdx += slice.length;
      batches.push({
        lists: [],
        tasks: [],
        listIds: slice,
        listIdSet: new Set(slice),
      });
    }

    if (batches.length === 0) {
      batches.push({ lists: [], tasks: [], listIds: [], listIdSet: new Set() });
    }

    if (pendingLeaveListIds.length > 0) {
      const leaveChunks: string[][] = [];
      for (let i = 0; i < pendingLeaveListIds.length; i += SYNC_LEAVE_BATCH_SIZE) {
        leaveChunks.push(pendingLeaveListIds.slice(i, i + SYNC_LEAVE_BATCH_SIZE));
      }
      while (batches.length < leaveChunks.length) {
        batches.push({ lists: [], tasks: [], listIds: [], listIdSet: new Set() });
      }
      const offset = batches.length - leaveChunks.length;
      for (let i = 0; i < leaveChunks.length; i += 1) {
        batches[offset + i].leaveListIds = leaveChunks[i];
      }
    }

    const initialSinceHlc = sendFullSnapshot ? null : this.cursorHlc;
    const requestSyncKey = this.syncKey;
    try {
      const mergedServerListsById = new Map<string, TaskList>();
      const mergedServerTasksById = new Map<string, TaskItem>();
      const mergedRevokedListIds = new Set<string>();
      let finalCursorHlc: HlcTimestamp | null = this.cursorHlc;
      let latestPlan: StoreEntitlementPlan | undefined;

      for (let idx = 0; idx < batches.length; idx += 1) {
        const batch = batches[idx];
        const isLastBatch = idx === batches.length - 1;
        const shouldPullOnBatch = isLastBatch || !requestSyncKey?.trim();
        const batchInviteTokens: Record<string, string> = {};
        for (const listId of batch.listIds) {
          const token = allInviteTokens[listId];
          if (token) {
            batchInviteTokens[listId] = token;
          }
        }
        const response = await fetchFn(`${this.serverUrl}/api/v1/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: this.userId,
            syncKey: requestSyncKey,
            clientId: this.clientId,
            inviteTokens: batchInviteTokens,
            listIds: batch.listIds,
            clientLists: batch.lists,
            clientTasks: batch.tasks,
            sinceHlc: shouldPullOnBatch ? initialSinceHlc : '999999999999999:99999:zzzz',
            replaceOldestDevice: options?.replaceOldestDevice ?? true,
            ...(batch.leaveListIds && batch.leaveListIds.length > 0
              ? { leaveListIds: batch.leaveListIds }
              : {}),
          }),
        });
        if (!response.ok) {
          try {
            const errBody = (await response.json()) as { error?: string };
            this.lastSyncErrorCode =
              typeof errBody.error === 'string' && errBody.error.trim()
                ? errBody.error
                : `HTTP_${response.status}`;
          } catch {
            this.lastSyncErrorCode = `HTTP_${response.status}`;
          }
          return { synced: false, pulledLists: 0, pulledTasks: 0, revokedLists: 0 };
        }
        const batchData = (await response.json()) as {
          serverLists?: TaskList[];
          serverTasks: TaskItem[];
          revokedListIds?: string[];
          cursorHlc: HlcTimestamp | null;
          plan?: StoreEntitlementPlan;
        };
        if (this.syncKey !== requestSyncKey) {
          return { synced: false, pulledLists: 0, pulledTasks: 0, revokedLists: 0 };
        }
        for (const list of batchData.serverLists ?? []) {
          const existing = mergedServerListsById.get(list.id);
          mergedServerListsById.set(list.id, existing ? mergeListLww(existing, list) : list);
        }
        for (const task of batchData.serverTasks ?? []) {
          const existing = mergedServerTasksById.get(task.id);
          mergedServerTasksById.set(task.id, existing ? mergeTaskLww(existing, task) : task);
        }
        for (const revokedId of batchData.revokedListIds ?? []) {
          mergedRevokedListIds.add(revokedId);
        }
        if (
          shouldPullOnBatch &&
          batchData.cursorHlc &&
          (!finalCursorHlc || compareHlc(batchData.cursorHlc, finalCursorHlc) > 0)
        ) {
          finalCursorHlc = batchData.cursorHlc;
        }
        if (batchData.plan) {
          latestPlan = batchData.plan;
        }
      }

      const data = {
        serverLists: Array.from(mergedServerListsById.values()),
        serverTasks: Array.from(mergedServerTasksById.values()),
        revokedListIds: Array.from(mergedRevokedListIds),
        cursorHlc: finalCursorHlc,
        plan: latestPlan,
      };
      this.lastSyncErrorCode = null;
      if (data.plan === 'free' || data.plan === 'pro_yearly' || data.plan === 'pro_lifetime') {
        this.entitlementPlan = data.plan;
      }
      if (pendingLeaveListIds.length > 0) {
        const sentSet = new Set(pendingLeaveListIds);
        this.leftListIds = this.leftListIds.filter((id) => !sentSet.has(id));
      }
      const applied = this.applyServerSync(data);
      let maxPushed = this.lastPushedHlc;
      for (const candidate of sentHlcs) {
        if (!maxPushed || compareHlc(candidate, maxPushed) > 0) {
          maxPushed = candidate;
        }
      }
      if (!maxPushed && data.cursorHlc && sentHlcs.length === 0) {
        maxPushed = '000000000000000:00000:init';
      }
      this.lastPushedHlc = maxPushed;
      return { synced: true, ...applied };
    } catch {
      this.lastSyncErrorCode = 'NETWORK_ERROR';
      return { synced: false, pulledLists: 0, pulledTasks: 0, revokedLists: 0 };
    }
  }

  async deleteCloudAndResetLocal(
    fetchFn: typeof fetch = globalThis.fetch,
    options?: { forceLocalResetOnError?: boolean },
  ): Promise<boolean> {
    let remoteDeleted = false;
    try {
      const response = await fetchFn(`${this.serverUrl}/api/v1/sync`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: this.userId,
          syncKey: this.syncKey,
        }),
      });
      remoteDeleted = response.ok;
    } catch {
      remoteDeleted = false;
    }

    if (!remoteDeleted && this.preferences.syncEnabled && !options?.forceLocalResetOnError) {
      this.lastSyncErrorCode = 'DELETE_REMOTE_FAILED';
      return false;
    }

    this.userId = createId('usr');
    this.syncKey = generateSyncKey();
    this.cursorHlc = null;
    this.lastPushedHlc = null;
    this.entitlementPlan = 'free';
    this.leftListIds = [];
    this.lastSyncErrorCode = null;
    this.tasks = [];
    this.seedDefaults();
    this.persist(true);
    return remoteDeleted;
  }

  async joinSharedListByToken(
    inviteToken: string,
    fetchFn: typeof fetch = globalThis.fetch,
  ): Promise<TaskList> {
    const cleanToken = extractInviteTokenFromInput(inviteToken);
    if (!cleanToken) {
      throw new Error('Invite token must not be empty');
    }

    const response = await fetchFn(
      `${this.serverUrl}/api/v1/invites/${encodeURIComponent(cleanToken)}/join`,
      { method: 'POST' },
    );
    if (!response.ok) {
      throw new Error(`Failed to join shared list (${response.status})`);
    }
    const data = (await response.json()) as { list: TaskList; accessRole?: ListAccessRole };
    const resolvedRole: ListAccessRole =
      data.accessRole ??
      data.list.accessRole ??
      (cleanToken.startsWith('inv-ro-') ? 'viewer' : 'editor');
    const joined: TaskList = {
      ...data.list,
      accessRole: resolvedRole,
      ...(resolvedRole === 'viewer'
        ? { readonlyInviteToken: cleanToken, inviteToken: cleanToken }
        : { inviteToken: cleanToken }),
    };

    this.leftListIds = this.leftListIds.filter((id) => id !== joined.id);
    const index = this.lists.findIndex((l) => l.id === joined.id);
    if (index >= 0) {
      this.lists[index] = mergeListLww(this.lists[index], joined);
    } else {
      this.lists.push(joined);
    }
    this.cursorHlc = null;
    this.lastPushedHlc = null;
    this.persist(true);

    await this.syncWithServer(fetchFn);
    return joined;
  }

  dismissQuickAddSuggestion(listId: string, title: string): void {
    const cleanListId = listId.trim();
    const normTitle = normalizeSearchText(title);
    if (!cleanListId || !normTitle) return;
    const key = `${cleanListId}::${normTitle}`;
    const existing = Array.isArray(this.preferences.dismissedSuggestions)
      ? this.preferences.dismissedSuggestions.filter((entry) => entry !== key)
      : [];
    const next = [key, ...existing].slice(0, 2000);
    this.preferences = {
      ...this.preferences,
      dismissedSuggestions: next,
    };
    this.persist(true);
  }

  getDismissedSuggestionTitles(listId: string): Set<string> {
    const cleanListId = listId.trim();
    const out = new Set<string>();
    if (!cleanListId) return out;
    const prefix = `${cleanListId}::`;
    for (const entry of this.preferences.dismissedSuggestions ?? []) {
      if (typeof entry === 'string' && entry.startsWith(prefix)) {
        const title = entry.slice(prefix.length);
        if (title) out.add(title);
      }
    }
    return out;
  }

  getRealtimeTopics(): string[] {
    if (!this.preferences.syncEnabled) {
      return [];
    }
    const wsTopic = deriveSyncTopic('ws', this.syncKey);
    const invTopics = new Set<string>();

    for (const list of this.lists) {
      if (!list.shared || list.deletedAt !== null) continue;
      if (list.inviteToken) {
        const invTopic = deriveSyncTopic('inv', list.inviteToken);
        if (invTopic) invTopics.add(invTopic);
      }
      if (list.readonlyInviteToken) {
        const roTopic = deriveSyncTopic('inv', list.readonlyInviteToken);
        if (roTopic) invTopics.add(roTopic);
      }
    }
    const maxInvTopics = wsTopic ? 63 : 64;
    const cappedInv = Array.from(invTopics).sort().slice(0, maxInvTopics);
    return (wsTopic ? [wsTopic, ...cappedInv] : cappedInv).sort();
  }

  getRealtimeEventsUrl(): string | null {
    const topics = this.getRealtimeTopics();
    if (topics.length === 0) return null;
    const params = new URLSearchParams({
      topics: topics.join(','),
      client: this.clientId,
    });
    return `${this.serverUrl}/api/v1/events?${params.toString()}`;
  }
}

export interface EventSourceLike {
  readonly readyState: number;
  addEventListener(type: string, listener: () => void): void;
  close(): void;
}

export interface RealtimeSyncBridgeOptions {
  onSyncSignal: () => void;
  createEventSource?: (url: string) => EventSourceLike;
  scheduleTimer?: (cb: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  cancelTimer?: (handle: ReturnType<typeof setTimeout>) => void;
}

/**
 * Manages the SSE wakeup stream with automatic exponential backoff reconnect
 * (including Safari/WKWebView CLOSED readyState=2 recovery) and background pause.
 */
export class RealtimeSyncBridge {
  private readonly onSyncSignal: () => void;
  private readonly createEventSource: (url: string) => EventSourceLike;
  private readonly scheduleTimer: (cb: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  private readonly cancelTimer: (handle: ReturnType<typeof setTimeout>) => void;

  private source: EventSourceLike | null = null;
  private currentUrl: string | null = null;
  private desiredUrl: string | null = null;
  private active = false;
  private connected = false;
  private hasOpenedOnce = false;
  private needsCatchupOnOpen = false;
  private retryDelayMs = 1500;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(options: RealtimeSyncBridgeOptions) {
    this.onSyncSignal = options.onSyncSignal;
    this.createEventSource =
      options.createEventSource ??
      ((url: string) => new EventSource(url) as unknown as EventSourceLike);
    this.scheduleTimer = options.scheduleTimer ?? ((cb, ms) => globalThis.setTimeout(cb, ms));
    this.cancelTimer = options.cancelTimer ?? ((handle) => globalThis.clearTimeout(handle));
  }

  isConnected(): boolean {
    return this.connected;
  }

  update(params: { url: string | null; active: boolean }): void {
    if (this.disposed) return;
    const nextUrl = params.url;
    const nextActive = params.active && Boolean(nextUrl);

    if (!nextActive) {
      this.desiredUrl = nextUrl;
      this.active = false;
      this.closeSource(false);
      return;
    }

    const urlChanged = nextUrl !== this.currentUrl;
    const wasInactive = !this.active;
    this.desiredUrl = nextUrl;
    this.active = true;

    if (!this.source || urlChanged || wasInactive) {
      this.closeSource(true);
      this.retryDelayMs = 1500;
      this.openSource();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.active = false;
    this.closeSource(false);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      this.cancelTimer(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private closeSource(preserveCatchupFlag: boolean): void {
    this.clearReconnectTimer();
    if (this.source) {
      try {
        this.source.close();
      } catch {
        // Ignore close errors during teardown
      }
      this.source = null;
    }
    this.currentUrl = null;
    this.connected = false;
    if (!preserveCatchupFlag && this.hasOpenedOnce) {
      this.needsCatchupOnOpen = true;
    }
  }

  private openSource(): void {
    if (this.disposed || !this.active || !this.desiredUrl) return;

    this.clearReconnectTimer();
    const targetUrl = this.desiredUrl;
    this.currentUrl = targetUrl;

    let src: EventSourceLike;
    try {
      src = this.createEventSource(targetUrl);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.source = src;

    src.addEventListener('open', () => {
      if (this.source !== src || this.disposed) return;
      this.connected = true;
      this.retryDelayMs = 1500;
      const shouldCatchup = this.hasOpenedOnce && this.needsCatchupOnOpen;
      this.hasOpenedOnce = true;
      this.needsCatchupOnOpen = false;
      if (shouldCatchup) {
        this.onSyncSignal();
      }
    });

    src.addEventListener('sync', () => {
      if (this.source !== src || this.disposed) return;
      this.onSyncSignal();
    });

    src.addEventListener('error', () => {
      if (this.source !== src || this.disposed) return;
      this.connected = false;
      this.needsCatchupOnOpen = true;
      // Close explicitly so Safari/WKWebView (readyState=2 CLOSED) and stalled streams use deterministic backoff.
      try {
        src.close();
      } catch {
        // Ignore close error
      }
      this.source = null;
      this.currentUrl = null;
      if (this.active) {
        this.scheduleReconnect();
      }
    });
  }

  private scheduleReconnect(): void {
    if (this.disposed || !this.active || this.reconnectTimer !== null) return;
    const delay = this.retryDelayMs;
    this.retryDelayMs = Math.min(15_000, this.retryDelayMs * 2);
    this.reconnectTimer = this.scheduleTimer(() => {
      this.reconnectTimer = null;
      this.openSource();
    }, delay);
  }
}
