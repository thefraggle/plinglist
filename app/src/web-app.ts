import {
  computeNextDueDate,
  computeSnoozedReminderIso,
  extractHashtags,
  extractInlineAssignee,
  extractInlineDueDate,
  extractInlineListMatch,
  extractInlineSchedule,
  filterPlannedTasks,
  filterTasksByFolderFocus,
  filterTasksByQuery,
  findTaskSearchMatchContext,
  formatCompletedRelativeLabel,
  formatRecurrencePattern,
  formatTasksAsMarkdownChecklist,
  getAllOpenTasks,
  getAssignedTasks,
  getDueReminderTasks,
  getListTasks,
  getMyDaySuggestions,
  getMyDayTasks,
  summarizeMyDaySuggestions,
  getPlannedTasks,
  getQuickAddSuggestions,
  getStarredTasks,
  isRecentlyCompletedTask,
  isTaskOverdue,
  normalizeFolderFocusFilter,
  normalizeSearchText,
  parseFolderFocusFilter,
  parseMultilineTaskLines,
  parseQuickActionDeepLink,
  parseRecurrencePattern,
  resolveQuickAddTargetListId,
  sortTasksForView,
  splitVisibleTasksForList,
  type PlannedFilterId,
  type QuickActionDeepLink,
  type QuickAddSuggestion,
  type RecurrencePattern,
  type RecurrenceUnit,
  type SmartViewId,
  type TaskItem,
  type TaskList,
  type TaskSortMode,
} from '../../packages/core/src/index.ts';
import { CC0_CHIME_NOTES, CHIME_MASTER_GAIN } from './audio.ts';
import {
  APP_VERSION,
  APTABASE_APP_KEY,
  APTABASE_HOST,
  ANDROID_PLAY_STORE_URL,
  WINDOWS_STORE_URL,
  detectNativeOsInfo,
  extractInviteTokenFromInput,
  extractSyncKeyFromInput,
  getShareBaseOrigin,
  getStoreRateUrl,
  isNativeShellOrigin,
  isOfficialCloudOrigin,
} from './config.ts';
import {
  LOCALE_META,
  ensureLocaleLoaded,
  normalizeSupportedLocale,
  resolvePreferredLocale,
  t,
  type SupportedLocale,
  type TranslationKey,
} from './i18n.ts';
import {
  PlinglistStore,
  RealtimeSyncBridge,
  SharedListLimitError,
  getLocalIsoDate,
  normalizeThemePreference,
  type PlinglistTheme,
} from './store.ts';

let audioContext: AudioContext | null = null;
let brandPlingBuffer: AudioBuffer | null = null;
let brandPlingLoaded = false;
let supportsDisplayTransition: boolean | undefined;
let recentlyCompletedTimer: number | null = null;

function canTransitionDisplay(): boolean {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  supportsDisplayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return supportsDisplayTransition;
}

function supportsTopLayerExit(): boolean {
  return Boolean(window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay());
}

async function closeTopLayer(dialog: HTMLDialogElement): Promise<void> {
  if (!dialog.open) return;
  if (!supportsTopLayerExit()) {
    dialog.setAttribute('data-closing', '');
    const animations = dialog.getAnimations({ subtree: true });
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((resolve) => setTimeout(resolve, 400)),
      ]);
    }
    if (!dialog.hasAttribute('data-closing')) return;
    dialog.removeAttribute('data-closing');
  }
  dialog.close();
}

function wireDialogLightDismiss(dialog: HTMLDialogElement): void {
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    void closeTopLayer(dialog);
  });

  if (!('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) {
        void closeTopLayer(dialog);
      }
    });
  }
}

async function ensureBrandPlingLoaded(ctx: AudioContext): Promise<AudioBuffer | null> {
  if (brandPlingLoaded) return brandPlingBuffer;
  brandPlingLoaded = true;
  try {
    const response = await fetch('./audio/pling.wav');
    const contentType = response.headers.get('content-type') ?? '';
    if (!response.ok || contentType.includes('text/html')) {
      return null;
    }
    const bytes = await response.arrayBuffer();
    brandPlingBuffer = await ctx.decodeAudioData(bytes);
    return brandPlingBuffer;
  } catch {
    return null;
  }
}

function playSynthChime(ctx: AudioContext): void {
  let startTime = ctx.currentTime;
  for (const note of CC0_CHIME_NOTES) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(note.frequencyHz, startTime);
    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.exponentialRampToValueAtTime(note.gain, startTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + note.durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + note.durationMs / 1000);
    startTime += 0.055;
  }
}

function playBufferChime(ctx: AudioContext, buffer: AudioBuffer): void {
  const source = ctx.createBufferSource();
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(CHIME_MASTER_GAIN, ctx.currentTime);
  source.buffer = buffer;
  source.connect(gain);
  gain.connect(ctx.destination);
  source.start();
}

function playPlingChime(): void {
  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  if (!audioContext) {
    audioContext = new AudioCtx();
  }
  if (audioContext.state === 'suspended') {
    void audioContext.resume();
  }
  const ctx = audioContext;

  if (brandPlingBuffer) {
    playBufferChime(ctx, brandPlingBuffer);
    return;
  }

  if (!brandPlingLoaded) {
    void ensureBrandPlingLoaded(ctx).then((buffer) => {
      if (buffer) {
        playBufferChime(ctx, buffer);
      } else {
        playSynthChime(ctx);
      }
    });
    return;
  }

  playSynthChime(ctx);
}

function buildSampleWunderlistJson(locale: SupportedLocale): string {
  const meta = LOCALE_META[locale] ?? LOCALE_META.en;
  return JSON.stringify(
    {
      data: {
        lists: [{ id: 501, title: meta.defaultGroceriesTitle }],
        tasks: [
          {
            id: 9001,
            list_id: 501,
            title: t(locale, 'starter.plingTitle'),
            starred: true,
            due_date: getLocalIsoDate(),
            recurrence_type: 'week',
          },
          {
            id: 9002,
            list_id: 501,
            title: t(locale, 'starter.infoTitle'),
            starred: false,
          },
        ],
        subtasks: [
          { id: 1, task_id: 9001, title: t(locale, 'task.steps'), completed: false },
        ],
        notes: [{ task_id: 9001, content: t(locale, 'starter.infoNote') }],
      },
    },
    null,
    2,
  );
}

function initApp(initialLocale: SupportedLocale): void {
  const isMacNative = isNativeShellOrigin() && detectNativeOsInfo().osName === 'macOS';
  if (isMacNative) {
    document.documentElement.classList.add('is-mac-native');
  }
  let scheduleBackgroundSync = (): void => {};
  let syncRealtimeSubscription = (): void => {};
  let nativeAppActive = true;
  let nativeInBackground = false;
  let lastNativeBackPressAt = 0;
  let lastRenderedOpenTasks: TaskItem[] = [];
  let lastRenderedCompletedTasks: TaskItem[] = [];
  let realtimeReady = false;
  let lastSyncAttemptAt = 0;
  const startupParams = new URLSearchParams(window.location.search);
  const hadPersistedWorkspace = Boolean(window.localStorage.getItem('plinglist.local.v1'));
  const hasStartupDeepLink =
    startupParams.has('pair') || startupParams.has('join') || startupParams.has('key');
  const store = new PlinglistStore({
    storage: window.localStorage,
    locale: initialLocale,
    onLocalMutation: () => scheduleBackgroundSync(),
  });
  if (!hadPersistedWorkspace && !hasStartupDeepLink && store.tasks.length === 0) {
    const todayIso = getLocalIsoDate();
    const defaultTasksId = store.getDefaultTasksListId();
    // Insert #2 first because addNewTasksOnTop places newer items at the top.
    store.addTask({
      listId: defaultTasksId,
      title: t(store.locale, 'starter.infoTitle'),
      note: t(store.locale, 'starter.infoNote'),
      myDayDate: todayIso,
    });
    store.addTask({
      listId: defaultTasksId,
      title: t(store.locale, 'starter.plingTitle'),
      myDayDate: todayIso,
    });
  }

  const VALID_VIEWS: ReadonlySet<SmartViewId> = new Set([
    'my-day',
    'starred',
    'planned',
    'all',
    'tasks',
    'assigned',
    'lists',
    'trash',
  ]);
  const initialViewParam = startupParams.get('view') as SmartViewId | null;
  let activeView: SmartViewId =
    initialViewParam && VALID_VIEWS.has(initialViewParam) ? initialViewParam : 'my-day';
  let activePlannedFilter: PlannedFilterId = 'all';
  let activeSortMode: TaskSortMode = 'default';
  let quickAddSelectedListId: string | null = null;
  let selectionMode = false;
  let suppressNextClickUntil = 0;
  const selectedTaskIds = new Set<string>();
  let visibleSelectableTaskIds: string[] = [];
  let draggedTaskId: string | null = null;
  let draggedListId: string | null = null;
  let newListFolderOpen = false;
  let editingFolderName: string | null = null;
  let lastScheduledNotificationsSig = '';
  const initialListParam = startupParams.get('list')?.trim();
  let activeListId =
    initialListParam && store.getActiveLists().some((l) => l.id === initialListParam)
      ? initialListParam
      : store.getDefaultTasksListId();
  let searchQuery = startupParams.get('q') ?? '';
  let searchExpanded = Boolean(searchQuery.trim());
  let quickAddStarred = false;
  let quickAddSuggestionsOpen = false;
  let quickAddSuggestionIndex = -1;
  let currentQuickAddSuggestions: QuickAddSuggestion[] = [];
  let editingTaskId: string | null = null;
  let hasSyncedOnce = false;
  let syncInFlight = false;
  let syncQueued = false;
  let deviceLimitNotified = false;
  let shareLimitNotified = false;
  let storageErrorNotified = false;
  let syncDebounceTimer: number | undefined;
  let sidebarTouchScrolling = false;
  let deferredSidebarListsRender = false;

  const sidebarScrollBodyEl = document.querySelector<HTMLElement>('.sidebar-scroll-body');
  if (sidebarScrollBodyEl) {
    sidebarScrollBodyEl.addEventListener(
      'touchstart',
      () => {
        sidebarTouchScrolling = true;
      },
      { passive: true },
    );
    const endSidebarTouchScroll = (): void => {
      sidebarTouchScrolling = false;
      if (deferredSidebarListsRender) {
        deferredSidebarListsRender = false;
        render();
      }
    };
    sidebarScrollBodyEl.addEventListener('touchend', endSidebarTouchScroll, { passive: true });
    sidebarScrollBodyEl.addEventListener('touchcancel', endSidebarTouchScroll, { passive: true });
  }
  let searchDebounceTimer: number | undefined;
  let lastAppliedLocale: string | null = null;
  let lastDrawerTrigger: HTMLElement | null = null;

  const sidebar = document.getElementById('appSidebar') as HTMLElement;
  const sidebarBackdrop = document.getElementById('sidebarBackdrop') as HTMLElement;
  const openSidebarBtn = document.getElementById('openSidebarBtn') as HTMLButtonElement;
  const mobileListsBtn = document.getElementById('mobileListsBtn') as HTMLButtonElement | null;
  const mainViewEl = document.querySelector<HTMLElement>('.main-view');
  const mobileBarEl = document.querySelector<HTMLElement>('.mobile-tab-bar');
  const searchRowEl = document.getElementById('searchRow') as HTMLElement | null;
  const toggleSearchBtn = document.getElementById('toggleSearchBtn') as HTMLButtonElement | null;
  const searchInput = document.getElementById('taskSearchInput') as HTMLInputElement | null;
  const clearSearchBtn = document.getElementById('clearSearchBtn') as HTMLButtonElement | null;
  const emptySearchRescueRow = document.getElementById('emptySearchRescueRow') as HTMLElement | null;
  const createFromSearchBtn = document.getElementById('createFromSearchBtn') as HTMLButtonElement | null;
  if (searchInput && searchQuery) {
    searchInput.value = searchQuery;
  }

  function syncUrlState(): void {
    const params = new URLSearchParams(window.location.search);
    if (activeView === 'my-day') {
      params.delete('view');
    } else {
      params.set('view', activeView);
    }
    if (activeView === 'lists' && activeListId) {
      params.set('list', activeListId);
    } else {
      params.delete('list');
    }
    const cleanQ = searchQuery.trim();
    if (cleanQ) {
      params.set('q', cleanQ);
    } else {
      params.delete('q');
    }
    const queryStr = params.toString();
    const nextUrl = `${window.location.pathname}${queryStr ? `?${queryStr}` : ''}${window.location.hash}`;
    if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== nextUrl) {
      window.history.replaceState({}, '', nextUrl);
    }
  }

  const PAIR_PROMPT_ELIGIBLE_KEY = 'plinglist.pair_prompt.eligible';
  const PAIR_PROMPT_DISMISSED_KEY = 'plinglist.pair_prompt.dismissed';
  let pairPromptEligibleMem = false;
  let pairPromptDismissedMem = false;

  function readFlag(key: string, memFallback: boolean): boolean {
    try {
      const val = window.localStorage?.getItem(key);
      if (val === '1') return true;
      if (val === '0') return false;
    } catch {
      // Ignore storage access restrictions
    }
    return memFallback;
  }

  function writeFlag(key: string, value: boolean): void {
    try {
      window.localStorage?.setItem(key, value ? '1' : '0');
    } catch {
      // Ignore storage access restrictions
    }
  }

  function isPairPromptEligible(): boolean {
    return readFlag(PAIR_PROMPT_ELIGIBLE_KEY, pairPromptEligibleMem);
  }

  function isPairPromptDismissed(): boolean {
    return readFlag(PAIR_PROMPT_DISMISSED_KEY, pairPromptDismissedMem);
  }

  function markPairPromptEligible(): void {
    pairPromptEligibleMem = true;
    writeFlag(PAIR_PROMPT_ELIGIBLE_KEY, true);
  }

  function dismissPairPrompt(): void {
    pairPromptDismissedMem = true;
    writeFlag(PAIR_PROMPT_DISMISSED_KEY, true);
  }

  function syncMobileListsTabCurrent(): void {
    mobileListsBtn?.setAttribute(
      'aria-current',
      sidebar.classList.contains('is-open') ||
        activeView === 'lists' ||
        activeView === 'tasks' ||
        activeView === 'all' ||
        activeView === 'assigned' ||
        activeView === 'trash'
        ? 'page'
        : 'false',
    );
  }

  function openMobileDrawer(trigger: HTMLElement = openSidebarBtn): void {
    lastDrawerTrigger = trigger;
    sidebar.classList.add('is-open');
    sidebar.setAttribute('role', 'dialog');
    sidebar.setAttribute('aria-modal', 'true');
    sidebarBackdrop.hidden = false;
    if (mainViewEl) mainViewEl.inert = true;
    if (mobileBarEl) mobileBarEl.inert = true;
    openSidebarBtn.setAttribute('aria-expanded', 'true');
    mobileListsBtn?.setAttribute('aria-expanded', 'true');
    syncMobileListsTabCurrent();
    document.getElementById('closeSidebarBtn')?.focus();
  }

  function closeMobileDrawer(): void {
    const wasOpen = sidebar.classList.contains('is-open');
    sidebar.classList.remove('is-open');
    sidebar.removeAttribute('role');
    sidebar.removeAttribute('aria-modal');
    sidebarBackdrop.hidden = true;
    if (mainViewEl) mainViewEl.inert = false;
    if (mobileBarEl) mobileBarEl.inert = false;
    openSidebarBtn.setAttribute('aria-expanded', 'false');
    mobileListsBtn?.setAttribute('aria-expanded', 'false');
    syncMobileListsTabCurrent();
    if (wasOpen) {
      lastDrawerTrigger?.focus();
    }
    lastDrawerTrigger = null;
  }

  openSidebarBtn.addEventListener('click', () => openMobileDrawer(openSidebarBtn));
  document.getElementById('closeSidebarBtn')?.addEventListener('click', closeMobileDrawer);
  mobileListsBtn?.addEventListener('click', () => {
    if (sidebar.classList.contains('is-open')) {
      closeMobileDrawer();
    } else {
      openMobileDrawer(mobileListsBtn);
    }
  });
  sidebarBackdrop.addEventListener('click', closeMobileDrawer);
  let drawerSwipeStartX: number | null = null;
  let drawerSwipeStartY: number | null = null;
  const onDrawerTouchStart = (event: TouchEvent): void => {
    if (!sidebar.classList.contains('is-open') || event.touches.length !== 1) return;
    drawerSwipeStartX = event.touches[0].clientX;
    drawerSwipeStartY = event.touches[0].clientY;
  };
  const onDrawerTouchEnd = (event: TouchEvent): void => {
    if (
      drawerSwipeStartX === null ||
      drawerSwipeStartY === null ||
      !sidebar.classList.contains('is-open') ||
      event.changedTouches.length !== 1
    ) {
      drawerSwipeStartX = null;
      drawerSwipeStartY = null;
      return;
    }
    const deltaX = event.changedTouches[0].clientX - drawerSwipeStartX;
    const deltaY = event.changedTouches[0].clientY - drawerSwipeStartY;
    drawerSwipeStartX = null;
    drawerSwipeStartY = null;
    if (deltaX < -45 && Math.abs(deltaX) > Math.abs(deltaY) * 1.4) {
      closeMobileDrawer();
    }
  };
  sidebar.addEventListener('touchstart', onDrawerTouchStart, { passive: true });
  sidebar.addEventListener('touchend', onDrawerTouchEnd, { passive: true });
  sidebarBackdrop.addEventListener('touchstart', onDrawerTouchStart, { passive: true });
  sidebarBackdrop.addEventListener('touchend', onDrawerTouchEnd, { passive: true });
  const hasBlockingModalOpen = (): boolean =>
    Boolean(document.querySelector('dialog[open]:not(.is-docked)'));

  let edgeSwipeStartX: number | null = null;
  let edgeSwipeStartY: number | null = null;
  document.addEventListener(
    'touchstart',
    (event: TouchEvent) => {
      if (
        sidebar.classList.contains('is-open') ||
        window.innerWidth >= 768 ||
        hasBlockingModalOpen() ||
        event.touches.length !== 1
      ) {
        edgeSwipeStartX = null;
        edgeSwipeStartY = null;
        return;
      }
      const startX = event.touches[0].clientX;
      if (startX <= 24) {
        edgeSwipeStartX = startX;
        edgeSwipeStartY = event.touches[0].clientY;
      } else {
        edgeSwipeStartX = null;
        edgeSwipeStartY = null;
      }
    },
    { passive: true },
  );
  document.addEventListener(
    'touchend',
    (event: TouchEvent) => {
      if (
        edgeSwipeStartX === null ||
        edgeSwipeStartY === null ||
        sidebar.classList.contains('is-open') ||
        event.changedTouches.length !== 1
      ) {
        edgeSwipeStartX = null;
        edgeSwipeStartY = null;
        return;
      }
      const deltaX = event.changedTouches[0].clientX - edgeSwipeStartX;
      const deltaY = event.changedTouches[0].clientY - edgeSwipeStartY;
      edgeSwipeStartX = null;
      edgeSwipeStartY = null;
      if (deltaX >= 50 && Math.abs(deltaX) > Math.abs(deltaY) * 1.4) {
        openMobileDrawer(openSidebarBtn);
      }
    },
    { passive: true },
  );
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (sidebar.classList.contains('is-open')) {
      closeMobileDrawer();
      return;
    }
    if (selectionMode && !hasBlockingModalOpen()) {
      selectionMode = false;
      selectedTaskIds.clear();
      render();
    }
  });

  function updateSyncLabels(): void {
    const statusText = !navigator.onLine
      ? t(store.locale, 'sync.offline')
      : store.lastSyncErrorCode
        ? t(store.locale, 'sync.error')
        : hasSyncedOnce
          ? t(store.locale, 'sync.synced')
          : t(store.locale, 'sync.localReady');

    const syncLabel = document.getElementById('syncStatusText');
    if (syncLabel) {
      syncLabel.hidden = navigator.onLine && !store.lastSyncErrorCode;
      syncLabel.textContent = statusText;
    }

    const settingsSyncLabel = document.getElementById('settingsSyncStatusText');
    if (settingsSyncLabel) {
      settingsSyncLabel.textContent = statusText;
    }
  }

  function selectBestViewAfterPairing(): void {
    const activeMyDay = getMyDayTasks(
      store.tasks,
      getLocalIsoDate(),
      store.preferences.autoAddDueTodayToMyDay,
    );
    if (activeView === 'my-day' && activeMyDay.length === 0) {
      const openTasks = store.tasks.filter((task) => task.deletedAt === null && !task.completed);
      if (openTasks.length > 0) {
        const defaultId = store.getDefaultTasksListId();
        if (openTasks.some((task) => task.listId === defaultId)) {
          activeView = 'tasks';
          return;
        }
        const firstCustomWithTasks = store
          .getCustomLists()
          .find((list) => openTasks.some((task) => task.listId === list.id));
        if (firstCustomWithTasks) {
          activeView = 'lists';
          activeListId = firstCustomWithTasks.id;
          return;
        }
      }
    }
    if (!store.getActiveLists().some((l) => l.id === activeListId)) {
      activeListId = store.getDefaultTasksListId();
    }
  }

  async function runSyncNow(): Promise<void> {
    if (!navigator.onLine) return;
    if (syncInFlight) {
      syncQueued = true;
      return;
    }
    syncInFlight = true;
    lastSyncAttemptAt = Date.now();
    try {
      const result = await store.syncWithServer();
      if (result.synced) {
        hasSyncedOnce = true;
        deviceLimitNotified = false;
        shareLimitNotified = false;
        if (result.revokedLists > 0) {
          if (
            activeView === 'lists' &&
            !store.getActiveLists().some((l) => l.id === activeListId)
          ) {
            activeView = 'my-day';
            activeListId = store.getDefaultTasksListId();
          }
          if (
            editingTaskId &&
            !store.tasks.some((task) => task.id === editingTaskId && task.deletedAt === null)
          ) {
            editingTaskId = null;
            void closeTopLayer(taskDialog);
          }
          showToast(t(store.locale, 'toast.shareRevoked'));
        }
        if (result.pulledLists > 0 || result.pulledTasks > 0 || result.revokedLists > 0) {
          render();
        } else {
          updateSyncLabels();
        }
      } else if (store.lastSyncErrorCode === 'DEVICE_LIMIT_REACHED' && !deviceLimitNotified) {
        deviceLimitNotified = true;
        showToast(t(store.locale, 'toast.deviceLimitReached'));
      } else if (store.lastSyncErrorCode === 'SHARED_LIST_LIMIT_REACHED' && !shareLimitNotified) {
        shareLimitNotified = true;
        showToast(t(store.locale, 'toast.shareLimitReached'));
      } else if (store.lastSyncErrorCode) {
        updateSyncLabels();
      }
    } finally {
      syncInFlight = false;
      syncRealtimeSubscription();
      if (syncQueued) {
        syncQueued = false;
        void runSyncNow();
      }
    }
  }

  const realtimeBridge = new RealtimeSyncBridge({
    onSyncSignal: () => {
      void runSyncNow();
    },
  });

  syncRealtimeSubscription = (): void => {
    const active =
      realtimeReady &&
      navigator.onLine !== false &&
      document.visibilityState !== 'hidden' &&
      !nativeInBackground &&
      (isMacNative || nativeAppActive) &&
      store.preferences.syncEnabled;
    realtimeBridge.update({
      url: store.getRealtimeEventsUrl(),
      active,
    });
  };

  scheduleBackgroundSync = (): void => {
    syncRealtimeSubscription();
    window.clearTimeout(syncDebounceTimer);
    syncDebounceTimer = window.setTimeout(() => {
      void runSyncNow();
    }, 350);
  };

  const shareDialog = document.getElementById('shareDialog') as HTMLDialogElement;
  const renameListDialog = document.getElementById('renameListDialog') as HTMLDialogElement;
  const renameFolderDialog = document.getElementById('renameFolderDialog') as HTMLDialogElement | null;
  const taskDialog = document.getElementById('taskDetailDialog') as HTMLDialogElement;
  const importDialog = document.getElementById('importDialog') as HTMLDialogElement;
  const settingsDialog = document.getElementById('settingsDialog') as HTMLDialogElement;
  const helpDialog = document.getElementById('helpDialog') as HTMLDialogElement;
  const legalDialog = document.getElementById('legalDialog') as HTMLDialogElement;
  const confirmDeleteDialog = document.getElementById('confirmDeleteDialog') as HTMLDialogElement;
  [
    shareDialog,
    renameListDialog,
    renameFolderDialog,
    taskDialog,
    importDialog,
    settingsDialog,
    helpDialog,
    legalDialog,
    confirmDeleteDialog,
  ].forEach((dlg) => {
    if (dlg) wireDialogLightDismiss(dlg);
  });

  let aptabaseLaunchTracked = false;
  let aptabaseSessionId = '';
  let aptabaseLastEventAt = 0;
  let nativeAppVersion = APP_VERSION;
  let nativeAppBuild = '1';
  let nativeAppInfoLoaded = false;

  function getAptabaseSessionId(): string {
    const now = Date.now();
    if (!aptabaseSessionId || now - aptabaseLastEventAt > 3_600_000) {
      const rand =
        typeof globalThis.crypto?.randomUUID === 'function'
          ? globalThis.crypto.randomUUID().replace(/-/g, '')
          : `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
      aptabaseSessionId = rand.slice(0, 24);
    }
    aptabaseLastEventAt = now;
    return aptabaseSessionId;
  }

  async function sendAptabaseEvent(eventName: string): Promise<void> {
    if (!store.isTelemetryActive()) return;
    const isNative = isNativeShellOrigin();
    if (isNative && !nativeAppInfoLoaded) {
      nativeAppInfoLoaded = true;
      try {
        const info = await capacitorAppPlugin?.getInfo?.();
        if (info?.version) nativeAppVersion = info.version;
        if (info?.build) nativeAppBuild = info.build;
      } catch {
        // Fallback to bundled APP_VERSION
      }
    }
    const detectedOs = detectNativeOsInfo();
    const osName = isNative ? detectedOs.osName : 'Web';
    const osVersion = isNative ? detectedOs.osVersion : detectedOs.osName;
    const payload = {
      timestamp: new Date().toISOString(),
      sessionId: getAptabaseSessionId(),
      eventName,
      systemProps: {
        isDebug: false,
        osName,
        osVersion,
        locale: navigator.language || store.locale,
        appVersion: nativeAppVersion,
        appBuildNumber: nativeAppBuild,
        sdkVersion: 'aptabase-web@0.1.0',
      },
      props: {
        locale: store.locale,
      },
    };
    void fetch(`${APTABASE_HOST}/api/v0/event`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'App-Key': APTABASE_APP_KEY,
      },
      body: JSON.stringify(payload),
    }).catch(() => undefined);
  }

  function syncTelemetryRuntime(): void {
    if (!store.isTelemetryActive()) return;
    if (!aptabaseLaunchTracked) {
      aptabaseLaunchTracked = true;
      void sendAptabaseEvent('app_started');
    }
  }

  function trackDiagnostic(eventName: string): void {
    if (eventName === 'device_paired') {
      dismissPairPrompt();
    }
    if (!store.isTelemetryActive()) return;
    void sendAptabaseEvent(eventName);
  }
  const FIRED_REMINDERS_STORAGE_KEY = 'plinglist.firedReminders.v1';
  const SCHEDULED_NATIVE_REMINDERS_KEY = 'plinglist.scheduledNativeReminders.v1';

  function loadStoredKeySet(storageKey: string): Set<string> {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return new Set<string>();
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return new Set<string>();
      return new Set(parsed.filter((item): item is string => typeof item === 'string'));
    } catch {
      return new Set<string>();
    }
  }

  function persistKeySet(storageKey: string, keys: Set<string>): void {
    try {
      const recent = Array.from(keys).slice(-500);
      window.localStorage.setItem(storageKey, JSON.stringify(recent));
    } catch {
      // Ignore storage quota errors
    }
  }

  const firedReminderKeys = loadStoredKeySet(FIRED_REMINDERS_STORAGE_KEY);
  const scheduledNativeReminderKeys = loadStoredKeySet(SCHEDULED_NATIVE_REMINDERS_KEY);
  let pendingDeleteAction: (() => void) | null = null;

  function requestDeleteConfirmation(message: string, onConfirm: () => void): void {
    if (!store.preferences.confirmBeforeDelete) {
      onConfirm();
      return;
    }
    pendingDeleteAction = onConfirm;
    (document.getElementById('confirmDeleteMessage') as HTMLElement).textContent = message;
    confirmDeleteDialog.showModal();
  }

  document.getElementById('confirmDeleteSubmitBtn')?.addEventListener('click', () => {
    const action = pendingDeleteAction;
    pendingDeleteAction = null;
    void closeTopLayer(confirmDeleteDialog);
    action?.();
  });

  document.querySelectorAll<HTMLButtonElement>('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.closeDialog;
      if (targetId === 'taskDetailDialog') {
        closeTaskDetailInspector();
        return;
      }
      const target = targetId
        ? (document.getElementById(targetId) as HTMLDialogElement | null)
        : null;
      if (target) void closeTopLayer(target);
    });
  });

  let activeUndoHandler: (() => void) | null = null;
  let activeStatusToastTimer = 0;

  function clearStatusToasts(region: HTMLElement): void {
    window.clearTimeout(activeStatusToastTimer);
    activeStatusToastTimer = 0;
    activeUndoHandler = null;
    region.querySelectorAll('[data-toast-kind="status"]').forEach((el) => el.remove());
  }

  function showToast(message: string): void {
    const region = document.getElementById('toastRegion');
    if (!region) return;
    clearStatusToasts(region);
    const item = document.createElement('div');
    item.className = 'toast';
    item.dataset.toastKind = 'status';
    item.textContent = message;
    region.appendChild(item);
    activeStatusToastTimer = window.setTimeout(() => item.remove(), 2600);
  }

  function showUndoToast(message: string, onUndo: () => void, durationMs = 5500): void {
    const region = document.getElementById('toastRegion');
    if (!region) return;
    clearStatusToasts(region);
    const item = document.createElement('div');
    item.className = 'toast toast-reminder';
    item.dataset.toastKind = 'status';

    const label = document.createElement('span');
    label.textContent = message;
    item.appendChild(label);

    const actions = document.createElement('div');
    actions.className = 'toast-actions';
    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'toast-snooze-btn';
    undoBtn.textContent = t(store.locale, 'toast.undo');
    let timerId = 0;
    const triggerUndo = (): void => {
      if (activeUndoHandler === triggerUndo) {
        activeUndoHandler = null;
      }
      window.clearTimeout(timerId);
      item.remove();
      onUndo();
    };
    activeUndoHandler = triggerUndo;
    undoBtn.addEventListener('click', triggerUndo);
    actions.appendChild(undoBtn);
    item.appendChild(actions);

    region.appendChild(item);
    timerId = window.setTimeout(() => {
      if (activeUndoHandler === triggerUndo) {
        activeUndoHandler = null;
      }
      item.remove();
    }, durationMs);
    activeStatusToastTimer = timerId;
  }

  function showReminderToast(task: TaskItem): void {
    const region = document.getElementById('toastRegion');
    if (!region) return;
    const item = document.createElement('div');
    item.className = 'toast toast-reminder';
    item.dataset.toastKind = 'reminder';

    const label = document.createElement('span');
    label.textContent = `${t(store.locale, 'task.reminderToastPrefix')}: ${task.title}`;
    item.appendChild(label);

    if (!store.isReadOnlyList(task.listId)) {
      const actions = document.createElement('div');
      actions.className = 'toast-actions';
      const snoozeOptions: Array<{ mode: 'plus-1h' | 'tomorrow-9am'; key: TranslationKey }> = [
        { mode: 'plus-1h', key: 'preset.inOneHour' },
        { mode: 'tomorrow-9am', key: 'preset.tomorrowMorning' },
      ];
      for (const opt of snoozeOptions) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'toast-snooze-btn';
        btn.textContent = t(store.locale, opt.key);
        btn.addEventListener('click', () => {
          store.updateTask(task.id, {
            reminderAt: computeSnoozedReminderIso(Date.now(), opt.mode),
          });
          item.remove();
          render();
          showToast(t(store.locale, 'toast.reminderSnoozed'));
        });
        actions.appendChild(btn);
      }
      item.appendChild(actions);
    }

    region.appendChild(item);
    window.setTimeout(() => item.remove(), 6500);
  }

  function createCustomListGlyphSvg(shared: boolean): SVGSVGElement {
    const svgNs = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('width', '18');
    svg.setAttribute('height', '18');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    if (shared) {
      const circle = document.createElementNS(svgNs, 'circle');
      circle.setAttribute('cx', '9');
      circle.setAttribute('cy', '7');
      circle.setAttribute('r', '4');
      svg.appendChild(circle);
      for (const d of [
        'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2',
        'M22 21v-2a4 4 0 0 0-3-3.87',
        'M16 3.13a4 4 0 0 1 0 7.75',
      ]) {
        const p = document.createElementNS(svgNs, 'path');
        p.setAttribute('d', d);
        svg.appendChild(p);
      }
    } else {
      const p = document.createElementNS(svgNs, 'path');
      p.setAttribute('d', 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01');
      svg.appendChild(p);
    }
    return svg;
  }

  function createDragHandleElement(): HTMLSpanElement {
    const handle = document.createElement('span');
    handle.className = 'drag-handle';
    handle.setAttribute('aria-hidden', 'true');
    const svgNs = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('width', '12');
    svg.setAttribute('height', '16');
    svg.setAttribute('viewBox', '0 0 12 16');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    for (const [cx, cy] of [
      [4, 3],
      [8, 3],
      [4, 8],
      [8, 8],
      [4, 13],
      [8, 13],
    ]) {
      const dot = document.createElementNS(svgNs, 'circle');
      dot.setAttribute('cx', String(cx));
      dot.setAttribute('cy', String(cy));
      dot.setAttribute('r', '1.4');
      svg.appendChild(dot);
    }
    handle.appendChild(svg);
    return handle;
  }

  /** Renders a monochrome inline SVG icon for task metadata (reminder/note). */
  function createTaskMetaIcon(kind: 'reminder' | 'note', label: string): HTMLSpanElement {
    const wrapper = document.createElement('span');
    wrapper.className = 'task-meta-icon';
    wrapper.setAttribute('role', 'img');
    wrapper.setAttribute('aria-label', label);
    wrapper.title = label;

    const svgNs = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('width', '13');
    svg.setAttribute('height', '13');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    if (kind === 'reminder') {
      const circle = document.createElementNS(svgNs, 'circle');
      circle.setAttribute('cx', '12');
      circle.setAttribute('cy', '13');
      circle.setAttribute('r', '8');
      const path = document.createElementNS(svgNs, 'path');
      path.setAttribute('d', 'M12 9v4l2.5 1.5M5 3 2 6M22 6l-3-3');
      svg.append(circle, path);
    } else {
      const docPath = document.createElementNS(svgNs, 'path');
      docPath.setAttribute('d', 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z');
      const linesPath = document.createElementNS(svgNs, 'path');
      linesPath.setAttribute('d', 'M14 2v6h6M8 13h8M8 17h5');
      svg.append(docPath, linesPath);
    }

    wrapper.appendChild(svg);
    return wrapper;
  }

  function formatShortDate(rawDate: string): string {
    const parsed = new Date(`${rawDate}T12:00:00`);
    if (Number.isNaN(parsed.getTime())) return rawDate;
    return new Intl.DateTimeFormat(LOCALE_META[store.locale]?.bcp47 ?? 'en-US', {
      day: 'numeric',
      month: 'short',
    }).format(parsed);
  }

  function setStarButtonState(btn: HTMLButtonElement, starred: boolean): void {
    btn.setAttribute('aria-pressed', String(starred));
    let svg = btn.querySelector<SVGSVGElement>('svg.star-icon');
    if (!svg) {
      const svgNs = 'http://www.w3.org/2000/svg';
      svg = document.createElementNS(svgNs, 'svg');
      svg.setAttribute('class', 'star-icon');
      svg.setAttribute('width', '18');
      svg.setAttribute('height', '18');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '2');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      svg.setAttribute('aria-hidden', 'true');
      const polygon = document.createElementNS(svgNs, 'polygon');
      polygon.setAttribute(
        'points',
        '12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2',
      );
      svg.appendChild(polygon);
      btn.replaceChildren(svg);
    }
    svg.setAttribute('fill', starred ? 'currentColor' : 'none');
  }

  function setDetailStarButtonState(
    btn: HTMLButtonElement,
    starred: boolean,
    locale: SupportedLocale,
  ): void {
    btn.setAttribute('aria-pressed', String(starred));
    let svg = btn.querySelector<SVGSVGElement>('svg.star-icon');
    let labelSpan = btn.querySelector<HTMLSpanElement>('span.detail-star-label');
    if (!svg || !labelSpan) {
      const svgNs = 'http://www.w3.org/2000/svg';
      svg = document.createElementNS(svgNs, 'svg');
      svg.setAttribute('class', 'star-icon');
      svg.setAttribute('width', '16');
      svg.setAttribute('height', '16');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '2');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      svg.setAttribute('aria-hidden', 'true');
      const polygon = document.createElementNS(svgNs, 'polygon');
      polygon.setAttribute(
        'points',
        '12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2',
      );
      svg.appendChild(polygon);
      labelSpan = document.createElement('span');
      labelSpan.className = 'detail-star-label';
      btn.replaceChildren(svg, labelSpan);
    }
    svg.setAttribute('fill', starred ? 'currentColor' : 'none');
    labelSpan.textContent = starred
      ? t(locale, 'task.starRemove')
      : t(locale, 'task.starAdd');
  }

  function syncQuickAddExpanded(): void {
    const form = document.getElementById('addTaskForm') as HTMLFormElement | null;
    const titleInput = document.getElementById('newTaskTitle') as HTMLInputElement | null;
    const dueInput = document.getElementById('newTaskDueDate') as HTMLInputElement | null;
    if (!form) return;
    const hasContent = Boolean(titleInput?.value.trim() || dueInput?.value.trim() || quickAddStarred);
    form.classList.toggle('is-expanded', hasContent);
  }

  function updateQuickAddDateChip(): void {
    const dueInput = document.getElementById('newTaskDueDate') as HTMLInputElement | null;
    const dueLabel = document.getElementById('newTaskDueDateLabel') as HTMLElement | null;
    const chip = dueInput?.closest('.date-chip');
    if (!dueInput || !dueLabel || !chip) return;
    const rawDate = dueInput.value.trim();
    if (!rawDate) {
      chip.classList.remove('is-active');
      dueLabel.textContent = t(store.locale, 'task.dueDate');
      syncQuickAddExpanded();
      return;
    }
    chip.classList.add('is-active');
    dueLabel.textContent = formatShortDate(rawDate);
    syncQuickAddExpanded();
  }

  function applyTranslations(): void {
    if (lastAppliedLocale !== store.locale) {
      lastAppliedLocale = store.locale;
      document.documentElement.lang = store.locale;
      document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
        const key = el.dataset.i18n as TranslationKey;
        el.textContent = t(store.locale, key);
      });
      document
        .querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-i18n-placeholder]')
        .forEach((el) => {
          const key = el.dataset.i18nPlaceholder as TranslationKey;
          el.placeholder = t(store.locale, key);
        });
      document.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach((el) => {
        const key = el.dataset.i18nAria as TranslationKey;
        const label = t(store.locale, key);
        el.setAttribute('aria-label', label);
        el.title = label;
      });
    }

    const websiteUrl = LOCALE_META[store.locale]?.websiteOriginUrl ?? 'https://plinglist.com';
    const guideUrl = store.locale === 'de' ? 'https://plinglist.com/de/guide/' : 'https://plinglist.com/guide/';
    for (const id of ['aboutWebsiteLink', 'helpWebsiteLink']) {
      const el = document.getElementById(id) as HTMLAnchorElement | null;
      if (el) el.href = websiteUrl;
    }
    for (const id of ['aboutGuideLink', 'helpGuideLink']) {
      const el = document.getElementById(id) as HTMLAnchorElement | null;
      if (el) el.href = guideUrl;
    }
    const storeLocaleSegment = store.locale === 'de' ? 'de' : 'us';
    const appStoreUrl = `https://apps.apple.com/${storeLocaleSegment}/app/plinglist-to-do-checklist/id6839056838`;
    for (const id of ['aboutIosAppLink', 'helpIosAppLink', 'shareIosAppLink']) {
      const el = document.getElementById(id) as HTMLAnchorElement | null;
      if (el) el.href = appStoreUrl;
    }
    for (const id of ['aboutWinAppLink', 'helpWinAppLink', 'shareWinAppLink']) {
      const el = document.getElementById(id) as HTMLAnchorElement | null;
      if (el) el.href = WINDOWS_STORE_URL;
    }
    for (const id of ['aboutAndroidAppLink', 'helpAndroidAppLink', 'shareAndroidAppLink']) {
      const el = document.getElementById(id) as HTMLAnchorElement | null;
      if (el) el.href = ANDROID_PLAY_STORE_URL;
    }
    const aboutRateAppLink = document.getElementById('aboutRateAppLink') as HTMLAnchorElement | null;
    if (aboutRateAppLink) {
      const rateUrl = getStoreRateUrl();
      if (rateUrl) {
        aboutRateAppLink.href = rateUrl;
        aboutRateAppLink.hidden = false;
      } else {
        aboutRateAppLink.hidden = true;
      }
    }
    const aboutFeedbackLink = document.getElementById('aboutFeedbackLink') as HTMLAnchorElement | null;
    if (aboutFeedbackLink) {
      aboutFeedbackLink.href = `mailto:hey@goork.de?subject=${encodeURIComponent(`Plinglist v${APP_VERSION} Feedback`)}`;
    }

    updateQuickAddDateChip();
    updateSyncLabels();
  }

  function extractTaskUrls(text: string): string[] {
    const matches = text.match(/https?:\/\/[^\s<>"')]+/gi) ?? [];
    const seen = new Set<string>();
    const urls: string[] = [];
    for (const raw of matches) {
      const clean = raw.replace(/[.,!?;:]+$/, '');
      if (!seen.has(clean)) {
        seen.add(clean);
        urls.push(clean);
      }
    }
    return urls;
  }

  const RECURRENCE_UNIT_LABEL_KEYS: Record<RecurrenceUnit, TranslationKey> = {
    daily: 'task.recurrenceDaily',
    weekdays: 'task.recurrenceWeekdays',
    weekly: 'task.recurrenceWeekly',
    monthly: 'task.recurrenceMonthly',
    yearly: 'task.recurrenceYearly',
  };

  function formatRecurrenceLabel(locale: SupportedLocale, recurrence: RecurrencePattern): string {
    const parsed = parseRecurrencePattern(recurrence);
    if (!parsed) return '';
    if (parsed.interval <= 1 || parsed.unit === 'weekdays') {
      return t(locale, RECURRENCE_UNIT_LABEL_KEYS[parsed.unit]);
    }
    const keyByUnit = {
      daily: 'task.recurrenceEveryDays',
      weekly: 'task.recurrenceEveryWeeks',
      monthly: 'task.recurrenceEveryMonths',
      yearly: 'task.recurrenceEveryYears',
    } as const;
    return t(locale, keyByUnit[parsed.unit]).replace('{count}', String(parsed.interval));
  }

  function syncDetailRecurrenceControls(): void {
    const select = document.getElementById('detailRecurrenceSelect') as HTMLSelectElement | null;
    const intervalInput = document.getElementById(
      'detailRecurrenceIntervalInput',
    ) as HTMLInputElement | null;
    if (!select || !intervalInput) return;

    for (const option of Array.from(select.options)) {
      const unit = option.value as RecurrenceUnit | '';
      if (unit && unit in RECURRENCE_UNIT_LABEL_KEYS) {
        option.textContent = t(store.locale, RECURRENCE_UNIT_LABEL_KEYS[unit]);
      }
    }

    const unit = select.value as RecurrenceUnit | '';
    const supportsInterval =
      unit === 'daily' || unit === 'weekly' || unit === 'monthly' || unit === 'yearly';
    intervalInput.hidden = !supportsInterval;
    if (!supportsInterval) return;

    const raw = Math.trunc(Number(intervalInput.value) || 1);
    const clamped = Math.min(365, Math.max(1, raw));
    if (clamped >= 2) {
      const pattern = formatRecurrencePattern(unit, clamped);
      const activeOption = Array.from(select.options).find((opt) => opt.value === unit);
      if (pattern && activeOption) {
        activeOption.textContent = formatRecurrenceLabel(store.locale, pattern);
      }
    }
  }

  function createTaskSwipeIcon(kind: 'my-day' | 'tomorrow' | 'delete'): SVGSVGElement {
    const svgNs = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('width', '15');
    svg.setAttribute('height', '15');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    if (kind === 'my-day') {
      const circle = document.createElementNS(svgNs, 'circle');
      circle.setAttribute('cx', '12');
      circle.setAttribute('cy', '12');
      circle.setAttribute('r', '4');
      const rays = document.createElementNS(svgNs, 'path');
      rays.setAttribute(
        'd',
        'M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41',
      );
      svg.append(circle, rays);
    } else if (kind === 'tomorrow') {
      const rect = document.createElementNS(svgNs, 'rect');
      rect.setAttribute('width', '18');
      rect.setAttribute('height', '18');
      rect.setAttribute('x', '3');
      rect.setAttribute('y', '4');
      rect.setAttribute('rx', '2');
      const path = document.createElementNS(svgNs, 'path');
      path.setAttribute('d', 'M16 2v4M8 2v4M3 10h18M9.5 15h5M12.5 13l2 2-2 2');
      svg.append(rect, path);
    } else {
      const p1 = document.createElementNS(svgNs, 'path');
      p1.setAttribute('d', 'M3 6h18');
      const p2 = document.createElementNS(svgNs, 'path');
      p2.setAttribute('d', 'M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6');
      const p3 = document.createElementNS(svgNs, 'path');
      p3.setAttribute('d', 'M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2');
      svg.append(p1, p2, p3);
    }
    return svg;
  }

  function createTaskElement(
    task: TaskItem,
    isSuggestion = false,
    listTitleById?: ReadonlyMap<string, string>,
    orderedVisibleIds?: string[],
  ): HTMLLIElement {
    const li = document.createElement('li');
    const readOnly = store.isReadOnlyList(task.listId);
    const today = getLocalIsoDate();
    const canDragTask = !isSuggestion && !readOnly && !task.completed;
    const isRecentDone = task.completed && isRecentlyCompletedTask(task, Date.now());
    li.className = `task-row${task.completed ? ' is-completed' : ''}${isRecentDone ? ' is-recently-completed' : ''}${canDragTask ? ' is-draggable' : ''}`;
    if (canDragTask) {
      li.dataset.taskId = task.id;
    }
    if (!isSuggestion) {
      li.dataset.inspectorTaskId = task.id;
    }

    if (!isSuggestion && !readOnly && activeView !== 'trash') {
      let swipeStartX: number | null = null;
      let swipeStartY: number | null = null;
      let swipeThresholdReached = false;
      let longPressTimer: number | undefined;

      const cancelLongPress = (): void => {
        if (longPressTimer !== undefined) {
          window.clearTimeout(longPressTimer);
          longPressTimer = undefined;
        }
      };

      const setTaskSwipeBadge = (kind: 'my-day' | 'tomorrow' | 'delete', labelText: string): void => {
        let badge = li.querySelector<HTMLSpanElement>('.task-swipe-badge');
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'task-swipe-badge';
          badge.setAttribute('aria-hidden', 'true');
          li.appendChild(badge);
        }
        const textSpan = document.createElement('span');
        textSpan.textContent = labelText;
        badge.replaceChildren(createTaskSwipeIcon(kind), textSpan);
      };

      const clearTaskSwipeState = (): void => {
        li.classList.remove(
          'is-swipe-right-preview',
          'is-swipe-right-ready',
          'is-swipe-left-preview',
          'is-swipe-left-ready',
        );
        li.querySelector('.task-swipe-badge')?.remove();
        delete li.dataset.swipeLabel;
      };

      li.addEventListener(
        'touchstart',
        (event: TouchEvent) => {
          if (
            event.touches.length !== 1 ||
            selectionMode ||
            draggedTaskId !== null ||
            sidebar.classList.contains('is-open') ||
            hasBlockingModalOpen() ||
            (event.target as HTMLElement | null)?.closest('.drag-handle')
          ) {
            swipeStartX = null;
            swipeStartY = null;
            return;
          }
          if (event.touches[0].clientX <= 28) {
            swipeStartX = null;
            swipeStartY = null;
            return;
          }
          swipeStartX = event.touches[0].clientX;
          swipeStartY = event.touches[0].clientY;
          swipeThresholdReached = false;
          if (!(event.target as HTMLElement | null)?.closest('button:not(.task-main-btn), a, input, select, textarea, .drag-handle')) {
            cancelLongPress();
            longPressTimer = window.setTimeout(() => {
              longPressTimer = undefined;
              swipeStartX = null;
              swipeStartY = null;
              clearTaskSwipeState();
              suppressNextClickUntil = Date.now() + 550;
              selectionMode = true;
              selectedTaskIds.add(task.id);
              navigator.vibrate?.(15);
              render();
            }, 480);
          }
        },
        { passive: true },
      );

      li.addEventListener(
        'touchmove',
        (event: TouchEvent) => {
          if (swipeStartX === null || swipeStartY === null || draggedTaskId !== null || event.touches.length !== 1) {
            clearTaskSwipeState();
            return;
          }
          const touch = event.touches[0];
          const deltaX = touch.clientX - swipeStartX;
          const deltaY = touch.clientY - swipeStartY;
          if (Math.hypot(deltaX, deltaY) > 10) {
            cancelLongPress();
          }
          if (Math.abs(deltaY) > 22 && Math.abs(deltaY) >= Math.abs(deltaX)) {
            swipeStartX = null;
            swipeStartY = null;
            clearTaskSwipeState();
            return;
          }
          if (Math.abs(deltaX) > 22 && Math.abs(deltaX) > Math.abs(deltaY) * 1.4) {
            clearTaskSwipeState();
            if (deltaX > 0 && !task.completed) {
              const pushToTomorrow =
                activeView === 'my-day' || task.myDayDate === today || task.dueDate === today;
              li.classList.add(deltaX >= 72 ? 'is-swipe-right-ready' : 'is-swipe-right-preview');
              setTaskSwipeBadge(
                pushToTomorrow ? 'tomorrow' : 'my-day',
                pushToTomorrow ? t(store.locale, 'task.swipeTomorrow') : t(store.locale, 'nav.myDay'),
              );
              if (deltaX >= 72 && !swipeThresholdReached) {
                swipeThresholdReached = true;
                navigator.vibrate?.(6);
              }
            } else if (deltaX < 0) {
              li.classList.add(deltaX <= -72 ? 'is-swipe-left-ready' : 'is-swipe-left-preview');
              setTaskSwipeBadge('delete', t(store.locale, 'task.delete'));
              if (deltaX <= -72 && !swipeThresholdReached) {
                swipeThresholdReached = true;
                navigator.vibrate?.(6);
              }
            }
          } else {
            clearTaskSwipeState();
          }
        },
        { passive: true },
      );

      const finishTaskSwipe = (event: TouchEvent): void => {
        cancelLongPress();
        clearTaskSwipeState();
        if (swipeStartX === null || swipeStartY === null || event.changedTouches.length !== 1) {
          swipeStartX = null;
          swipeStartY = null;
          return;
        }
        const deltaX = event.changedTouches[0].clientX - swipeStartX;
        const deltaY = event.changedTouches[0].clientY - swipeStartY;
        swipeStartX = null;
        swipeStartY = null;
        if (Math.abs(deltaX) < 72 || Math.abs(deltaX) <= Math.abs(deltaY) * 1.5) {
          return;
        }
        if (deltaX >= 72 && !task.completed) {
          const currentToday = getLocalIsoDate();
          const pushToTomorrow =
            activeView === 'my-day' || task.myDayDate === currentToday || task.dueDate === currentToday;
          if (pushToTomorrow) {
            const prevDue = task.dueDate;
            const prevMyDay = task.myDayDate;
            const tomorrowIso = computeNextDueDate(currentToday, 'daily');
            store.updateTask(task.id, { dueDate: tomorrowIso });
            if (prevMyDay !== null) {
              store.batchSetMyDay([task.id], false, currentToday);
            }
            render();
            showUndoToast(
              t(store.locale, 'toast.scheduledTomorrow'),
              () => {
                store.updateTask(task.id, { dueDate: prevDue });
                if (prevMyDay !== null) {
                  store.batchSetMyDay([task.id], true, prevMyDay);
                }
                render();
              },
              3200,
            );
          } else {
            store.toggleTaskMyDay(task.id, currentToday);
            render();
            showUndoToast(
              t(store.locale, 'myDay.inMyDay'),
              () => {
                store.toggleTaskMyDay(task.id, currentToday);
                render();
              },
              3200,
            );
          }
        } else if (deltaX <= -72) {
          store.deleteTask(task.id);
          render();
          showUndoToast(t(store.locale, 'toast.taskDeleted'), () => {
            store.restoreTask(task.id);
            render();
            showToast(t(store.locale, 'toast.restored'));
          });
        }
      };

      li.addEventListener('touchend', finishTaskSwipe, { passive: true });
      li.addEventListener(
        'touchcancel',
        () => {
          cancelLongPress();
          clearTaskSwipeState();
        },
        { passive: true },
      );
    }

    let taskDragHandle: HTMLSpanElement | null = null;
    if (canDragTask) {
      taskDragHandle = createDragHandleElement();
      li.draggable = true;
      li.addEventListener('dragstart', (event) => {
        draggedListId = null;
        draggedTaskId = task.id;
        li.classList.add('is-dragging');
        event.dataTransfer?.setData('text/plain', task.id);
      });
      li.addEventListener('dragend', () => {
        draggedTaskId = null;
        li.classList.remove('is-dragging');
        document.querySelectorAll('.task-row.is-drop-target').forEach((el) => {
          el.classList.remove('is-drop-target');
        });
      });
      li.addEventListener('dragover', (event) => {
        if (draggedTaskId && draggedTaskId !== task.id) {
          event.preventDefault();
          li.classList.add('is-drop-target');
        }
      });
      li.addEventListener('dragleave', () => {
        li.classList.remove('is-drop-target');
      });
      li.addEventListener('drop', (event) => {
        event.preventDefault();
        li.classList.remove('is-drop-target');
        const sourceId = draggedTaskId ?? event.dataTransfer?.getData('text/plain');
        if (sourceId && sourceId !== task.id) {
          activeSortMode = 'default';
          if (store.moveTaskOrder(sourceId, task.id, orderedVisibleIds)) {
            render();
          }
        }
      });

      let lastTaskTouchX = 0;
      let lastTaskTouchY = 0;
      taskDragHandle.addEventListener(
        'touchstart',
        (event) => {
          if (event.touches.length !== 1) return;
          const touch = event.touches[0];
          lastTaskTouchX = touch.clientX;
          lastTaskTouchY = touch.clientY;
          draggedListId = null;
          draggedTaskId = task.id;
          li.classList.add('is-dragging');
          navigator.vibrate?.(10);
        },
        { passive: true },
      );
      taskDragHandle.addEventListener(
        'touchmove',
        (event) => {
          if (draggedTaskId !== task.id || event.touches.length !== 1) return;
          event.preventDefault();
          const touch = event.touches[0];
          lastTaskTouchX = touch.clientX;
          lastTaskTouchY = touch.clientY;
          document.querySelectorAll('.task-row.is-drop-target').forEach((el) => {
            el.classList.remove('is-drop-target');
          });
          const hit = document.elementFromPoint(lastTaskTouchX, lastTaskTouchY);
          const targetRow = hit?.closest<HTMLElement>('.task-row[data-task-id]');
          if (targetRow?.dataset.taskId && targetRow.dataset.taskId !== task.id) {
            targetRow.classList.add('is-drop-target');
          }
        },
        { passive: false },
      );
      const finishTaskTouchDrag = (event: TouchEvent): void => {
        if (draggedTaskId !== task.id) return;
        const endTouch = event.changedTouches[0];
        const dropX = endTouch ? endTouch.clientX : lastTaskTouchX;
        const dropY = endTouch ? endTouch.clientY : lastTaskTouchY;
        const hit = document.elementFromPoint(dropX, dropY);
        const targetRow = hit?.closest<HTMLElement>('.task-row[data-task-id]');
        const targetId = targetRow?.dataset.taskId;
        draggedTaskId = null;
        li.classList.remove('is-dragging');
        document.querySelectorAll('.task-row.is-drop-target').forEach((el) => {
          el.classList.remove('is-drop-target');
        });
        if (targetId && targetId !== task.id) {
          activeSortMode = 'default';
          if (store.moveTaskOrder(task.id, targetId, orderedVisibleIds)) {
            render();
          }
        }
      };
      taskDragHandle.addEventListener('touchend', finishTaskTouchDrag);
      taskDragHandle.addEventListener('touchcancel', finishTaskTouchDrag);
    }

    const leftBtn = document.createElement('button');
    leftBtn.type = 'button';
    if (isSuggestion) {
      leftBtn.className = 'btn-secondary suggestion-add-btn';
      const svgNs = 'http://www.w3.org/2000/svg';
      const plusSvg = document.createElementNS(svgNs, 'svg');
      plusSvg.setAttribute('width', '16');
      plusSvg.setAttribute('height', '16');
      plusSvg.setAttribute('viewBox', '0 0 24 24');
      plusSvg.setAttribute('fill', 'none');
      plusSvg.setAttribute('stroke', 'currentColor');
      plusSvg.setAttribute('stroke-width', '2.25');
      plusSvg.setAttribute('stroke-linecap', 'round');
      plusSvg.setAttribute('aria-hidden', 'true');
      const plusPath = document.createElementNS(svgNs, 'path');
      plusPath.setAttribute('d', 'M12 5v14M5 12h14');
      plusSvg.appendChild(plusPath);
      leftBtn.appendChild(plusSvg);
      leftBtn.title = t(store.locale, 'myDay.addToMyDay');
      leftBtn.setAttribute('aria-label', t(store.locale, 'myDay.addToMyDay'));
      leftBtn.disabled = readOnly;
      leftBtn.addEventListener('click', () => {
        store.toggleTaskMyDay(task.id, getLocalIsoDate());
        render();
      });
    } else {
      leftBtn.className = 'task-check-btn';
      leftBtn.setAttribute('aria-label', t(store.locale, 'task.completeAria'));
      leftBtn.setAttribute('aria-pressed', String(task.completed));
      leftBtn.disabled = readOnly;
      const circle = document.createElement('span');
      circle.className = 'task-check-circle';
      circle.setAttribute('aria-hidden', 'true');
      circle.textContent = task.completed ? '✓' : '';
      leftBtn.appendChild(circle);

      leftBtn.addEventListener('click', () => {
        const wasCompleted = task.completed;
        const prevHistory = task.completionHistory ? [...task.completionHistory] : [];
        const { completedTask, nextRecurringTask } = store.toggleTaskCompleted(
          task.id,
          getLocalIsoDate(),
        );
        if (!wasCompleted) {
          if (store.soundEnabled) playPlingChime();
          navigator.vibrate?.(15);
          trackDiagnostic('task_completed');
          const msg = nextRecurringTask
            ? `${t(store.locale, 'toast.plingDone')} (${t(store.locale, 'toast.nextRecurring')})`
            : t(store.locale, 'toast.plingDone');
          showUndoToast(
            msg,
            () => {
              const restored = store.undoTaskCompletion(
                task.id,
                nextRecurringTask?.id ?? null,
                prevHistory,
              );
              if (restored && editingTaskId === restored.id && taskDialog.open) {
                syncDetailCompleteButton(restored, store.isReadOnlyList(restored.listId));
              }
              render();
            },
            3200,
          );
        }
        if (editingTaskId === task.id && taskDialog.open) {
          syncDetailCompleteButton(completedTask, store.isReadOnlyList(completedTask.listId));
        }
        render();
      });
    }

    const mainCol = document.createElement('div');
    mainCol.className = 'task-main-col';

    const mainBtn = document.createElement('button');
    mainBtn.type = 'button';
    mainBtn.className = 'task-main-btn';
    mainBtn.addEventListener('click', () => {
      if (Date.now() < suppressNextClickUntil) return;
      if (selectionMode && !isSuggestion) {
        if (readOnly) return;
        if (selectedTaskIds.has(task.id)) {
          selectedTaskIds.delete(task.id);
        } else {
          selectedTaskIds.add(task.id);
        }
        render();
        return;
      }
      if (editingTaskId === task.id && taskDialog.open && taskDialog.classList.contains('is-docked')) {
        closeTaskDetailInspector();
        return;
      }
      openTaskDetail(task.id);
    });

    const titleSpan = document.createElement('span');
    titleSpan.className = 'task-title';
    titleSpan.textContent = task.title;
    mainBtn.appendChild(titleSpan);
    mainCol.appendChild(mainBtn);

    const metaDiv = document.createElement('div');
    metaDiv.className = 'task-meta';
    const appendMetaText = (text: string): void => {
      const span = document.createElement('span');
      span.textContent = text;
      metaDiv.appendChild(span);
    };

    if (task.completed && task.completedAt) {
      const doneLabel = formatCompletedRelativeLabel(task.completedAt, Date.now(), store.locale);
      if (doneLabel) {
        const doneSpan = document.createElement('span');
        doneSpan.className = 'task-completed-badge';
        doneSpan.textContent = doneLabel;
        metaDiv.appendChild(doneSpan);
      }
    }
    if (listTitleById && (activeView !== 'lists' || searchQuery.trim().length > 0)) {
      const listName = listTitleById.get(task.listId);
      if (listName) appendMetaText(listName);
    }
    if (searchQuery.trim().length > 0) {
      const matchContext = findTaskSearchMatchContext(task, searchQuery);
      if (matchContext) {
        const ctxSpan = document.createElement('span');
        ctxSpan.className = 'search-match-context';
        ctxSpan.textContent = matchContext;
        metaDiv.appendChild(ctxSpan);
      }
    }
    if (task.steps.length > 0) {
      const doneSteps = task.steps.filter((s) => s.completed).length;
      appendMetaText(`${doneSteps}/${task.steps.length} ${t(store.locale, 'task.steps')}`);
    }
    if (task.dueDate) {
      const dueSpan = document.createElement('span');
      dueSpan.className = isTaskOverdue(task, today)
        ? 'task-due-badge is-overdue'
        : 'task-due-badge';
      dueSpan.textContent = formatShortDate(task.dueDate);
      metaDiv.appendChild(dueSpan);
    }
    if (task.reminderAt) {
      metaDiv.appendChild(createTaskMetaIcon('reminder', t(store.locale, 'task.reminder')));
    }
    if (task.recurrence) {
      const recLabel = formatRecurrenceLabel(store.locale, task.recurrence);
      if (recLabel) appendMetaText(`↻ ${recLabel}`);
    }
    if (task.note.trim()) {
      metaDiv.appendChild(createTaskMetaIcon('note', t(store.locale, 'task.note')));
    }
    if (task.assignee?.trim()) appendMetaText(`@${task.assignee.trim()}`);
    for (const tag of extractHashtags(task.title)) {
      const tagBtn = document.createElement('button');
      tagBtn.type = 'button';
      tagBtn.className = 'task-tag-chip';
      tagBtn.textContent = tag;
      tagBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        searchQuery = tag;
        searchExpanded = true;
        if (searchInput) searchInput.value = tag;
        render();
      });
      metaDiv.appendChild(tagBtn);
    }
    for (const url of extractTaskUrls(`${task.title}\n${task.note}`)) {
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.className = 'task-link-chip';
      link.textContent = url.replace(/^https?:\/\//i, '').replace(/\/$/, '');
      link.addEventListener('click', (event) => event.stopPropagation());
      metaDiv.appendChild(link);
    }

    if (metaDiv.childNodes.length > 0) {
      mainCol.appendChild(metaDiv);
    }

    const starBtn = document.createElement('button');
    starBtn.type = 'button';
    starBtn.className = 'task-star-btn';
    starBtn.setAttribute('aria-label', t(store.locale, 'task.starAria'));
    starBtn.disabled = readOnly;
    setStarButtonState(starBtn, task.starred);
    starBtn.addEventListener('click', () => {
      const updated = store.toggleTaskStarred(task.id);
      if (editingTaskId === task.id && taskDialog.open) {
        const detailStarBtn = document.getElementById('detailStarBtn') as HTMLButtonElement | null;
        if (detailStarBtn) {
          setDetailStarButtonState(detailStarBtn, updated.starred, store.locale);
        }
      }
      render();
    });

    let selectCheckbox: HTMLInputElement | null = null;
    if (selectionMode && !isSuggestion) {
      if (selectedTaskIds.has(task.id)) {
        li.classList.add('is-selected');
      }
      selectCheckbox = document.createElement('input');
      selectCheckbox.type = 'checkbox';
      selectCheckbox.className = 'task-select-checkbox';
      selectCheckbox.checked = selectedTaskIds.has(task.id);
      selectCheckbox.disabled = readOnly;
      selectCheckbox.setAttribute('aria-label', task.title);
      selectCheckbox.addEventListener('change', () => {
        if (selectCheckbox?.checked) {
          selectedTaskIds.add(task.id);
        } else {
          selectedTaskIds.delete(task.id);
        }
        render();
      });
    }

    if (!selectionMode && !isSuggestion && editingTaskId === task.id && taskDialog.open) {
      li.classList.add('is-inspector-active');
    }

    let removeMyDayBtn: HTMLButtonElement | null = null;
    if (
      !isSuggestion &&
      !selectionMode &&
      activeView === 'my-day' &&
      task.myDayDate === today &&
      !readOnly
    ) {
      removeMyDayBtn = document.createElement('button');
      removeMyDayBtn.type = 'button';
      removeMyDayBtn.className = 'task-remove-myday-btn';
      removeMyDayBtn.textContent = '×';
      removeMyDayBtn.title = t(store.locale, 'myDay.removeFromMyDay');
      removeMyDayBtn.setAttribute(
        'aria-label',
        `${t(store.locale, 'myDay.removeFromMyDay')}: ${task.title}`,
      );
      removeMyDayBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        store.toggleTaskMyDay(task.id, getLocalIsoDate());
        if (editingTaskId === task.id && taskDialog.open) {
          openTaskDetail(task.id);
        }
        render();
      });
    }

    const trailingActions = document.createElement('div');
    trailingActions.className = 'task-trailing-actions';
    if (removeMyDayBtn) {
      trailingActions.append(removeMyDayBtn, starBtn);
    } else {
      trailingActions.append(starBtn);
    }
    const leadingControl = selectCheckbox ?? taskDragHandle;
    li.classList.toggle('has-leading-control', Boolean(leadingControl));
    if (leadingControl) {
      li.append(leadingControl, leftBtn, mainCol, trailingActions);
    } else {
      li.append(leftBtn, mainCol, trailingActions);
    }
    return li;
  }

  function createTrashRowElement(
    entry: { kind: 'list'; item: TaskList } | { kind: 'task'; item: TaskItem },
  ): HTMLLIElement {
    const li = document.createElement('li');
    li.className = 'task-row';

    const spacer = document.createElement('span');
    spacer.className = 'nav-glyph';
    spacer.setAttribute('aria-hidden', 'true');
    spacer.textContent = entry.kind === 'list' ? '▤' : '○';

    const mainDiv = document.createElement('div');
    mainDiv.className = 'task-main-btn';
    const titleSpan = document.createElement('span');
    titleSpan.className = 'task-title';
    titleSpan.textContent = entry.item.title;
    mainDiv.appendChild(titleSpan);

    const metaParts: string[] = [];
    if (entry.kind === 'list') {
      metaParts.push(t(store.locale, 'trash.listBadge'));
    }
    if (entry.item.deletedAt) {
      metaParts.push(formatShortDate(entry.item.deletedAt.slice(0, 10)));
    }
    if (metaParts.length > 0) {
      const metaDiv = document.createElement('div');
      metaDiv.className = 'task-meta';
      metaDiv.textContent = metaParts.join(' · ');
      mainDiv.appendChild(metaDiv);
    }

    const actionsDiv = document.createElement('div');
    actionsDiv.className = 'trash-row-actions';

    const restoreBtn = document.createElement('button');
    restoreBtn.type = 'button';
    restoreBtn.className = 'btn-secondary btn-compact';
    restoreBtn.textContent = t(store.locale, 'trash.restoreBtn');
    restoreBtn.addEventListener('click', () => {
      if (entry.kind === 'list') {
        store.restoreList(entry.item.id);
      } else {
        store.restoreTask(entry.item.id);
      }
      showToast(t(store.locale, 'toast.restored'));
      render();
    });

    const permDeleteBtn = document.createElement('button');
    permDeleteBtn.type = 'button';
    permDeleteBtn.className = 'btn-ghost btn-compact';
    permDeleteBtn.textContent = '×';
    permDeleteBtn.title = t(store.locale, 'trash.deletePermanentBtn');
    permDeleteBtn.setAttribute('aria-label', t(store.locale, 'trash.deletePermanentBtn'));
    permDeleteBtn.addEventListener('click', () => {
      if (entry.kind === 'list') {
        store.permanentlyDeleteList(entry.item.id);
      } else {
        store.permanentlyDeleteTask(entry.item.id);
      }
      render();
    });

    actionsDiv.append(restoreBtn, permDeleteBtn);
    li.append(spacer, mainDiv, actionsDiv);
    return li;
  }

  function applyThemePreference(theme: PlinglistTheme): void {
    const normalized = normalizeThemePreference(theme);
    const existingMeta = document.getElementById('explicitThemeColorMeta') as HTMLMetaElement | null;
    if (normalized === 'system') {
      document.documentElement.removeAttribute('data-theme');
      existingMeta?.remove();
      return;
    }
    document.documentElement.setAttribute('data-theme', normalized);
    const color = normalized === 'oled' ? '#000000' : normalized === 'dark' ? '#131615' : '#f2f5f4';
    if (existingMeta) {
      existingMeta.content = color;
    } else {
      const meta = document.createElement('meta');
      meta.id = 'explicitThemeColorMeta';
      meta.name = 'theme-color';
      meta.content = color;
      document.head.append(meta);
    }
  }

  const getActiveListsWithEffectiveFolders = (): TaskList[] =>
    store.getActiveLists().map((l) => ({ ...l, folder: store.getEffectiveListFolder(l) }));

  function render(): void {
    if (recentlyCompletedTimer !== null) {
      window.clearTimeout(recentlyCompletedTimer);
      recentlyCompletedTimer = null;
    }
    applyThemePreference(store.preferences.theme);
    applyTranslations();
    if (store.lastStorageError) {
      if (!storageErrorNotified) {
        storageErrorNotified = true;
        showToast(t(store.locale, 'toast.storageWarning'));
      }
    } else {
      storageErrorNotified = false;
    }
    const today = getLocalIsoDate();
    const activeLists = store.getActiveLists();
    const customLists = store.getCustomLists();
    const defaultTasksId = store.getDefaultTasksListId();
    if (!activeLists.some((l) => l.id === activeListId)) {
      activeListId = customLists[0]?.id ?? defaultTasksId;
    }
    const listTitleById = new Map(activeLists.map((l) => [l.id, l.title]));
    syncUrlState();

    const availableFolders = store.getListFolders();
    const activeFolderFocus = normalizeFolderFocusFilter(
      store.preferences.folderFocus,
      availableFolders,
    );
    if (activeFolderFocus !== (store.preferences.folderFocus ?? '')) {
      store.setPreferences({ folderFocus: activeFolderFocus });
    }
    const parsedFolderFocus = parseFolderFocusFilter(activeFolderFocus, availableFolders);
    const formatFolderFocusLabel = (): string => {
      if (parsedFolderFocus.mode === 'only') {
        return t(store.locale, 'focus.onlyPrefix').replace('{folder}', parsedFolderFocus.folder);
      }
      if (parsedFolderFocus.mode === 'exclude') {
        return t(store.locale, 'focus.excludePrefix').replace('{folder}', parsedFolderFocus.folder);
      }
      return '';
    };
    const listMetaById = new Map(
      activeLists.map((l) => [l.id, { title: l.title, folder: store.getEffectiveListFolder(l) }]),
    );
    const focusedTasks = filterTasksByFolderFocus(
      store.tasks,
      activeLists.map((l) => ({ id: l.id, folder: store.getEffectiveListFolder(l) })),
      activeFolderFocus,
    );

    const myDayItems = getMyDayTasks(
      focusedTasks,
      today,
      store.preferences.autoAddDueTodayToMyDay,
    );
    const starredItems = getStarredTasks(focusedTasks);
    const plannedItems = filterPlannedTasks(focusedTasks, activePlannedFilter, today);
    const allPlannedCount = getPlannedTasks(focusedTasks).length;
    const allItems = getAllOpenTasks(focusedTasks);
    const assignedItems = getAssignedTasks(focusedTasks, store.preferences.displayName);
    const systemTasksItems = getListTasks(store.tasks, defaultTasksId);
    const suggestions = getMyDaySuggestions(
      focusedTasks,
      today,
      store.preferences.autoAddDueTodayToMyDay,
    );

    const openStarredCount = starredItems.length;
    const openPlannedCount = allPlannedCount;
    const openAllCount = allItems.length;
    const openAssignedCount = assignedItems.length;
    const openSystemTasksCount = systemTasksItems.filter((item) => !item.completed).length;
    const deletedLists = store.getDeletedLists();
    const deletedTasks = store.getDeletedTasks();
    const trashCount = deletedLists.length + deletedTasks.length;

    (document.getElementById('countMyDay') as HTMLElement).textContent = String(
      myDayItems.filter((item) => !item.completed).length,
    );
    (document.getElementById('countStarred') as HTMLElement).textContent = String(openStarredCount);
    (document.getElementById('countPlanned') as HTMLElement).textContent = String(openPlannedCount);
    (document.getElementById('countAll') as HTMLElement).textContent = String(openAllCount);
    (document.getElementById('countTasks') as HTMLElement).textContent = String(openSystemTasksCount);
    const countAssignedEl = document.getElementById('countAssigned');
    if (countAssignedEl) countAssignedEl.textContent = String(openAssignedCount);
    const countTrashEl = document.getElementById('countTrash');
    if (countTrashEl) countTrashEl.textContent = String(trashCount);

    const navStarred = document.getElementById('navSmartStarred') as HTMLButtonElement | null;
    const navPlanned = document.getElementById('navSmartPlanned') as HTMLButtonElement | null;
    const navAll = document.getElementById('navSmartAll') as HTMLButtonElement | null;
    const navAssigned = document.getElementById('navSmartAssigned') as HTMLButtonElement | null;
    const navTrash = document.getElementById('navSmartTrash') as HTMLButtonElement | null;
    const hideStarred =
      store.preferences.autoHideEmptySmartLists &&
      openStarredCount === 0 &&
      activeView !== 'starred';
    const hidePlanned =
      store.preferences.autoHideEmptySmartLists &&
      openPlannedCount === 0 &&
      activeView !== 'planned';
    if (navStarred) {
      navStarred.hidden = hideStarred;
    }
    if (navPlanned) {
      navPlanned.hidden = hidePlanned;
    }
    if (navAll) {
      const hiddenByPref = !store.preferences.showAllSmartList;
      const hiddenByEmpty = store.preferences.autoHideEmptySmartLists && openAllCount === 0;
      navAll.hidden = (hiddenByPref || hiddenByEmpty) && activeView !== 'all';
    }
    if (navAssigned) {
      navAssigned.hidden =
        openAssignedCount === 0 &&
        !store.preferences.displayName.trim() &&
        activeView !== 'assigned';
    }
    if (navTrash) {
      navTrash.hidden =
        store.preferences.autoHideEmptySmartLists && trashCount === 0 && activeView !== 'trash';
    }

    const mobileStarredTab = document.querySelector<HTMLButtonElement>('[data-mobile-view="starred"]');
    const mobilePlannedTab = document.querySelector<HTMLButtonElement>('[data-mobile-view="planned"]');
    if (mobileStarredTab) mobileStarredTab.hidden = hideStarred;
    if (mobilePlannedTab) mobilePlannedTab.hidden = hidePlanned;

    document.querySelectorAll<HTMLButtonElement>('.sidebar .nav-item[data-view]').forEach((btn) => {
      const isCurrent = btn.dataset.view === activeView;
      btn.setAttribute('aria-current', isCurrent ? 'page' : 'false');
    });

    document.querySelectorAll<HTMLButtonElement>('[data-mobile-view]').forEach((btn) => {
      const isCurrent = btn.dataset.mobileView === activeView;
      btn.setAttribute('aria-current', isCurrent ? 'page' : 'false');
    });
    syncMobileListsTabCurrent();

    const sidebarScrollBody = document.querySelector<HTMLElement>('.sidebar-scroll-body');
    const prevSidebarScrollTop = sidebarScrollBody?.scrollTop ?? 0;
    const listsNav = document.getElementById('customListsNav') as HTMLElement;
    const folderDatalist = document.getElementById('folderSuggestionsList');
    if (folderDatalist) {
      folderDatalist.replaceChildren(
        ...store.getListFolders().map((name) => {
          const opt = document.createElement('option');
          opt.value = name;
          return opt;
        }),
      );
    }
    if (sidebarTouchScrolling && listsNav.children.length > 0) {
      deferredSidebarListsRender = true;
    } else {
      deferredSidebarListsRender = false;
      listsNav.replaceChildren();
    let suppressNextListClick = false;
    const clearDropTargets = (): void => {
      document.querySelectorAll('.is-drop-target').forEach((el) => {
        el.classList.remove('is-drop-target');
      });
    };
    const resolveListDropTarget = (
      x: number,
      y: number,
    ):
      | { kind: 'list'; el: HTMLElement; listId: string }
      | { kind: 'folder'; el: HTMLElement; folderName: string }
      | { kind: 'root'; el: HTMLElement }
      | null => {
      const hit = document.elementFromPoint(x, y);
      if (!hit) return null;
      const listBtn = hit.closest<HTMLElement>('.nav-item[data-list-id]');
      if (listBtn?.dataset.listId) {
        return { kind: 'list', el: listBtn, listId: listBtn.dataset.listId };
      }
      const folderSummary = hit.closest<HTMLElement>('.list-folder-summary[data-folder-name]');
      if (folderSummary?.dataset.folderName) {
        return { kind: 'folder', el: folderSummary, folderName: folderSummary.dataset.folderName };
      }
      const heading = hit.closest<HTMLElement>('#customListsHeading');
      if (heading) {
        return { kind: 'root', el: heading };
      }
      return null;
    };

    const createCustomListNavButton = (list: TaskList): HTMLButtonElement => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nav-item';
      btn.dataset.listId = list.id;
      btn.draggable = true;
      btn.setAttribute(
        'aria-current',
        activeView === 'lists' && activeListId === list.id ? 'page' : 'false',
      );
      btn.addEventListener('dragstart', (event) => {
        draggedTaskId = null;
        draggedListId = list.id;
        btn.classList.add('is-dragging');
        event.dataTransfer?.setData('text/plain', list.id);
      });
      btn.addEventListener('dragend', () => {
        draggedListId = null;
        btn.classList.remove('is-dragging');
        clearDropTargets();
      });
      btn.addEventListener('dragover', (event) => {
        if (draggedListId && draggedListId !== list.id) {
          event.preventDefault();
          btn.classList.add('is-drop-target');
        }
      });
      btn.addEventListener('dragleave', () => {
        btn.classList.remove('is-drop-target');
      });
      btn.addEventListener('drop', (event) => {
        event.preventDefault();
        btn.classList.remove('is-drop-target');
        const sourceId = draggedListId;
        draggedListId = null;
        if (sourceId && sourceId !== list.id && store.moveListOrder(sourceId, list.id)) {
          render();
        }
      });

      const listDragHandle = createDragHandleElement();
      let lastTouchX = 0;
      let lastTouchY = 0;
      listDragHandle.addEventListener(
        'touchstart',
        (event) => {
          if (event.touches.length !== 1) return;
          const touch = event.touches[0];
          lastTouchX = touch.clientX;
          lastTouchY = touch.clientY;
          draggedTaskId = null;
          draggedListId = list.id;
          suppressNextListClick = true;
          btn.classList.add('is-dragging');
          navigator.vibrate?.(10);
        },
        { passive: true },
      );
      listDragHandle.addEventListener(
        'touchmove',
        (event) => {
          if (draggedListId !== list.id || event.touches.length !== 1) return;
          event.preventDefault();
          const touch = event.touches[0];
          lastTouchX = touch.clientX;
          lastTouchY = touch.clientY;
          clearDropTargets();
          const target = resolveListDropTarget(lastTouchX, lastTouchY);
          if (target && (target.kind !== 'list' || target.listId !== list.id)) {
            target.el.classList.add('is-drop-target');
          }
        },
        { passive: false },
      );
      const finishTouchListDrag = (event: TouchEvent): void => {
        if (draggedListId !== list.id) return;
        const endTouch = event.changedTouches[0];
        const dropX = endTouch ? endTouch.clientX : lastTouchX;
        const dropY = endTouch ? endTouch.clientY : lastTouchY;
        const target = resolveListDropTarget(dropX, dropY);
        draggedListId = null;
        btn.classList.remove('is-dragging');
        clearDropTargets();
        window.setTimeout(() => {
          suppressNextListClick = false;
        }, 300);
        if (!target) return;
        if (target.kind === 'list' && target.listId !== list.id) {
          if (store.moveListOrder(list.id, target.listId)) render();
        } else if (target.kind === 'folder') {
          if (store.setListFolder(list.id, target.folderName)) render();
        } else if (target.kind === 'root') {
          if (store.setListFolder(list.id, null)) render();
        }
      };
      listDragHandle.addEventListener('touchend', finishTouchListDrag);
      listDragHandle.addEventListener('touchcancel', finishTouchListDrag);

      const labelWrap = document.createElement('span');
      labelWrap.className = 'nav-label-wrap';
      const glyphSpan = document.createElement('span');
      glyphSpan.className = 'nav-glyph';
      glyphSpan.setAttribute('aria-hidden', 'true');
      glyphSpan.appendChild(createCustomListGlyphSvg(list.shared));

      const labelSpan = document.createElement('span');
      labelSpan.className = 'nav-label';
      labelSpan.textContent = list.shared
        ? `${list.title} (${t(store.locale, 'list.sharedBadge')})`
        : list.title;
      labelWrap.append(listDragHandle, glyphSpan, labelSpan);

      const countSpan = document.createElement('span');
      countSpan.className = 'nav-count';
      countSpan.textContent = String(
        getListTasks(store.tasks, list.id).filter((item) => !item.completed).length,
      );

      btn.append(labelWrap, countSpan);
      btn.addEventListener('click', () => {
        if (suppressNextListClick) {
          suppressNextListClick = false;
          return;
        }
        if (taskDialog.open && taskDialog.classList.contains('is-docked')) {
          closeTaskDetailInspector();
        }
        activeView = 'lists';
        activeListId = list.id;
        closeMobileDrawer();
        render();
      });
      return btn;
    };

    const listsByFolder = new Map<string, TaskList[]>();
    const ungroupedLists: TaskList[] = [];
    for (const list of customLists) {
      const folderName = store.getEffectiveListFolder(list);
      if (folderName) {
        const group = listsByFolder.get(folderName) ?? [];
        group.push(list);
        listsByFolder.set(folderName, group);
      } else {
        ungroupedLists.push(list);
      }
    }
    const collapsedFolderSet = new Set(
      (store.preferences.collapsedFolders ?? []).map((f) => f.trim().toLowerCase()),
    );
    for (const [folderName, folderLists] of listsByFolder.entries()) {
      const details = document.createElement('details');
      details.className = 'list-folder';
      details.open = !collapsedFolderSet.has(folderName.toLowerCase());
      details.addEventListener('toggle', () => {
        const currentCollapsed = new Set(
          (store.preferences.collapsedFolders ?? []).map((f) => f.trim()),
        );
        const existingMatch = Array.from(currentCollapsed).find(
          (f) => f.toLowerCase() === folderName.toLowerCase(),
        );
        if (details.open) {
          if (existingMatch) {
            currentCollapsed.delete(existingMatch);
            store.setPreferences({ collapsedFolders: Array.from(currentCollapsed) });
          }
        } else if (!existingMatch) {
          currentCollapsed.add(folderName);
          store.setPreferences({ collapsedFolders: Array.from(currentCollapsed) });
        }
      });

      const summary = document.createElement('summary');
      summary.className = 'list-folder-summary';
      summary.dataset.folderName = folderName;

      const summaryTitle = document.createElement('span');
      summaryTitle.className = 'nav-label';
      summaryTitle.textContent = folderName;

      const editFolderBtn = document.createElement('button');
      editFolderBtn.type = 'button';
      editFolderBtn.className = 'btn-icon btn-icon-ghost list-folder-edit-btn';
      editFolderBtn.setAttribute('aria-label', `${t(store.locale, 'list.renameFolderTitle')}: ${folderName}`);
      editFolderBtn.title = t(store.locale, 'list.renameFolderTitle');
      const editSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      editSvg.setAttribute('width', '13');
      editSvg.setAttribute('height', '13');
      editSvg.setAttribute('viewBox', '0 0 24 24');
      editSvg.setAttribute('fill', 'none');
      editSvg.setAttribute('stroke', 'currentColor');
      editSvg.setAttribute('stroke-width', '2');
      editSvg.setAttribute('stroke-linecap', 'round');
      editSvg.setAttribute('stroke-linejoin', 'round');
      editSvg.setAttribute('aria-hidden', 'true');
      const p1 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p1.setAttribute('d', 'M12 20h9');
      const p2 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p2.setAttribute('d', 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z');
      editSvg.append(p1, p2);
      editFolderBtn.appendChild(editSvg);
      editFolderBtn.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        editingFolderName = folderName;
        const folderInput = document.getElementById('renameFolderInput') as HTMLInputElement | null;
        if (folderInput) folderInput.value = folderName;
        renameFolderDialog?.showModal();
      });

      summary.append(summaryTitle, editFolderBtn);

      summary.addEventListener('dragover', (event) => {
        if (draggedListId) {
          event.preventDefault();
          summary.classList.add('is-drop-target');
        }
      });
      summary.addEventListener('dragleave', () => {
        summary.classList.remove('is-drop-target');
      });
      summary.addEventListener('drop', (event) => {
        event.preventDefault();
        summary.classList.remove('is-drop-target');
        const sourceId = draggedListId;
        draggedListId = null;
        if (sourceId && store.setListFolder(sourceId, folderName)) {
          render();
        }
      });
      const itemsWrap = document.createElement('div');
      itemsWrap.className = 'list-folder-items';
      for (const list of folderLists) {
        itemsWrap.appendChild(createCustomListNavButton(list));
      }
      details.append(summary, itemsWrap);
      listsNav.appendChild(details);
    }
    for (const list of ungroupedLists) {
      listsNav.appendChild(createCustomListNavButton(list));
    }
    if (sidebarScrollBody) {
      sidebarScrollBody.scrollTop = prevSidebarScrollTop;
    }
    }

    const viewTitle = document.getElementById('viewTitle') as HTMLElement;
    const viewSubtitle = document.getElementById('viewSubtitle') as HTMLElement;
    const suggestionsSection = document.getElementById('suggestionsSection') as HTMLElement;
    const currentList =
      activeView === 'lists' ? customLists.find((l) => l.id === activeListId) : undefined;
    const isCustomList = Boolean(currentList);
    const isForeignList = Boolean(currentList && store.isForeignJoinedList(currentList));
    const isReadOnlyList = Boolean(currentList && currentList.accessRole === 'viewer');
    const renameListBtn = document.getElementById('renameListBtn') as HTMLButtonElement | null;
    const copyChecklistBtn = document.getElementById('copyChecklistBtn') as HTMLButtonElement | null;
    const duplicateListBtn = document.getElementById('duplicateListBtn') as HTMLButtonElement | null;
    const deleteListBtn = document.getElementById('deleteListBtn') as HTMLButtonElement | null;
    const shareListBtn = document.getElementById('shareListBtn') as HTMLButtonElement | null;
    const emptyTrashBtn = document.getElementById('emptyTrashBtn') as HTMLButtonElement | null;
    const folderFocusSelect = document.getElementById('folderFocusSelect') as HTMLSelectElement | null;
    const viewSortSelect = document.getElementById('viewSortSelect') as HTMLSelectElement | null;
    const plannedFilterBar = document.getElementById('plannedFilterBar') as HTMLElement | null;
    const isSmartFocusView =
      activeView === 'my-day' ||
      activeView === 'starred' ||
      activeView === 'planned' ||
      activeView === 'all' ||
      activeView === 'assigned';
    if (renameListBtn) {
      renameListBtn.hidden = !isCustomList;
    }
    if (duplicateListBtn) {
      duplicateListBtn.hidden = !isCustomList || isForeignList;
    }
    if (shareListBtn) {
      shareListBtn.hidden = activeView === 'trash' || (isCustomList && isForeignList);
    }
    const pairPromptBanner = document.getElementById('pairPromptBanner') as HTMLElement | null;
    if (pairPromptBanner) {
      pairPromptBanner.hidden =
        activeView === 'trash' ||
        !store.preferences.syncEnabled ||
        !isPairPromptEligible() ||
        isPairPromptDismissed();
    }
    if (folderFocusSelect) {
      folderFocusSelect.hidden = !isSmartFocusView || availableFolders.length === 0;
      if (!folderFocusSelect.hidden) {
        const options: HTMLOptionElement[] = [];
        const allOpt = document.createElement('option');
        allOpt.value = '';
        allOpt.textContent = t(store.locale, 'focus.all');
        options.push(allOpt);
        for (const folder of availableFolders) {
          const onlyOpt = document.createElement('option');
          onlyOpt.value = `folder:${folder}`;
          onlyOpt.textContent = t(store.locale, 'focus.onlyPrefix').replace('{folder}', folder);
          options.push(onlyOpt);
        }
        for (const folder of availableFolders) {
          const excludeOpt = document.createElement('option');
          excludeOpt.value = `exclude:${folder}`;
          excludeOpt.textContent = t(store.locale, 'focus.excludePrefix').replace('{folder}', folder);
          options.push(excludeOpt);
        }
        folderFocusSelect.replaceChildren(...options);
        folderFocusSelect.value = activeFolderFocus;
      }
    }
    if (viewSortSelect) {
      viewSortSelect.hidden = activeView === 'trash';
      viewSortSelect.value = activeSortMode;
    }
    const headerMoreBtn = document.getElementById('headerMoreBtn') as HTMLButtonElement | null;
    if (headerMoreBtn) {
      const hasActiveHeaderFilter =
        (isSmartFocusView && availableFolders.length > 0 && activeFolderFocus !== '') ||
        (activeView !== 'trash' && activeSortMode !== 'default');
      headerMoreBtn.dataset.hasActiveFilter = String(hasActiveHeaderFilter);
    }
    if (plannedFilterBar) {
      plannedFilterBar.hidden = activeView !== 'planned';
      plannedFilterBar.querySelectorAll<HTMLButtonElement>('[data-planned-filter]').forEach((btn) => {
        const filterId = (btn.dataset.plannedFilter as PlannedFilterId | undefined) ?? 'all';
        btn.setAttribute('aria-pressed', String(filterId === activePlannedFilter));
        const countEl = btn.querySelector<HTMLElement>('.filter-chip-count');
        if (countEl && !plannedFilterBar.hidden) {
          const count = filterPlannedTasks(focusedTasks, filterId, today).length;
          countEl.textContent = String(count);
          countEl.hidden = count === 0;
        }
      });
    }
    if (deleteListBtn) {
      deleteListBtn.hidden = !isCustomList;
      const deleteLabel = isForeignList
        ? t(store.locale, 'list.leaveBtn')
        : t(store.locale, 'list.delete');
      deleteListBtn.setAttribute('aria-label', deleteLabel);
      deleteListBtn.title = deleteLabel;
    }
    if (emptyTrashBtn) {
      emptyTrashBtn.hidden = activeView !== 'trash' || trashCount === 0;
    }

  const addTaskFormEl = document.getElementById('addTaskForm') as HTMLFormElement | null;
    if (addTaskFormEl) {
      addTaskFormEl.hidden = activeView === 'trash' || isReadOnlyList;
    }
    const newTaskListSelect = document.getElementById('newTaskListSelect') as HTMLSelectElement | null;
    if (newTaskListSelect) {
      const showQuickAddListSelect = activeView !== 'trash' && activeView !== 'lists';
      newTaskListSelect.hidden = !showQuickAddListSelect;
      if (showQuickAddListSelect) {
        populateWritableListSelect(newTaskListSelect);
        const defaultTargetId = resolveQuickAddTargetListId({
          activeView,
          activeListId,
          defaultTasksListId: store.getDefaultTasksListId(),
          lists: getActiveListsWithEffectiveFolders(),
          folderFocus: store.preferences.folderFocus,
        });
        const hasValidSelection =
          quickAddSelectedListId !== null &&
          store.lists.some(
            (list) =>
              list.id === quickAddSelectedListId &&
              list.deletedAt === null &&
              !store.isReadOnlyList(list.id),
          );
        newTaskListSelect.value = hasValidSelection ? quickAddSelectedListId! : defaultTargetId;
      }
    }

    let visibleTasks: TaskItem[] = [];
    suggestionsSection.hidden = activeView !== 'my-day' || suggestions.length === 0;
    if (suggestionsSection.hidden) {
      const sugDetails = document.getElementById('suggestionsDetails') as HTMLDetailsElement | null;
      if (sugDetails) sugDetails.open = false;
    }

    const toggleSelectModeBtn = document.getElementById('toggleSelectModeBtn') as HTMLButtonElement | null;
    if (activeView === 'trash') {
      if (selectionMode) {
        selectionMode = false;
        selectedTaskIds.clear();
      }
      if (toggleSelectModeBtn) {
        toggleSelectModeBtn.hidden = true;
        toggleSelectModeBtn.setAttribute('aria-pressed', 'false');
      }
      renderBatchActionBar();
      if (toggleSearchBtn) {
        toggleSearchBtn.hidden = false;
        const showTrashSearch = searchExpanded || searchQuery.trim().length > 0;
        toggleSearchBtn.setAttribute('aria-expanded', String(showTrashSearch));
        toggleSearchBtn.setAttribute('aria-pressed', String(showTrashSearch));
        if (searchRowEl) searchRowEl.hidden = !showTrashSearch;
        if (clearSearchBtn) clearSearchBtn.hidden = !showTrashSearch;
      }
      if (copyChecklistBtn) copyChecklistBtn.hidden = true;
      if (emptySearchRescueRow) emptySearchRescueRow.hidden = true;
      lastRenderedOpenTasks = [];
      lastRenderedCompletedTasks = [];
      viewTitle.textContent = t(store.locale, 'nav.trash');
      viewSubtitle.textContent = t(store.locale, 'trash.subtitle');
      viewSubtitle.hidden = false;

      const normalizedTrashQuery = normalizeSearchText(searchQuery);
      const filteredDeletedLists = normalizedTrashQuery
        ? deletedLists.filter((l) =>
            normalizeSearchText(l.title).includes(normalizedTrashQuery),
          )
        : deletedLists;
      const filteredDeletedTasks = searchQuery.trim()
        ? filterTasksByQuery(deletedTasks, searchQuery, { listMetaById })
        : deletedTasks;

      if (editingTaskId && !store.tasks.some((item) => item.id === editingTaskId && item.deletedAt === null)) {
        editingTaskId = null;
        if (taskDialog.classList.contains('is-docked')) {
          closeDockedTaskDialog();
        } else {
          taskDialog.setAttribute('closedby', 'any');
          appShellEl?.classList.remove('has-detail-pane');
          if (taskDialog.open) {
            suppressDetailCloseCommit = true;
            taskDialog.close();
            suppressDetailCloseCommit = false;
          }
        }
      } else if (taskDialog.open && taskDialog.classList.contains('is-docked')) {
        commitTaskDetailEdits();
        editingTaskId = null;
        closeDockedTaskDialog();
      }

    const activeListEl = document.getElementById('activeTasksList') as HTMLUListElement;
      const trashRows: HTMLLIElement[] = [
        ...filteredDeletedLists.map((list) => createTrashRowElement({ kind: 'list', item: list })),
        ...filteredDeletedTasks.map((task) => createTrashRowElement({ kind: 'task', item: task })),
      ];
      activeListEl.replaceChildren(...trashRows);

      const emptyEl = document.getElementById('emptyStateText') as HTMLElement;
      emptyEl.hidden = trashRows.length > 0;
      emptyEl.textContent = t(store.locale, 'trash.empty');

      const completedSection = document.getElementById('completedSection') as HTMLElement;
      completedSection.hidden = true;
      (document.getElementById('completedTasksList') as HTMLUListElement).replaceChildren();
      return;
    }

    const folderFocusSubtitle = formatFolderFocusLabel();
    if (activeView === 'my-day') {
      viewTitle.textContent = t(store.locale, 'nav.myDay');
      const dateStr = new Intl.DateTimeFormat(LOCALE_META[store.locale]?.bcp47 ?? 'en-US', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }).format(new Date());
      viewSubtitle.textContent = folderFocusSubtitle ? `${dateStr} · ${folderFocusSubtitle}` : dateStr;
      visibleTasks = myDayItems;
    } else if (activeView === 'starred') {
      viewTitle.textContent = t(store.locale, 'nav.starred');
      viewSubtitle.textContent = folderFocusSubtitle;
      visibleTasks = starredItems;
    } else if (activeView === 'planned') {
      viewTitle.textContent = t(store.locale, 'nav.planned');
      viewSubtitle.textContent = folderFocusSubtitle;
      visibleTasks = plannedItems;
    } else if (activeView === 'all') {
      viewTitle.textContent = t(store.locale, 'nav.all');
      viewSubtitle.textContent = folderFocusSubtitle;
      visibleTasks = allItems;
    } else if (activeView === 'tasks') {
      viewTitle.textContent = t(store.locale, 'nav.tasks');
      viewSubtitle.textContent = '';
      visibleTasks = systemTasksItems;
    } else if (activeView === 'assigned') {
      viewTitle.textContent = t(store.locale, 'nav.assigned');
      const handle = store.preferences.displayName.trim()
        ? `@${store.preferences.displayName.trim().replace(/^@+/, '')}`
        : '';
      viewSubtitle.textContent = [handle, folderFocusSubtitle].filter(Boolean).join(' · ');
      visibleTasks = assignedItems;
    } else {
      viewTitle.textContent = currentList?.title ?? t(store.locale, 'nav.lists');
      const effectiveFolder = currentList ? store.getEffectiveListFolder(currentList) ?? '' : '';
      const folderPrefix = effectiveFolder ? `${effectiveFolder} · ` : '';
      viewSubtitle.textContent = isReadOnlyList
        ? `${folderPrefix}${t(store.locale, 'list.sharedBadge')} · ${t(store.locale, 'list.readOnlyBadge')}`
        : currentList?.shared
          ? `${folderPrefix}${t(store.locale, 'list.sharedBadge')}`
          : effectiveFolder;
      visibleTasks = currentList ? getListTasks(store.tasks, currentList.id) : [];
    }
    viewSubtitle.hidden = viewSubtitle.textContent.length === 0;

    const suggestionsList = document.getElementById('suggestionsList') as HTMLUListElement;
    suggestionsList.replaceChildren(
      ...suggestions.map((item) => createTaskElement(item, true, listTitleById)),
    );
    (document.getElementById('suggestionsCount') as HTMLElement).textContent = String(
      suggestions.length,
    );
    const sugSummary = summarizeMyDaySuggestions(
      focusedTasks,
      today,
      store.preferences.autoAddDueTodayToMyDay,
    );
    const suggestionsBreakdown = document.getElementById('suggestionsBreakdown') as HTMLElement | null;
    const suggestionsOverdueBadge = document.getElementById(
      'suggestionsOverdueBadge',
    ) as HTMLElement | null;
    const suggestionsDueTodayBadge = document.getElementById(
      'suggestionsDueTodayBadge',
    ) as HTMLElement | null;
    const suggestionsBulkRow = document.getElementById('suggestionsBulkRow') as HTMLElement | null;
    const addAllOverdueSuggestionsBtn = document.getElementById(
      'addAllOverdueSuggestionsBtn',
    ) as HTMLButtonElement | null;
    const addAllSuggestionsBtn = document.getElementById(
      'addAllSuggestionsBtn',
    ) as HTMLButtonElement | null;
    if (suggestionsOverdueBadge) {
      suggestionsOverdueBadge.hidden = sugSummary.overdueCount === 0;
      suggestionsOverdueBadge.textContent = `${sugSummary.overdueCount} ${t(store.locale, 'planned.filterOverdue')}`;
    }
    if (suggestionsDueTodayBadge) {
      suggestionsDueTodayBadge.hidden = sugSummary.dueTodayCount === 0;
      suggestionsDueTodayBadge.textContent = `${sugSummary.dueTodayCount} ${t(store.locale, 'planned.filterToday')}`;
    }
    if (suggestionsBreakdown) {
      suggestionsBreakdown.hidden =
        sugSummary.overdueCount === 0 && sugSummary.dueTodayCount === 0;
    }
    if (addAllOverdueSuggestionsBtn) {
      addAllOverdueSuggestionsBtn.hidden = sugSummary.overdueCount === 0;
      addAllOverdueSuggestionsBtn.textContent = `+ ${t(store.locale, 'planned.filterOverdue')} (${sugSummary.overdueCount})`;
    }
    if (addAllSuggestionsBtn) {
      addAllSuggestionsBtn.hidden = sugSummary.totalCount <= 1;
      addAllSuggestionsBtn.textContent = `+ ${t(store.locale, 'nav.all')} (${sugSummary.totalCount})`;
    }
    if (suggestionsBulkRow) {
      suggestionsBulkRow.hidden =
        sugSummary.overdueCount === 0 && sugSummary.totalCount <= 1;
    }

    const hasSearch = searchQuery.trim().length > 0;
    const showSearch = searchExpanded || hasSearch;
    if (toggleSearchBtn) {
      toggleSearchBtn.hidden = false;
      toggleSearchBtn.setAttribute('aria-expanded', String(showSearch));
      toggleSearchBtn.setAttribute('aria-pressed', String(showSearch));
      toggleSearchBtn.title = t(store.locale, 'search.toggle');
    }
    if (searchRowEl) searchRowEl.hidden = !showSearch;
    if (clearSearchBtn) clearSearchBtn.hidden = !showSearch;
    const searchPool = hasSearch ? focusedTasks.filter((t) => t.deletedAt === null) : visibleTasks;
    const filteredVisible = hasSearch
      ? filterTasksByQuery(searchPool, searchQuery, { listMetaById }).sort((a, b) => {
          if (activeView === 'lists') {
            const aHere = a.listId === activeListId ? 0 : 1;
            const bHere = b.listId === activeListId ? 0 : 1;
            if (aHere !== bHere) return aHere - bHere;
          }
          return 0;
        })
      : visibleTasks;

    const nowMs = Date.now();
    const sharedListIds = new Set(activeLists.filter((l) => l.shared).map((l) => l.id));
    const { openTasks, recentCompletedTasks, archivedCompletedTasks, nextExpiryDelayMs } =
      splitVisibleTasksForList(filteredVisible, {
        sharedListIds,
        nowMs,
        moveStarredToTop: store.preferences.moveStarredToTop,
        sortMode: activeSortMode,
      });
    const openTaskIds = openTasks.map((item) => item.id);
    visibleSelectableTaskIds = openTasks
      .filter((item) => !store.isReadOnlyList(item.listId))
      .map((item) => item.id);
    for (const selectedId of Array.from(selectedTaskIds)) {
      if (!visibleSelectableTaskIds.includes(selectedId)) {
        selectedTaskIds.delete(selectedId);
      }
    }
    if (toggleSelectModeBtn) {
      toggleSelectModeBtn.hidden = visibleSelectableTaskIds.length === 0;
      toggleSelectModeBtn.setAttribute('aria-pressed', String(selectionMode));
    }
    renderBatchActionBar();

    if (editingTaskId && !store.tasks.some((item) => item.id === editingTaskId && item.deletedAt === null)) {
      editingTaskId = null;
      if (taskDialog.classList.contains('is-docked')) {
        closeDockedTaskDialog();
      } else {
        appShellEl?.classList.remove('has-detail-pane');
        if (taskDialog.open) {
          suppressDetailCloseCommit = true;
          taskDialog.close();
          suppressDetailCloseCommit = false;
        }
      }
    }

    const activeListEl = document.getElementById('activeTasksList') as HTMLUListElement;
    const renderOpenTasksNodes = (): HTMLLIElement[] => {
      if (
        activeView === 'planned' &&
        activePlannedFilter === 'all' &&
        activeSortMode === 'default' &&
        !hasSearch &&
        openTasks.length > 0
      ) {
        const tomorrowIso = computeNextDueDate(today, 'daily');
        const weekEndIso = computeNextDueDate(today, 'weekly');
        const buckets: Array<{ key: TranslationKey; items: TaskItem[] }> = [
          { key: 'planned.filterOverdue', items: [] },
          { key: 'planned.filterToday', items: [] },
          { key: 'planned.filterTomorrow', items: [] },
          { key: 'planned.filterThisWeek', items: [] },
          { key: 'planned.filterLater', items: [] },
        ];
        for (const item of openTasks) {
          const due = item.dueDate ?? '';
          if (due < today) buckets[0].items.push(item);
          else if (due === today) buckets[1].items.push(item);
          else if (due === tomorrowIso) buckets[2].items.push(item);
          else if (due <= weekEndIso) buckets[3].items.push(item);
          else buckets[4].items.push(item);
        }
        const nodes: HTMLLIElement[] = [];
        for (const bucket of buckets) {
          if (bucket.items.length === 0) continue;
          const headerLi = document.createElement('li');
          headerLi.className = 'planned-group-header';
          headerLi.setAttribute('role', 'presentation');
          const heading = document.createElement('h2');
          heading.className = 'planned-group-title';
          heading.textContent = t(store.locale, bucket.key);
          headerLi.appendChild(heading);
          nodes.push(headerLi);
          nodes.push(
            ...bucket.items.map((item) => createTaskElement(item, false, listTitleById, openTaskIds)),
          );
        }
        return nodes;
      }
      return openTasks.map((item) => createTaskElement(item, false, listTitleById, openTaskIds));
    };
    const renderAllByListNodes = (): HTMLLIElement[] => {
      const orderedLists = store.getActiveLists();
      const bucketMap = new Map<string, { title: string; items: TaskItem[] }>();
      for (const list of orderedLists) {
        bucketMap.set(list.id, { title: list.title, items: [] });
      }
      for (const item of openTasks) {
        let bucket = bucketMap.get(item.listId);
        if (!bucket) {
          bucket = {
            title: listTitleById.get(item.listId) ?? t(store.locale, 'nav.tasks'),
            items: [],
          };
          bucketMap.set(item.listId, bucket);
        }
        bucket.items.push(item);
      }
      const nodes: HTMLLIElement[] = [];
      for (const bucket of bucketMap.values()) {
        if (bucket.items.length === 0) continue;
        const headerLi = document.createElement('li');
        headerLi.className = 'planned-group-header';
        headerLi.setAttribute('role', 'presentation');
        const heading = document.createElement('h2');
        heading.className = 'planned-group-title';
        heading.textContent = bucket.title;
        headerLi.appendChild(heading);
        nodes.push(headerLi);
        nodes.push(
          ...bucket.items.map((item) => createTaskElement(item, false, listTitleById, openTaskIds)),
        );
      }
      return nodes;
    };
    const allCompletedTasks = [...recentCompletedTasks, ...archivedCompletedTasks];
    lastRenderedOpenTasks = openTasks;
    lastRenderedCompletedTasks = allCompletedTasks;
    if (copyChecklistBtn) {
      copyChecklistBtn.hidden = openTasks.length === 0 && allCompletedTasks.length === 0;
    }
    const openNodes =
      activeView === 'all' &&
      activeSortMode === 'default' &&
      !hasSearch &&
      openTasks.length > 0
        ? renderAllByListNodes()
        : renderOpenTasksNodes();
    activeListEl.replaceChildren(
      ...openNodes,
      ...recentCompletedTasks.map((item) => createTaskElement(item, false, listTitleById)),
    );

    const emptyEl = document.getElementById('emptyStateText') as HTMLElement;
    emptyEl.hidden = openTasks.length > 0 || recentCompletedTasks.length > 0;
    emptyEl.textContent = hasSearch
      ? t(store.locale, 'task.emptySearch')
      : t(store.locale, 'task.emptyView');
    if (emptySearchRescueRow && createFromSearchBtn) {
      const canRescueAsTask =
        hasSearch &&
        openTasks.length === 0 &&
        recentCompletedTasks.length === 0 &&
        archivedCompletedTasks.length === 0 &&
        !isReadOnlyList;
      emptySearchRescueRow.hidden = !canRescueAsTask;
      if (canRescueAsTask) {
        createFromSearchBtn.textContent = t(store.locale, 'search.createFromQuery').replace(
          '{query}',
          searchQuery.trim(),
        );
      }
    }

    const completedSection = document.getElementById('completedSection') as HTMLElement;
    const completedListEl = document.getElementById('completedTasksList') as HTMLUListElement;
    const clearCompletedBtn = document.getElementById('clearCompletedBtn') as HTMLButtonElement | null;
    completedSection.hidden = archivedCompletedTasks.length === 0;
    if (clearCompletedBtn) {
      clearCompletedBtn.hidden =
        (archivedCompletedTasks.length === 0 && recentCompletedTasks.length === 0) ||
        isReadOnlyList;
    }
    (document.getElementById('completedCount') as HTMLElement).textContent = String(
      archivedCompletedTasks.length,
    );
    completedListEl.replaceChildren(
      ...archivedCompletedTasks.map((item) => createTaskElement(item, false, listTitleById)),
    );
    if (nextExpiryDelayMs !== null) {
      // Refresh relative minute badges and auto-archive once the 15-minute window expires
      recentlyCompletedTimer = window.setTimeout(
        () => render(),
        Math.min(nextExpiryDelayMs + 50, 60_000),
      );
    }
    void syncNativeLocalNotifications();
  }

  function refreshShareDialogState(listId: string): void {
    const urlInput = document.getElementById('shareInviteUrlInput') as HTMLInputElement;
    const unshareBtn = document.getElementById('unshareListBtn') as HTMLButtonElement;
    const copyBtn = document.getElementById('copyInviteUrlBtn') as HTMLButtonElement | null;
    const nativeBtn = document.getElementById('nativeShareInviteBtn') as HTMLButtonElement | null;
    const freeLimitHint = document.getElementById('shareFreeLimitHint') as HTMLElement | null;
    const readOnly = Boolean(
      (document.getElementById('shareReadOnlyCheckbox') as HTMLInputElement | null)?.checked,
    );
    const existingUrl = store.getInviteUrl(
      listId,
      getShareBaseOrigin(window.location.origin, store.serverUrl),
      { readOnly },
    );
    const allowedToShare = listId ? store.canShareAnotherOwnedList(listId) : false;
    if (freeLimitHint) {
      freeLimitHint.hidden = allowedToShare || !listId;
    }
    if (copyBtn) copyBtn.disabled = !listId || !allowedToShare;
    if (nativeBtn) nativeBtn.disabled = !listId || !allowedToShare;
    if (existingUrl) {
      urlInput.value = existingUrl;
      urlInput.placeholder = '';
      unshareBtn.hidden = false;
    } else {
      urlInput.value = '';
      urlInput.placeholder = t(store.locale, 'share.notSharedYet');
      unshareBtn.hidden = true;
    }
  }

  function openShareModal(options?: { focusPairing?: boolean }): void {
    const shareableLists = store
      .getActiveLists()
      .filter((list) => !store.isSystemTasksList(list.id) && !store.isForeignJoinedList(list));
    const selectEl = document.getElementById('shareListSelect') as HTMLSelectElement;
    selectEl.replaceChildren();
    for (const list of shareableLists) {
      const opt = document.createElement('option');
      opt.value = list.id;
      opt.textContent = list.title;
      selectEl.appendChild(opt);
    }

    const initialListId =
      activeView === 'lists' && shareableLists.some((l) => l.id === activeListId)
        ? activeListId
        : (shareableLists[0]?.id ?? '');
    if (initialListId) {
      selectEl.value = initialListId;
      refreshShareDialogState(initialListId);
    } else {
      refreshShareDialogState('');
    }
    (document.getElementById('sharePairUrlInput') as HTMLInputElement).value =
      store.getPairingUrl(getShareBaseOrigin(window.location.origin, store.serverUrl));
    (document.getElementById('shareSyncKeyCode') as HTMLElement).textContent = store.syncKey;

    const canNativeShare = typeof navigator.share === 'function';
    (document.getElementById('nativeShareInviteBtn') as HTMLButtonElement).hidden = !canNativeShare;
    (document.getElementById('nativeSharePairBtn') as HTMLButtonElement).hidden = !canNativeShare;

    store.forceFullSync();
    void runSyncNow();
    shareDialog.showModal();
    if (options?.focusPairing) {
      const pairSection = document.getElementById('sharePairSection');
      pairSection?.scrollIntoView?.({ block: 'nearest' });
      (document.getElementById('copyPairUrlBtn') as HTMLButtonElement | null)?.focus();
    }
  }

  const DESKTOP_INSPECTOR_MIN_WIDTH = 1080;
  const appShellEl = document.querySelector<HTMLElement>('.app-shell');
  let suppressDetailCloseCommit = false;

  const isDesktopInspectorViewport = (): boolean =>
    typeof window !== 'undefined' &&
    typeof window.innerWidth === 'number' &&
    window.innerWidth >= DESKTOP_INSPECTOR_MIN_WIDTH;

  function syncInspectorActiveRows(): void {
    const activeId = editingTaskId && taskDialog.open ? editingTaskId : null;
    document.querySelectorAll<HTMLElement>('.task-row[data-inspector-task-id]').forEach((row) => {
      row.classList.toggle(
        'is-inspector-active',
        Boolean(activeId && row.dataset.inspectorTaskId === activeId),
      );
    });
  }

  function closeDockedTaskDialog(): void {
    if (taskDialog.open) {
      suppressDetailCloseCommit = true;
      taskDialog.close();
      suppressDetailCloseCommit = false;
      if (typeof window.getComputedStyle === 'function') {
        void window.getComputedStyle(taskDialog).display;
      }
    }
    taskDialog.classList.remove('is-docked');
    taskDialog.setAttribute('closedby', 'any');
    appShellEl?.classList.remove('has-detail-pane');
  }

  function closeTaskDetailInspector(options?: { skipCommit?: boolean }): void {
    if (!options?.skipCommit && editingTaskId) {
      commitTaskDetailEdits();
    }
    editingTaskId = null;
    const wasDocked = taskDialog.classList.contains('is-docked');
    if (wasDocked) {
      closeDockedTaskDialog();
    } else {
      taskDialog.classList.remove('is-docked');
      taskDialog.setAttribute('closedby', 'any');
      appShellEl?.classList.remove('has-detail-pane');
      if (taskDialog.open) {
        void closeTopLayer(taskDialog);
      }
    }
    render();
  }

  function syncDetailCompleteButton(task: TaskItem, readOnly: boolean): void {
    const completeBtn = document.getElementById('detailCompleteBtn') as HTMLButtonElement | null;
    if (!completeBtn) return;
    completeBtn.disabled = readOnly;
    completeBtn.setAttribute('aria-pressed', String(task.completed));
    completeBtn.classList.toggle('is-completed', task.completed);
    let circle = completeBtn.querySelector<HTMLSpanElement>('.task-check-circle');
    if (!circle) {
      circle = document.createElement('span');
      circle.className = 'task-check-circle';
      circle.setAttribute('aria-hidden', 'true');
      completeBtn.replaceChildren(circle);
    }
    circle.textContent = task.completed ? '✓' : '';
    completeBtn.setAttribute('aria-label', t(store.locale, 'task.completeAria'));
    completeBtn.title = t(store.locale, 'task.completeAria');
  }

  function renderDetailSteps(task: TaskItem): void {
    const readOnly = store.isReadOnlyList(task.listId);
    const stepsCountEl = document.getElementById('detailStepsCount') as HTMLElement | null;
    if (stepsCountEl) {
      const doneCount = task.steps.filter((s) => s.completed).length;
      stepsCountEl.hidden = task.steps.length === 0;
      stepsCountEl.textContent = `${doneCount}/${task.steps.length}`;
    }
    const stepsList = document.getElementById('detailStepsList') as HTMLUListElement;
    stepsList.replaceChildren();
    for (const step of task.steps) {
      const li = document.createElement('li');
      li.className = 'step-row';

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'btn-secondary btn-compact';
      toggleBtn.textContent = step.completed ? '✓' : '○';
      toggleBtn.disabled = readOnly;
      toggleBtn.setAttribute('aria-pressed', String(step.completed));
      toggleBtn.setAttribute(
        'aria-label',
        `${t(store.locale, 'task.stepToggleAria')}: ${step.title}`,
      );
      toggleBtn.addEventListener('click', () => {
        const updated = store.toggleTaskStep(task.id, step.id);
        renderDetailSteps(updated);
        render();
      });

      const stepInput = document.createElement('input');
      stepInput.type = 'text';
      stepInput.className = step.completed ? 'step-title-input is-completed' : 'step-title-input';
      stepInput.value = step.title;
      stepInput.dataset.stepId = step.id;
      stepInput.disabled = readOnly;
      stepInput.setAttribute('aria-label', `${t(store.locale, 'task.steps')}: ${step.title}`);
      stepInput.addEventListener('change', () => {
        const nextTitle = stepInput.value.trim();
        if (!nextTitle) {
          stepInput.value = step.title;
          return;
        }
        if (nextTitle !== step.title) {
          store.updateTaskStepTitle(task.id, step.id, nextTitle);
          step.title = nextTitle;
          render();
        }
      });
      stepInput.addEventListener('keydown', (event) => {
        if (event.isComposing || event.keyCode === 229) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          stepInput.blur();
        }
      });

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn-ghost btn-compact';
      removeBtn.textContent = '×';
      removeBtn.disabled = readOnly;
      removeBtn.setAttribute(
        'aria-label',
        `${t(store.locale, 'task.stepDeleteAria')}: ${step.title}`,
      );
      removeBtn.addEventListener('click', () => {
        const updated = store.deleteTaskStep(task.id, step.id);
        renderDetailSteps(updated);
        render();
      });

      li.append(toggleBtn, stepInput, removeBtn);
      stepsList.appendChild(li);
    }
  }

  function openTaskDetail(taskId: string): void {
    const task = store.tasks.find((item) => item.id === taskId && item.deletedAt === null);
    if (!task) return;
    if (editingTaskId && editingTaskId !== task.id && taskDialog.open) {
      commitTaskDetailEdits();
    }
    editingTaskId = task.id;
    const today = getLocalIsoDate();

    (document.getElementById('detailTitleInput') as HTMLInputElement).value = task.title;
    (document.getElementById('detailDueDateInput') as HTMLInputElement).value = task.dueDate ?? '';
    (document.getElementById('detailReminderInput') as HTMLInputElement).value =
      task.reminderAt ?? '';
    const parsedRecurrence = parseRecurrencePattern(task.recurrence);
    (document.getElementById('detailRecurrenceSelect') as HTMLSelectElement).value =
      parsedRecurrence?.unit ?? '';
    const detailRecurrenceIntervalInput = document.getElementById(
      'detailRecurrenceIntervalInput',
    ) as HTMLInputElement | null;
    if (detailRecurrenceIntervalInput) {
      detailRecurrenceIntervalInput.value = String(parsedRecurrence?.interval ?? 1);
    }
    syncDetailRecurrenceControls();
    (document.getElementById('detailNoteInput') as HTMLTextAreaElement).value = task.note;
    const detailAssigneeInput = document.getElementById(
      'detailAssigneeInput',
    ) as HTMLInputElement | null;
    if (detailAssigneeInput) detailAssigneeInput.value = task.assignee ?? '';
    (document.getElementById('detailNewStepInput') as HTMLInputElement).value = '';

    const listSelect = document.getElementById('detailListSelect') as HTMLSelectElement | null;
    if (listSelect) {
      listSelect.replaceChildren();
      const activeLists = store.getActiveLists();
      const ungrouped: TaskList[] = [];
      const byFolder = new Map<string, TaskList[]>();
      for (const list of activeLists) {
        const folder = store.getEffectiveListFolder(list);
        if (!folder) {
          ungrouped.push(list);
        } else {
          const group = byFolder.get(folder) ?? [];
          group.push(list);
          byFolder.set(folder, group);
        }
      }
      const makeOption = (list: TaskList): HTMLOptionElement => {
        const opt = document.createElement('option');
        opt.value = list.id;
        opt.textContent = list.title;
        return opt;
      };
      for (const list of ungrouped) {
        listSelect.appendChild(makeOption(list));
      }
      const sortedFolders = Array.from(byFolder.keys()).sort((a, b) =>
        a.localeCompare(b, store.locale),
      );
      for (const folder of sortedFolders) {
        const optgroup = document.createElement('optgroup');
        optgroup.label = folder;
        for (const list of byFolder.get(folder) ?? []) {
          optgroup.appendChild(makeOption(list));
        }
        listSelect.appendChild(optgroup);
      }
      listSelect.value = task.listId;
    }

    const myDayBtn = document.getElementById('detailMyDayBtn') as HTMLButtonElement;
    const inMyDay = task.myDayDate === today;
    myDayBtn.setAttribute('aria-pressed', String(inMyDay));
    myDayBtn.textContent = inMyDay
      ? t(store.locale, 'myDay.removeFromMyDay')
      : t(store.locale, 'myDay.addToMyDay');

    const starBtn = document.getElementById('detailStarBtn') as HTMLButtonElement;
    setDetailStarButtonState(starBtn, task.starred, store.locale);

    const isReadOnly = store.isReadOnlyList(task.listId);
    syncDetailCompleteButton(task, isReadOnly);
    const detailControls: Array<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement | null> = [
      document.getElementById('detailCompleteBtn') as HTMLButtonElement | null,
      document.getElementById('detailTitleInput') as HTMLInputElement | null,
      document.getElementById('detailDueDateInput') as HTMLInputElement | null,
      document.getElementById('detailReminderInput') as HTMLInputElement | null,
      document.getElementById('detailRecurrenceSelect') as HTMLSelectElement | null,
      document.getElementById('detailRecurrenceIntervalInput') as HTMLInputElement | null,
      document.getElementById('detailNoteInput') as HTMLTextAreaElement | null,
      document.getElementById('detailAssigneeInput') as HTMLInputElement | null,
      document.getElementById('presetDueTodayBtn') as HTMLButtonElement | null,
      document.getElementById('presetDueTomorrowBtn') as HTMLButtonElement | null,
      document.getElementById('presetDueNextWeekBtn') as HTMLButtonElement | null,
      document.getElementById('clearDueDateBtn') as HTMLButtonElement | null,
      document.getElementById('presetRemPlus1hBtn') as HTMLButtonElement | null,
      document.getElementById('presetRemTodayBtn') as HTMLButtonElement | null,
      document.getElementById('presetRemTomorrowBtn') as HTMLButtonElement | null,
      document.getElementById('clearReminderBtn') as HTMLButtonElement | null,
      document.getElementById('detailNewStepInput') as HTMLInputElement | null,
      document.getElementById('detailAddStepBtn') as HTMLButtonElement | null,
      document.getElementById('detailDeleteBtn') as HTMLButtonElement | null,
      listSelect,
      myDayBtn,
      starBtn,
      document.querySelector('#taskDetailForm button[type="submit"]') as HTMLButtonElement | null,
    ];
    for (const ctrl of detailControls) {
      if (ctrl) ctrl.disabled = isReadOnly;
    }

    renderDetailSteps(task);
    const detailLinksEl = document.getElementById('detailDetectedLinks');
    if (detailLinksEl) {
      detailLinksEl.replaceChildren();
      const urls = extractTaskUrls(`${task.title}\n${task.note}`);
      detailLinksEl.hidden = urls.length === 0;
      for (const url of urls) {
        const link = document.createElement('a');
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.className = 'task-link-chip';
        link.textContent = url.replace(/^https?:\/\//i, '').replace(/\/$/, '');
        detailLinksEl.appendChild(link);
      }
    }
    if (isDesktopInspectorViewport()) {
      if (taskDialog.open && !taskDialog.classList.contains('is-docked')) {
        suppressDetailCloseCommit = true;
        taskDialog.close();
        suppressDetailCloseCommit = false;
      }
      taskDialog.setAttribute('closedby', 'none');
      taskDialog.classList.add('is-docked');
      appShellEl?.classList.add('has-detail-pane');
      if (!taskDialog.open) {
        if (typeof (taskDialog as HTMLDialogElement & { show?: () => void }).show === 'function') {
          (taskDialog as HTMLDialogElement & { show: () => void }).show();
        } else {
          taskDialog.showModal();
        }
      }
      render();
    } else {
      if (taskDialog.classList.contains('is-docked')) {
        closeDockedTaskDialog();
      } else {
        taskDialog.setAttribute('closedby', 'any');
        appShellEl?.classList.remove('has-detail-pane');
      }
      if (!taskDialog.open) {
        taskDialog.showModal();
      }
      syncInspectorActiveRows();
    }
  }

  document.querySelectorAll<HTMLButtonElement>('.sidebar .nav-item[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (taskDialog.open && taskDialog.classList.contains('is-docked')) {
        closeTaskDetailInspector();
      }
      activeView = btn.dataset.view as SmartViewId;
      closeMobileDrawer();
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-mobile-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (taskDialog.open && taskDialog.classList.contains('is-docked')) {
        closeTaskDetailInspector();
      }
      activeView = btn.dataset.mobileView as SmartViewId;
      closeMobileDrawer();
      render();
    });
  });

  toggleSearchBtn?.addEventListener('click', () => {
    if (searchExpanded || searchQuery.trim().length > 0) {
      window.clearTimeout(searchDebounceTimer);
      searchQuery = '';
      searchExpanded = false;
      if (searchInput) searchInput.value = '';
      render();
    } else {
      searchExpanded = true;
      render();
      searchInput?.focus();
    }
  });

  searchInput?.addEventListener('input', () => {
    window.clearTimeout(searchDebounceTimer);
    searchDebounceTimer = window.setTimeout(() => {
      searchQuery = searchInput.value;
      render();
    }, 150);
  });

  searchInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      window.clearTimeout(searchDebounceTimer);
      searchQuery = '';
      searchExpanded = false;
      searchInput.value = '';
      searchInput.blur();
      render();
    }
  });

  clearSearchBtn?.addEventListener('click', () => {
    window.clearTimeout(searchDebounceTimer);
    searchQuery = '';
    searchExpanded = false;
    if (searchInput) {
      searchInput.value = '';
    }
    render();
  });

  function parseQuickAddTokens(rawText: string, todayIso: string): {
    title: string;
    listId: string | null;
    assignee: string | null;
    dueDate: string | null;
    reminderTime: string | null;
    reminderAt: string | null;
  } {
    const parsedList = extractInlineListMatch(rawText, store.getActiveLists());
    const parsedAssignee = extractInlineAssignee(parsedList.title);
    const parsedSchedule = extractInlineSchedule(parsedAssignee.title, todayIso);
    return {
      title: parsedSchedule.title,
      listId: parsedList.listId,
      assignee: parsedAssignee.assignee,
      dueDate: parsedSchedule.dueDate,
      reminderTime: parsedSchedule.reminderTime,
      reminderAt: parsedSchedule.reminderAt,
    };
  }

  function resolveQuickAddReminderAt(
    parsedReminderTime: string | null,
    effectiveDueDate: string | null,
    todayIso: string,
  ): string | null {
    return parsedReminderTime ? `${effectiveDueDate ?? todayIso}T${parsedReminderTime}` : null;
  }

  createFromSearchBtn?.addEventListener('click', () => {
    const rawQuery = searchQuery.trim();
    if (!rawQuery) return;
    const todayIso = getLocalIsoDate();
    const defaultTargetId = resolveQuickAddTargetListId({
      activeView,
      activeListId,
      defaultTasksListId: store.getDefaultTasksListId(),
      lists: getActiveListsWithEffectiveFolders(),
      folderFocus: store.preferences.folderFocus,
    });
    const newTaskListSelect = document.getElementById('newTaskListSelect') as HTMLSelectElement | null;
    const targetListId =
      newTaskListSelect && !newTaskListSelect.hidden && newTaskListSelect.value
        ? newTaskListSelect.value
        : defaultTargetId;
    const parsed = parseQuickAddTokens(rawQuery, todayIso);
    const effectiveDueDate = parsed.dueDate ?? (activeView === 'planned' ? todayIso : null);
    const reminderAt = resolveQuickAddReminderAt(parsed.reminderTime, effectiveDueDate, todayIso);
    if (reminderAt) requestReminderPermissionOnGesture();
    store.addTask({
      title: parsed.title,
      listId: parsed.listId ?? targetListId,
      starred: activeView === 'starred',
      myDayDate: activeView === 'my-day' ? todayIso : null,
      dueDate: effectiveDueDate,
      reminderAt,
      assignee: parsed.assignee,
    });
    markPairPromptEligible();
    window.clearTimeout(searchDebounceTimer);
    searchQuery = '';
    searchExpanded = false;
    if (searchInput) searchInput.value = '';
    trackDiagnostic('task_created');
    render();
  });

  window.addEventListener('keydown', (event) => {
    if (hasBlockingModalOpen()) return;
    const activeEl = document.activeElement;
    const isTypingInField =
      activeEl instanceof HTMLInputElement ||
      activeEl instanceof HTMLTextAreaElement ||
      activeEl instanceof HTMLSelectElement ||
      (activeEl instanceof HTMLElement && activeEl.isContentEditable);
    const hasModifier = event.metaKey || event.ctrlKey || event.altKey;

    if (!isTypingInField && !hasModifier) {
      const viewByDigit: Record<string, SmartViewId> = {
        '1': 'my-day',
        '2': 'starred',
        '3': 'planned',
        '4': 'tasks',
        '5': 'trash',
      };
      if (event.key in viewByDigit) {
        event.preventDefault();
        if (taskDialog.open && taskDialog.classList.contains('is-docked')) {
          closeTaskDetailInspector();
        }
        activeView = viewByDigit[event.key];
        closeMobileDrawer();
        render();
        return;
      }
      if (event.key === '?') {
        event.preventDefault();
        helpDialog.showModal();
        return;
      }
      if (event.key.toLowerCase() === 'n' && activeView !== 'trash') {
        event.preventDefault();
        const titleInput = document.getElementById('newTaskTitle') as HTMLInputElement | null;
        titleInput?.focus();
        return;
      }
    }

    const isUndoShortcut =
      !isTypingInField &&
      (event.metaKey || event.ctrlKey) &&
      !event.shiftKey &&
      !event.altKey &&
      event.key.toLowerCase() === 'z';
    if (isUndoShortcut && activeUndoHandler) {
      event.preventDefault();
      activeUndoHandler();
      return;
    }

    const isCmdK = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k';
    const isSlash = event.key === '/' && !isTypingInField && !hasModifier;
    if (isCmdK || isSlash) {
      event.preventDefault();
      searchExpanded = true;
      render();
      searchInput?.focus();
      searchInput?.select();
    }
  });

  window.addEventListener('popstate', () => {
    const params = new URLSearchParams(window.location.search);
    const v = params.get('view') as SmartViewId | null;
    activeView = v && VALID_VIEWS.has(v) ? v : 'my-day';
    const l = params.get('list')?.trim();
    if (l && store.getActiveLists().some((item) => item.id === l)) {
      activeListId = l;
    }
    searchQuery = params.get('q') ?? '';
    searchExpanded = Boolean(searchQuery.trim());
    if (searchInput) searchInput.value = searchQuery;
    render();
  });

  const toggleNewListFolderBtn = document.getElementById('toggleNewListFolderBtn') as HTMLButtonElement | null;
  const newListFolderRow = document.getElementById('newListFolderRow') as HTMLElement | null;
  const newListFolderInput = document.getElementById('newListFolderInput') as HTMLInputElement | null;
  const setNewListFolderOpen = (open: boolean): void => {
    newListFolderOpen = open;
    if (newListFolderRow) newListFolderRow.hidden = !open;
    toggleNewListFolderBtn?.setAttribute('aria-expanded', String(open));
    toggleNewListFolderBtn?.setAttribute('aria-pressed', String(open));
  };
  toggleNewListFolderBtn?.addEventListener('click', () => {
    setNewListFolderOpen(!newListFolderOpen);
    if (newListFolderOpen) {
      newListFolderInput?.focus();
    }
  });

  const customListsHeading = document.getElementById('customListsHeading') as HTMLElement | null;
  customListsHeading?.addEventListener('dragover', (event) => {
    if (draggedListId) {
      event.preventDefault();
      customListsHeading.classList.add('is-drop-target');
    }
  });
  customListsHeading?.addEventListener('dragleave', () => {
    customListsHeading.classList.remove('is-drop-target');
  });
  customListsHeading?.addEventListener('drop', (event) => {
    event.preventDefault();
    customListsHeading.classList.remove('is-drop-target');
    const sourceId = draggedListId;
    draggedListId = null;
    if (sourceId && store.setListFolder(sourceId, null)) {
      render();
    }
  });

  document.getElementById('newListForm')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const input = document.getElementById('newListInput') as HTMLInputElement;
    if (!input.value.trim()) return;
    const folderValue = newListFolderInput?.value.trim() || null;
    const created = store.addList(input.value, folderValue);
    input.value = '';
    if (newListFolderInput) newListFolderInput.value = '';
    setNewListFolderOpen(false);
    activeView = 'lists';
    activeListId = created.id;
    trackDiagnostic('list_created');
    closeMobileDrawer();
    render();
  });

  const headerMoreBtnEl = document.getElementById('headerMoreBtn') as HTMLButtonElement | null;
  const headerOverflowGroupEl = document.getElementById('headerOverflowGroup') as HTMLElement | null;
  function closeHeaderOverflowMenu(): void {
    if (!headerMoreBtnEl || !headerOverflowGroupEl) return;
    headerOverflowGroupEl.classList.remove('is-open');
    headerMoreBtnEl.setAttribute('aria-expanded', 'false');
  }

  headerMoreBtnEl?.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!headerOverflowGroupEl) return;
    const nextOpen = !headerOverflowGroupEl.classList.contains('is-open');
    headerOverflowGroupEl.classList.toggle('is-open', nextOpen);
    headerMoreBtnEl.setAttribute('aria-expanded', String(nextOpen));
  });

  headerOverflowGroupEl?.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('button')) {
      closeHeaderOverflowMenu();
    }
  });

  document.addEventListener('click', (event) => {
    if (!headerOverflowGroupEl?.classList.contains('is-open')) return;
    const target = event.target as Node | null;
    if (target && (headerOverflowGroupEl.contains(target) || headerMoreBtnEl?.contains(target))) {
      return;
    }
    closeHeaderOverflowMenu();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && headerOverflowGroupEl?.classList.contains('is-open')) {
      closeHeaderOverflowMenu();
    }
  });

  const newTaskStarBtn = document.getElementById('newTaskStarBtn') as HTMLButtonElement;
  newTaskStarBtn.addEventListener('click', () => {
    quickAddStarred = !quickAddStarred;
    setStarButtonState(newTaskStarBtn, quickAddStarred);
    syncQuickAddExpanded();
  });

  function resolveCurrentQuickAddListId(): string {
    const titleInput = document.getElementById('newTaskTitle') as HTMLInputElement | null;
    const defaultTargetId = resolveQuickAddTargetListId({
      activeView,
      activeListId,
      defaultTasksListId: store.getDefaultTasksListId(),
      lists: getActiveListsWithEffectiveFolders(),
      folderFocus: store.preferences.folderFocus,
    });
    const newTaskListSelect = document.getElementById('newTaskListSelect') as HTMLSelectElement | null;
    const selectedTargetId =
      newTaskListSelect && !newTaskListSelect.hidden && newTaskListSelect.value
        ? newTaskListSelect.value
        : defaultTargetId;
    if (!titleInput?.value) return selectedTargetId;
    const parsedList = extractInlineListMatch(titleInput.value, store.getActiveLists());
    return parsedList.listId ?? selectedTargetId;
  }

  function applyQuickAddSuggestion(suggestion: QuickAddSuggestion): void {
    const titleInput = document.getElementById('newTaskTitle') as HTMLInputElement | null;
    const dueInput = document.getElementById('newTaskDueDate') as HTMLInputElement | null;
    if (!titleInput) return;

    if (suggestion.kind === 'already-open') {
      titleInput.value = '';
      quickAddSuggestionIndex = -1;
      syncQuickAddExpanded();
      renderQuickAddSuggestions();
      openTaskDetail(suggestion.taskId);
      return;
    }

    const todayIso = getLocalIsoDate();
    const parsed = parseQuickAddTokens(titleInput.value, todayIso);
    const dueDate =
      dueInput?.value || parsed.dueDate || (activeView === 'planned' ? todayIso : undefined);
    const reminderAt = resolveQuickAddReminderAt(parsed.reminderTime, dueDate ?? null, todayIso);
    store.reactivateTask(suggestion.taskId, {
      ...(quickAddStarred || activeView === 'starred' ? { starred: true } : {}),
      ...(activeView === 'my-day' ? { myDayDate: todayIso } : {}),
      ...(dueDate !== undefined ? { dueDate } : {}),
      ...(parsed.assignee ? { assignee: parsed.assignee } : {}),
    });
    if (reminderAt) {
      requestReminderPermissionOnGesture();
      store.updateTask(suggestion.taskId, { reminderAt });
    }

    titleInput.value = '';
    if (dueInput) dueInput.value = '';
    updateQuickAddDateChip();
    quickAddStarred = false;
    setStarButtonState(newTaskStarBtn, false);
    quickAddSuggestionIndex = -1;
    markPairPromptEligible();
    trackDiagnostic('task_created');
    render();
    renderQuickAddSuggestions();
  }

  function renderQuickAddSuggestions(): void {
    const container = document.getElementById('quickAddSuggestions') as HTMLElement | null;
    const titleInput = document.getElementById('newTaskTitle') as HTMLInputElement | null;
    if (!container || !titleInput) return;

    const targetListId = resolveCurrentQuickAddListId();
    if (!quickAddSuggestionsOpen || activeView === 'trash' || store.isReadOnlyList(targetListId)) {
      currentQuickAddSuggestions = [];
      quickAddSuggestionIndex = -1;
      container.hidden = true;
      container.replaceChildren();
      return;
    }

    const suggestions = getQuickAddSuggestions(store.tasks, {
      listId: targetListId,
      query: titleInput.value,
      nowMs: Date.now(),
      limit: 5,
      dismissedTitles: store.getDismissedSuggestionTitles(targetListId),
    });
    currentQuickAddSuggestions = suggestions;
    if (suggestions.length === 0) {
      quickAddSuggestionIndex = -1;
      container.hidden = true;
      container.replaceChildren();
      return;
    }
    if (quickAddSuggestionIndex >= suggestions.length) {
      quickAddSuggestionIndex = -1;
    }

    const nodes: HTMLElement[] = [];
    if (!titleInput.value.trim()) {
      const label = document.createElement('span');
      label.className = 'quick-add-suggestions-label';
      label.setAttribute('role', 'presentation');
      label.textContent = t(store.locale, 'quickAdd.frequentLabel');
      nodes.push(label);
    }

    suggestions.forEach((suggestion, index) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'option';
      btn.className = 'quick-add-chip';
      if (suggestion.kind === 'already-open') {
        btn.classList.add('is-open-duplicate');
      } else {
        btn.classList.add('has-dismiss');
        if (suggestion.isDueByCadence) {
          btn.classList.add('is-due-cadence');
        }
      }
      const isSelected = index === quickAddSuggestionIndex;
      btn.setAttribute('aria-selected', String(isSelected));
      if (isSelected) btn.classList.add('is-active');

      const textSpan = document.createElement('span');
      textSpan.textContent =
        suggestion.kind === 'already-open'
          ? `✓ ${t(store.locale, 'quickAdd.alreadyOpen')}: ${suggestion.title}`
          : `↺ ${suggestion.title}`;
      btn.appendChild(textSpan);

      if (suggestion.kind === 'reactivate' && suggestion.completedCount >= 2) {
        const meta = document.createElement('span');
        meta.className = 'quick-add-chip-meta';
        meta.textContent = suggestion.cadenceDays
          ? `×${suggestion.completedCount} · ~${suggestion.cadenceDays}d`
          : `×${suggestion.completedCount}`;
        btn.appendChild(meta);
      }

      let quickAddChipHandled = false;
      btn.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        quickAddChipHandled = true;
        applyQuickAddSuggestion(suggestion);
      });
      btn.addEventListener('click', (event) => {
        if (quickAddChipHandled) {
          quickAddChipHandled = false;
          return;
        }
        event.preventDefault();
        applyQuickAddSuggestion(suggestion);
      });

      if (suggestion.kind === 'reactivate') {
        const group = document.createElement('div');
        group.className = 'quick-add-chip-group';
        const dismissBtn = document.createElement('button');
        dismissBtn.type = 'button';
        dismissBtn.className = 'quick-add-chip-dismiss';
        const dismissLabel = `${t(store.locale, 'task.delete')}: ${suggestion.title}`;
        dismissBtn.setAttribute('aria-label', dismissLabel);
        dismissBtn.title = dismissLabel;
        dismissBtn.textContent = '×';

        let dismissHandled = false;
        const handleDismiss = (): void => {
          store.dismissQuickAddSuggestion(targetListId, suggestion.title);
          if (quickAddSuggestionIndex >= suggestions.length - 1) {
            quickAddSuggestionIndex = suggestions.length - 2;
          }
          renderQuickAddSuggestions();
          titleInput.focus();
        };
        dismissBtn.addEventListener('pointerdown', (event) => {
          event.preventDefault();
          event.stopPropagation();
          dismissHandled = true;
          handleDismiss();
        });
        dismissBtn.addEventListener('click', (event) => {
          event.stopPropagation();
          if (dismissHandled) {
            dismissHandled = false;
            return;
          }
          event.preventDefault();
          handleDismiss();
        });
        group.append(btn, dismissBtn);
        nodes.push(group);
      } else {
        nodes.push(btn);
      }
    });

    container.replaceChildren(...nodes);
    container.hidden = false;
  }

  const newTaskTitleInput = document.getElementById('newTaskTitle') as HTMLInputElement | null;
  newTaskTitleInput?.addEventListener('focus', () => {
    quickAddSuggestionsOpen = true;
    renderQuickAddSuggestions();
  });
  newTaskTitleInput?.addEventListener('blur', () => {
    window.setTimeout(() => {
      if (document.activeElement !== newTaskTitleInput) {
        quickAddSuggestionsOpen = false;
        quickAddSuggestionIndex = -1;
        renderQuickAddSuggestions();
      }
    }, 120);
  });
  newTaskTitleInput?.addEventListener('input', () => {
    quickAddSuggestionIndex = -1;
    syncQuickAddExpanded();
    renderQuickAddSuggestions();
  });
  newTaskTitleInput?.addEventListener('keydown', (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (!quickAddSuggestionsOpen || currentQuickAddSuggestions.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      quickAddSuggestionIndex = (quickAddSuggestionIndex + 1) % currentQuickAddSuggestions.length;
      renderQuickAddSuggestions();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      quickAddSuggestionIndex =
        quickAddSuggestionIndex <= 0
          ? currentQuickAddSuggestions.length - 1
          : quickAddSuggestionIndex - 1;
      renderQuickAddSuggestions();
    } else if (event.key === 'Enter' && quickAddSuggestionIndex >= 0) {
      event.preventDefault();
      const picked = currentQuickAddSuggestions[quickAddSuggestionIndex];
      if (picked) applyQuickAddSuggestion(picked);
    } else if (event.key === 'Escape') {
      quickAddSuggestionsOpen = false;
      quickAddSuggestionIndex = -1;
      renderQuickAddSuggestions();
    }
  });

  const myDaySuggestionsSection = document.getElementById('suggestionsSection');
  const suggestionsDetails = document.getElementById(
    'suggestionsDetails',
  ) as HTMLDetailsElement | null;
  if (myDaySuggestionsSection && suggestionsDetails) {
    const isInsideContainer = (container: HTMLElement, candidate: unknown): boolean => {
      if (!candidate || typeof candidate !== 'object') return false;
      if (typeof container.contains === 'function') {
        return container.contains(candidate as Node);
      }
      let cur: unknown = candidate;
      while (cur && typeof cur === 'object') {
        if (cur === container) return true;
        cur =
          (cur as { parentNode?: unknown; parentElement?: unknown }).parentNode ??
          (cur as { parentElement?: unknown }).parentElement ??
          null;
      }
      return false;
    };

    document.addEventListener('pointerdown', (event) => {
      if (!suggestionsDetails.open) return;
      const target = event.target;
      if (!target || isInsideContainer(myDaySuggestionsSection, target)) return;
      if (typeof (target as Element).closest === 'function' && (target as Element).closest('dialog')) {
        return;
      }
      suggestionsDetails.open = false;
    });

    suggestionsDetails.addEventListener('focusout', (event) => {
      if (!suggestionsDetails.open) return;
      const related = (event as FocusEvent).relatedTarget;
      if (!related || isInsideContainer(myDaySuggestionsSection, related)) return;
      if (typeof (related as Element).closest === 'function' && (related as Element).closest('dialog')) {
        return;
      }
      suggestionsDetails.open = false;
    });

    suggestionsDetails.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && suggestionsDetails.open) {
        event.preventDefault();
        suggestionsDetails.open = false;
      }
    });
  }

  document.getElementById('addAllOverdueSuggestionsBtn')?.addEventListener('click', () => {
    const todayIso = getLocalIsoDate();
    const activeLists = store.getActiveLists();
    const focused = filterTasksByFolderFocus(
      store.tasks,
      activeLists.map((l) => ({ id: l.id, folder: store.getEffectiveListFolder(l) })),
      store.preferences.folderFocus,
    );
    const items = getMyDaySuggestions(
      focused,
      todayIso,
      store.preferences.autoAddDueTodayToMyDay,
    ).filter((task) => task.dueDate !== null && task.dueDate < todayIso);
    if (items.length > 0) {
      store.batchSetMyDay(
        items.map((item) => item.id),
        true,
        todayIso,
      );
    }
    render();
  });

  document.getElementById('addAllSuggestionsBtn')?.addEventListener('click', () => {
    const todayIso = getLocalIsoDate();
    const activeLists = store.getActiveLists();
    const focused = filterTasksByFolderFocus(
      store.tasks,
      activeLists.map((l) => ({ id: l.id, folder: store.getEffectiveListFolder(l) })),
      store.preferences.folderFocus,
    );
    const items = getMyDaySuggestions(
      focused,
      todayIso,
      store.preferences.autoAddDueTodayToMyDay,
    );
    if (items.length > 0) {
      store.batchSetMyDay(
        items.map((item) => item.id),
        true,
        todayIso,
      );
    }
    if (suggestionsDetails) suggestionsDetails.open = false;
    render();
  });

  const newTaskDueDateInput = document.getElementById('newTaskDueDate') as
    | (HTMLInputElement & { showPicker?: () => void })
    | null;
  newTaskDueDateInput?.addEventListener('change', updateQuickAddDateChip);
  newTaskDueDateInput?.addEventListener('click', () => {
    try {
      newTaskDueDateInput.showPicker?.();
    } catch {
      // Ignore if picker is already open or unsupported in current WebView
    }
  });

  document.getElementById('addTaskForm')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const titleInput = document.getElementById('newTaskTitle') as HTMLInputElement;
    const dueInput = document.getElementById('newTaskDueDate') as HTMLInputElement;
    if (!titleInput.value.trim()) return;

    const defaultTargetId = resolveQuickAddTargetListId({
      activeView,
      activeListId,
      defaultTasksListId: store.getDefaultTasksListId(),
      lists: getActiveListsWithEffectiveFolders(),
      folderFocus: store.preferences.folderFocus,
    });
    const newTaskListSelect = document.getElementById('newTaskListSelect') as HTMLSelectElement | null;
    const selectedTargetId =
      newTaskListSelect && !newTaskListSelect.hidden && newTaskListSelect.value
        ? newTaskListSelect.value
        : defaultTargetId;

    const todayIso = getLocalIsoDate();
    const parsed = parseQuickAddTokens(titleInput.value, todayIso);
    const effectiveDueDate = dueInput.value || parsed.dueDate || (activeView === 'planned' ? todayIso : null);
    const reminderAt = resolveQuickAddReminderAt(parsed.reminderTime, effectiveDueDate, todayIso);
    if (reminderAt) requestReminderPermissionOnGesture();
    store.addTask({
      title: parsed.title,
      listId: parsed.listId ?? selectedTargetId,
      starred: quickAddStarred || activeView === 'starred',
      myDayDate: activeView === 'my-day' ? todayIso : null,
      dueDate: effectiveDueDate,
      reminderAt,
      assignee: parsed.assignee,
    });

    titleInput.value = '';
    dueInput.value = '';
    updateQuickAddDateChip();
    quickAddStarred = false;
    setStarButtonState(newTaskStarBtn, false);
    quickAddSuggestionIndex = -1;
    markPairPromptEligible();
    trackDiagnostic('task_created');
    render();
    renderQuickAddSuggestions();
  });

  document.getElementById('newTaskTitle')?.addEventListener('paste', (event) => {
    const text = event.clipboardData?.getData('text/plain') ?? '';
    const lines = parseMultilineTaskLines(text);
    if (lines.length < 2) return;
    event.preventDefault();
    const defaultTargetId = resolveQuickAddTargetListId({
      activeView,
      activeListId,
      defaultTasksListId: store.getDefaultTasksListId(),
      lists: getActiveListsWithEffectiveFolders(),
      folderFocus: store.preferences.folderFocus,
    });
    const newTaskListSelect = document.getElementById('newTaskListSelect') as HTMLSelectElement | null;
    const targetListId =
      newTaskListSelect && !newTaskListSelect.hidden && newTaskListSelect.value
        ? newTaskListSelect.value
        : defaultTargetId;
    const dueInput = document.getElementById('newTaskDueDate') as HTMLInputElement;
    const todayIso = getLocalIsoDate();
    const orderedLines = store.preferences.addNewTasksOnTop ? lines.toReversed() : lines;
    for (const entry of orderedLines) {
      const parsed = parseQuickAddTokens(entry.title, todayIso);
      const effectiveDueDate = dueInput.value || parsed.dueDate || (activeView === 'planned' ? todayIso : null);
      const reminderAt = resolveQuickAddReminderAt(parsed.reminderTime, effectiveDueDate, todayIso);
      if (reminderAt) requestReminderPermissionOnGesture();
      const created = store.addTask({
        title: parsed.title,
        listId: parsed.listId ?? targetListId,
        starred: quickAddStarred || activeView === 'starred',
        myDayDate: activeView === 'my-day' ? todayIso : null,
        dueDate: effectiveDueDate,
        reminderAt,
        assignee: parsed.assignee,
      });
      if (entry.completed) {
        store.toggleTaskCompleted(created.id, todayIso);
      }
      markPairPromptEligible();
      trackDiagnostic('task_created');
    }
    dueInput.value = '';
    updateQuickAddDateChip();
    quickAddStarred = false;
    setStarButtonState(newTaskStarBtn, false);
    render();
  });

  function updateMoveListButtons(): void {
    const upBtn = document.getElementById('moveListUpBtn') as HTMLButtonElement | null;
    const downBtn = document.getElementById('moveListDownBtn') as HTMLButtonElement | null;
    if (!upBtn && !downBtn) return;
    const customLists = store.getCustomLists();
    const current = customLists.find((l) => l.id === activeListId);
    const currentFolder = current ? store.getEffectiveListFolder(current) : null;
    const siblings = current
      ? customLists.filter((l) => store.getEffectiveListFolder(l) === currentFolder)
      : [];
    const idx = siblings.findIndex((l) => l.id === activeListId);
    if (upBtn) upBtn.disabled = idx <= 0;
    if (downBtn) downBtn.disabled = idx < 0 || idx >= siblings.length - 1;
  }

  document.getElementById('renameListBtn')?.addEventListener('click', () => {
    const currentList = store.getActiveLists().find((l) => l.id === activeListId);
    if (!currentList) return;
    const isForeign = store.isForeignJoinedList(currentList);
    const renameInputEl = document.getElementById('renameListInput') as HTMLInputElement;
    renameInputEl.value = currentList.title;
    renameInputEl.readOnly = isForeign;
    const folderInput = document.getElementById('renameListFolderInput') as HTMLInputElement | null;
    if (folderInput) folderInput.value = store.getEffectiveListFolder(currentList) ?? '';
    const datalist = document.getElementById('folderSuggestionsList');
    if (datalist) {
      datalist.replaceChildren(
        ...store.getListFolders().map((name) => {
          const opt = document.createElement('option');
          opt.value = name;
          return opt;
        }),
      );
    }
    updateMoveListButtons();
    renameListDialog.showModal();
  });

  document.getElementById('moveListUpBtn')?.addEventListener('click', () => {
    if (store.nudgeListOrder(activeListId, 'up')) {
      updateMoveListButtons();
      render();
    }
  });

  document.getElementById('moveListDownBtn')?.addEventListener('click', () => {
    if (store.nudgeListOrder(activeListId, 'down')) {
      updateMoveListButtons();
      render();
    }
  });

  document.getElementById('renameListForm')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const input = document.getElementById('renameListInput') as HTMLInputElement;
    const folderInput = document.getElementById('renameListFolderInput') as HTMLInputElement | null;
    const currentList = store.getActiveLists().find((l) => l.id === activeListId);
    if (currentList && store.isForeignJoinedList(currentList)) {
      store.setListFolder(activeListId, folderInput ? folderInput.value : null);
    } else {
      if (!input.value.trim()) return;
      store.renameList(activeListId, input.value, folderInput ? folderInput.value : undefined);
    }
    void closeTopLayer(renameListDialog);
    showToast(t(store.locale, 'list.renamedToast'));
    render();
  });

  document.getElementById('renameFolderForm')?.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!editingFolderName) return;
    const folderInput = document.getElementById('renameFolderInput') as HTMLInputElement | null;
    store.renameFolder(editingFolderName, folderInput?.value ?? null);
    editingFolderName = null;
    if (renameFolderDialog) void closeTopLayer(renameFolderDialog);
    showToast(t(store.locale, 'list.renamedToast'));
    render();
  });

  document.getElementById('copyChecklistBtn')?.addEventListener('click', () => {
    const viewTitle = document.getElementById('viewTitle') as HTMLElement | null;
    const md = formatTasksAsMarkdownChecklist(
      viewTitle?.textContent || 'Plinglist',
      lastRenderedOpenTasks,
      lastRenderedOpenTasks.length === 0 ? lastRenderedCompletedTasks : [],
    );
    void copyWithFeedback(md, null, 'list.checklistCopied');
  });

  document.getElementById('duplicateListBtn')?.addEventListener('click', () => {
    const currentList = store.getActiveLists().find((l) => l.id === activeListId);
    if (!currentList || store.isSystemTasksList(activeListId) || store.isForeignJoinedList(currentList)) {
      return;
    }
    const copy = store.duplicateList(currentList.id);
    activeView = 'lists';
    activeListId = copy.id;
    showToast(t(store.locale, 'list.duplicatedToast'));
    render();
  });

  document.addEventListener('change', (event) => {
    if (
      event.target instanceof HTMLSelectElement &&
      window.matchMedia?.('(pointer: coarse)').matches
    ) {
      event.target.blur();
    }
  });

  document.getElementById('folderFocusSelect')?.addEventListener('change', (event) => {
    store.setPreferences({ folderFocus: (event.target as HTMLSelectElement).value });
    render();
  });

  function populateWritableListSelect(
    selectEl: HTMLSelectElement,
    placeholderText?: string,
  ): void {
    const opts: Array<HTMLOptionElement | HTMLOptGroupElement> = [];
    if (placeholderText) {
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = placeholderText;
      opts.push(placeholder);
    }
    const writableLists = store.lists.filter(
      (list) => list.deletedAt === null && !store.isReadOnlyList(list.id),
    );
    const ungrouped = writableLists.filter((list) => !store.getEffectiveListFolder(list));
    for (const list of ungrouped) {
      const opt = document.createElement('option');
      opt.value = list.id;
      opt.textContent = list.title;
      opts.push(opt);
    }
    const folders = Array.from(
      new Set(
        writableLists
          .map((list) => store.getEffectiveListFolder(list))
          .filter((f): f is string => Boolean(f)),
      ),
    );
    for (const folder of folders) {
      const group = document.createElement('optgroup');
      group.label = folder;
      for (const list of writableLists.filter((l) => store.getEffectiveListFolder(l) === folder)) {
        const opt = document.createElement('option');
        opt.value = list.id;
        opt.textContent = list.title;
        group.appendChild(opt);
      }
      opts.push(group);
    }
    selectEl.replaceChildren(...opts);
  }

  document.getElementById('newTaskListSelect')?.addEventListener('change', (event) => {
    quickAddSelectedListId = (event.target as HTMLSelectElement).value || null;
    renderQuickAddSuggestions();
  });

  function renderBatchActionBar(): void {
    const bar = document.getElementById('batchActionBar');
    if (!bar) return;
    bar.hidden = !selectionMode;
    if (!selectionMode) return;

    const countEl = document.getElementById('batchSelectedCount');
    if (countEl) {
      countEl.textContent = t(store.locale, 'batch.selectedCount').replace(
        '{count}',
        String(selectedTaskIds.size),
      );
    }

    const hasSelected = selectedTaskIds.size > 0;
    const completeBtn = document.getElementById('batchCompleteBtn') as HTMLButtonElement | null;
    const myDayBtn = document.getElementById('batchMyDayBtn') as HTMLButtonElement | null;
    const deleteBtn = document.getElementById('batchDeleteBtn') as HTMLButtonElement | null;
    const moveSelect = document.getElementById('batchMoveSelect') as HTMLSelectElement | null;
    if (completeBtn) completeBtn.disabled = !hasSelected;
    if (myDayBtn) myDayBtn.disabled = !hasSelected;
    if (deleteBtn) deleteBtn.disabled = !hasSelected;
    if (moveSelect) {
      moveSelect.disabled = !hasSelected;
      populateWritableListSelect(moveSelect, t(store.locale, 'batch.moveTo'));
      moveSelect.value = '';
    }
  }

  document.getElementById('toggleSelectModeBtn')?.addEventListener('click', () => {
    selectionMode = !selectionMode;
    if (selectionMode && taskDialog.open && taskDialog.classList.contains('is-docked')) {
      closeTaskDetailInspector();
    }
    if (!selectionMode) {
      selectedTaskIds.clear();
    }
    render();
  });

  document.getElementById('batchCancelBtn')?.addEventListener('click', () => {
    selectionMode = false;
    selectedTaskIds.clear();
    render();
  });

  document.getElementById('batchSelectAllBtn')?.addEventListener('click', () => {
    if (selectedTaskIds.size === visibleSelectableTaskIds.length) {
      selectedTaskIds.clear();
    } else {
      for (const id of visibleSelectableTaskIds) {
        selectedTaskIds.add(id);
      }
    }
    render();
  });

  document.getElementById('batchCompleteBtn')?.addEventListener('click', () => {
    const ids = Array.from(selectedTaskIds);
    if (ids.length === 0) return;
    store.batchCompleteTasks(ids, true, getLocalIsoDate());
    selectedTaskIds.clear();
    selectionMode = false;
    render();
    showToast(t(store.locale, 'toast.plingDone'));
  });

  document.getElementById('batchMyDayBtn')?.addEventListener('click', () => {
    const ids = Array.from(selectedTaskIds);
    if (ids.length === 0) return;
    store.batchSetMyDay(ids, true, getLocalIsoDate());
    selectedTaskIds.clear();
    selectionMode = false;
    render();
  });

  document.getElementById('batchMoveSelect')?.addEventListener('change', (event) => {
    const select = event.target as HTMLSelectElement;
    const targetListId = select.value;
    const ids = Array.from(selectedTaskIds);
    if (!targetListId || ids.length === 0) return;
    store.batchMoveTasks(ids, targetListId);
    selectedTaskIds.clear();
    selectionMode = false;
    render();
  });

  document.getElementById('batchDeleteBtn')?.addEventListener('click', () => {
    const ids = Array.from(selectedTaskIds);
    if (ids.length === 0) return;
    const deletedIds = store.batchDeleteTasks(ids);
    selectedTaskIds.clear();
    selectionMode = false;
    render();
    if (deletedIds.length > 0) {
      const msg =
        deletedIds.length === 1
          ? t(store.locale, 'toast.taskDeleted')
          : t(store.locale, 'toast.tasksDeleted').replace('{count}', String(deletedIds.length));
      showUndoToast(msg, () => {
        for (const id of deletedIds) {
          store.restoreTask(id);
        }
        render();
        showToast(t(store.locale, 'toast.restored'));
      });
    }
  });

  document.getElementById('viewSortSelect')?.addEventListener('change', (event) => {
    activeSortMode = (event.target as HTMLSelectElement).value as TaskSortMode;
    render();
  });

  document.querySelectorAll<HTMLButtonElement>('[data-planned-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activePlannedFilter = (btn.dataset.plannedFilter as PlannedFilterId) || 'all';
      render();
    });
  });

  document.getElementById('clearCompletedBtn')?.addEventListener('click', () => {
    const count = store.clearCompletedTasks(
      activeView === 'lists' ? activeListId : undefined,
    );
    if (count > 0) {
      showToast(t(store.locale, 'toast.completedCleared'));
      render();
    }
  });

  document.getElementById('deleteListBtn')?.addEventListener('click', () => {
    const currentList = store.getActiveLists().find((l) => l.id === activeListId);
    if (!currentList || store.isSystemTasksList(activeListId) || store.getActiveLists().length <= 1) {
      return;
    }
    if (store.isForeignJoinedList(currentList)) {
      store.leaveSharedList(currentList.id);
      activeView = 'my-day';
      activeListId = store.getDefaultTasksListId();
      showToast(t(store.locale, 'toast.leftSharedList'));
      render();
      return;
    }
    if (currentList.shared) {
      showToast(t(store.locale, 'toast.unshareBeforeDelete'));
      return;
    }
    requestDeleteConfirmation(t(store.locale, 'confirm.deleteListPrompt'), () => {
      store.deleteList(currentList.id);
      activeView = 'my-day';
      activeListId = store.getDefaultTasksListId();
      showToast(t(store.locale, 'list.deletedToast'));
      render();
    });
  });

  document.getElementById('emptyTrashBtn')?.addEventListener('click', () => {
    requestDeleteConfirmation(t(store.locale, 'confirm.emptyTrashPrompt'), () => {
      store.emptyTrash();
      showToast(t(store.locale, 'toast.trashEmptied'));
      render();
    });
  });

  async function copyWithFeedback(
    text: string,
    fallbackInput: HTMLInputElement | null,
    successToastKey: TranslationKey,
  ): Promise<void> {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard API unavailable');
      }
      await navigator.clipboard.writeText(text);
      showToast(t(store.locale, successToastKey));
    } catch {
      if (fallbackInput) {
        fallbackInput.focus();
        fallbackInput.select();
      }
      showToast(t(store.locale, 'toast.copyFallback'));
    }
  }

  document.getElementById('copySettingsPairUrlBtn')?.addEventListener('click', async () => {
    store.forceFullSync();
    void runSyncNow();
    const pairUrl = store.getPairingUrl(
      getShareBaseOrigin(window.location.origin, store.serverUrl),
    );
    const input = document.getElementById('settingsSyncKeyInput') as HTMLInputElement | null;
    await copyWithFeedback(pairUrl, input, 'share.pairCopied');
  });

  document.getElementById('shareListBtn')?.addEventListener('click', () => openShareModal());
  document
    .getElementById('openPairPromptBtn')
    ?.addEventListener('click', () => openShareModal({ focusPairing: true }));
  document.getElementById('dismissPairPromptBtn')?.addEventListener('click', () => {
    dismissPairPrompt();
    render();
  });
  document.getElementById('shareListSelect')?.addEventListener('change', (event) => {
    refreshShareDialogState((event.target as HTMLSelectElement).value);
  });
  document.getElementById('shareReadOnlyCheckbox')?.addEventListener('change', () => {
    const listId = (document.getElementById('shareListSelect') as HTMLSelectElement).value;
    refreshShareDialogState(listId);
  });

  document.getElementById('copyInviteUrlBtn')?.addEventListener('click', async (event) => {
    const btn = event.currentTarget as HTMLButtonElement;
    const listId = (document.getElementById('shareListSelect') as HTMLSelectElement).value;
    const readOnly = Boolean(
      (document.getElementById('shareReadOnlyCheckbox') as HTMLInputElement | null)?.checked,
    );
    btn.dataset.loading = 'true';
    btn.disabled = true;
    try {
      const { inviteUrl } = store.shareList(
        listId,
        getShareBaseOrigin(window.location.origin, store.serverUrl),
        { readOnly },
      );
      refreshShareDialogState(listId);
      render();
      void runSyncNow();
      trackDiagnostic('list_shared');
      const input = document.getElementById('shareInviteUrlInput') as HTMLInputElement | null;
      await copyWithFeedback(inviteUrl, input, 'list.inviteCopied');
    } catch (err) {
      if (err instanceof SharedListLimitError) {
        refreshShareDialogState(listId);
        showToast(t(store.locale, 'toast.shareLimitReached'));
      } else {
        showToast(t(store.locale, 'toast.copyFallback'));
      }
    } finally {
      delete btn.dataset.loading;
      btn.disabled = false;
    }
  });

  document.getElementById('copyPairUrlBtn')?.addEventListener('click', async () => {
    dismissPairPrompt();
    store.forceFullSync();
    void runSyncNow();
    const input = document.getElementById('sharePairUrlInput') as HTMLInputElement | null;
    const val = input?.value ?? '';
    await copyWithFeedback(val, input, 'share.pairCopied');
    render();
  });

  document.getElementById('nativeShareInviteBtn')?.addEventListener('click', async () => {
    const listId = (document.getElementById('shareListSelect') as HTMLSelectElement).value;
    const readOnly = Boolean(
      (document.getElementById('shareReadOnlyCheckbox') as HTMLInputElement | null)?.checked,
    );
    try {
      const { inviteUrl } = store.shareList(
        listId,
        getShareBaseOrigin(window.location.origin, store.serverUrl),
        { readOnly },
      );
      refreshShareDialogState(listId);
      render();
      void runSyncNow();
      trackDiagnostic('list_shared');
      await navigator
        .share?.({ title: 'Plinglist', text: t(store.locale, 'share.listSectionTitle'), url: inviteUrl })
        .catch(() => undefined);
    } catch (err) {
      if (err instanceof SharedListLimitError) {
        refreshShareDialogState(listId);
        showToast(t(store.locale, 'toast.shareLimitReached'));
      }
    }
  });

  document.getElementById('unshareListBtn')?.addEventListener('click', () => {
    const listId = (document.getElementById('shareListSelect') as HTMLSelectElement).value;
    store.unshareList(listId);
    refreshShareDialogState(listId);
    render();
    void runSyncNow();
    showToast(t(store.locale, 'list.unsharedToast'));
  });

  document.getElementById('nativeSharePairBtn')?.addEventListener('click', async () => {
    dismissPairPrompt();
    store.forceFullSync();
    void runSyncNow();
    const url = (document.getElementById('sharePairUrlInput') as HTMLInputElement).value;
    await navigator
      .share?.({ title: 'Plinglist Sync', text: t(store.locale, 'share.pairSectionTitle'), url })
      .catch(() => undefined);
    render();
  });

  const joinSharedListInputEl = document.getElementById(
    'joinSharedListInput',
  ) as HTMLInputElement | null;
  const stripJoinInputUrl = (): void => {
    if (!joinSharedListInputEl || !/[/:?=\s]/.test(joinSharedListInputEl.value)) return;
    const raw = joinSharedListInputEl.value;
    const looksLikePairing =
      raw.includes('pair=') ||
      raw.includes('key=') ||
      extractSyncKeyFromInput(raw).startsWith('pling-');
    const stripped = looksLikePairing
      ? extractSyncKeyFromInput(raw)
      : extractInviteTokenFromInput(raw);
    if (stripped && stripped !== raw) {
      joinSharedListInputEl.value = stripped;
    }
  };
  joinSharedListInputEl?.addEventListener('input', stripJoinInputUrl);
  joinSharedListInputEl?.addEventListener('change', stripJoinInputUrl);

  document.getElementById('joinSharedListForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = document.getElementById('joinSharedListInput') as HTMLInputElement;
    const btn = document.getElementById('joinSharedListBtn') as HTMLButtonElement;
    const rawValue = input.value.trim();
    if (!rawValue) return;
    btn.dataset.loading = 'true';
    btn.disabled = true;
    try {
      const looksLikePairing =
        rawValue.includes('pair=') ||
        rawValue.includes('key=') ||
        extractSyncKeyFromInput(rawValue).startsWith('pling-');
      if (looksLikePairing) {
        const res = await store.pairWithSyncKey(rawValue, undefined, { replaceOldestDevice: true });
        if (res.synced) {
          selectBestViewAfterPairing();
          hasSyncedOnce = true;
          input.value = '';
          trackDiagnostic('device_paired');
          await closeTopLayer(shareDialog);
          showToast(t(store.locale, 'toast.devicePaired'));
        } else {
          showToast(
            t(
              store.locale,
              store.lastSyncErrorCode === 'DEVICE_LIMIT_REACHED'
                ? 'toast.deviceLimitReached'
                : 'toast.pairFailed',
            ),
          );
        }
        render();
        return;
      }
      const joinedList = await store.joinSharedListByToken(rawValue);
      hasSyncedOnce = true;
      activeView = 'lists';
      activeListId = joinedList.id;
      input.value = '';
      syncRealtimeSubscription();
      trackDiagnostic('list_joined');
      await closeTopLayer(shareDialog);
      showToast(`${joinedList.title} (${t(store.locale, 'list.sharedBadge')})`);
      render();
    } catch {
      showToast(t(store.locale, 'toast.joinFailed'));
    } finally {
      delete btn.dataset.loading;
      btn.disabled = false;
    }
  });

  document.getElementById('detailMyDayBtn')?.addEventListener('click', () => {
    if (!editingTaskId) return;
    commitTaskDetailEdits();
    store.toggleTaskMyDay(editingTaskId, getLocalIsoDate());
    openTaskDetail(editingTaskId);
    render();
  });

  document.getElementById('detailStarBtn')?.addEventListener('click', () => {
    if (!editingTaskId) return;
    commitTaskDetailEdits();
    store.toggleTaskStarred(editingTaskId);
    openTaskDetail(editingTaskId);
    render();
  });

  document.getElementById('aboutShareAppBtn')?.addEventListener('click', async () => {
    const websiteUrl = LOCALE_META[store.locale]?.websiteOriginUrl ?? 'https://plinglist.com';
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'Plinglist', url: websiteUrl });
        trackDiagnostic('app_shared');
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    await copyWithFeedback(websiteUrl, null, 'list.inviteCopied');
    trackDiagnostic('app_shared');
  });

  function addPendingStepFromDetailInput(): void {
    if (!editingTaskId) return;
    const input = document.getElementById('detailNewStepInput') as HTMLInputElement;
    if (!input.value.trim()) return;
    const updated = store.addTaskStep(editingTaskId, input.value);
    input.value = '';
    renderDetailSteps(updated);
    render();
  }

  document.getElementById('detailAddStepBtn')?.addEventListener('click', addPendingStepFromDetailInput);

  document.getElementById('detailNewStepInput')?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (event.isComposing || event.keyCode === 229) {
        return;
      }
      addPendingStepFromDetailInput();
    }
  });

  document.getElementById('detailNewStepInput')?.addEventListener('paste', (event) => {
    if (!editingTaskId) return;
    const currentTask = store.tasks.find((item) => item.id === editingTaskId && item.deletedAt === null);
    if (!currentTask || store.isReadOnlyList(currentTask.listId)) return;
    const text = event.clipboardData?.getData('text/plain') ?? '';
    const lines = parseMultilineTaskLines(text);
    if (lines.length < 2) return;
    event.preventDefault();
    let updated = currentTask;
    for (const line of lines) {
      updated = store.addTaskStep(editingTaskId, line.title.slice(0, 160));
    }
    const input = document.getElementById('detailNewStepInput') as HTMLInputElement;
    input.value = '';
    renderDetailSteps(updated);
    render();
  });

  document.getElementById('detailCompleteBtn')?.addEventListener('click', () => {
    if (!editingTaskId) return;
    commitTaskDetailEdits();
    const current = store.tasks.find((item) => item.id === editingTaskId && item.deletedAt === null);
    if (!current || store.isReadOnlyList(current.listId)) return;
    const prevCompleted = current.completed;
    const prevHistory = current.completionHistory ? [...current.completionHistory] : [];
    const { completedTask, nextRecurringTask } = store.toggleTaskCompleted(
      current.id,
      getLocalIsoDate(),
    );
    if (!prevCompleted && completedTask.completed) {
      if (store.soundEnabled) playPlingChime();
      navigator.vibrate?.(15);
      trackDiagnostic('task_completed');
      const msg = nextRecurringTask
        ? `${t(store.locale, 'toast.plingDone')} (${t(store.locale, 'toast.nextRecurring')})`
        : t(store.locale, 'toast.plingDone');
      showUndoToast(
        msg,
        () => {
          const restored = store.undoTaskCompletion(
            completedTask.id,
            nextRecurringTask?.id ?? null,
            prevHistory,
          );
          if (restored && editingTaskId === restored.id) {
            syncDetailCompleteButton(restored, store.isReadOnlyList(restored.listId));
          }
          render();
        },
        3200,
      );
    }
    syncDetailCompleteButton(completedTask, false);
    render();
  });

  document.getElementById('detailDeleteBtn')?.addEventListener('click', () => {
    if (!editingTaskId) return;
    const taskIdToDelete = editingTaskId;
    requestDeleteConfirmation(t(store.locale, 'confirm.deleteTaskPrompt'), () => {
      store.deleteTask(taskIdToDelete);
      closeTaskDetailInspector({ skipCommit: true });
      showUndoToast(t(store.locale, 'toast.taskDeleted'), () => {
        store.restoreTask(taskIdToDelete);
        render();
        showToast(t(store.locale, 'toast.restored'));
      });
    });
  });

  function commitTaskDetailEdits(): void {
    if (!editingTaskId) return;
    const currentTask = store.tasks.find((item) => item.id === editingTaskId);
    if (!currentTask || store.isReadOnlyList(currentTask.listId)) return;
    document
      .querySelectorAll<HTMLInputElement>('#detailStepsList .step-title-input')
      .forEach((stepInput) => {
        const stepId = stepInput.dataset.stepId;
        const nextTitle = stepInput.value.trim();
        if (stepId && nextTitle) {
          const existing = currentTask.steps.find((s) => s.id === stepId);
          if (existing && existing.title !== nextTitle) {
            store.updateTaskStepTitle(currentTask.id, stepId, nextTitle);
          }
        }
      });
    addPendingStepFromDetailInput();
    const recurrenceUnit = (
      document.getElementById('detailRecurrenceSelect') as HTMLSelectElement
    ).value as RecurrenceUnit | '';
    const rawInterval = Number(
      (document.getElementById('detailRecurrenceIntervalInput') as HTMLInputElement | null)?.value ??
        '1',
    );
    const reminderAt =
      (document.getElementById('detailReminderInput') as HTMLInputElement).value || null;
    if (reminderAt) {
      if (isNativeShellOrigin()) {
        const localNotifications = (
          window as {
            Capacitor?: {
              Plugins?: {
                LocalNotifications?: {
                  checkPermissions?: () => Promise<{ display?: string }>;
                  requestPermissions?: () => Promise<{ display?: string }>;
                };
              };
            };
          }
        ).Capacitor?.Plugins?.LocalNotifications;
        void localNotifications
          ?.checkPermissions?.()
          .then((perm) =>
            perm?.display === 'granted' ? perm : localNotifications?.requestPermissions?.(),
          )
          .catch(() => undefined);
      } else if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        void Notification.requestPermission().catch(() => undefined);
      }
    }
    const listSelect = document.getElementById('detailListSelect') as HTMLSelectElement | null;
    const nextListId = listSelect?.value;
    const assigneeInput = document.getElementById(
      'detailAssigneeInput',
    ) as HTMLInputElement | null;
    store.updateTask(editingTaskId, {
      title: (document.getElementById('detailTitleInput') as HTMLInputElement).value,
      dueDate: (document.getElementById('detailDueDateInput') as HTMLInputElement).value || null,
      reminderAt,
      recurrence: formatRecurrencePattern(recurrenceUnit, rawInterval),
      note: (document.getElementById('detailNoteInput') as HTMLTextAreaElement).value,
      ...(assigneeInput ? { assignee: assigneeInput.value } : {}),
      ...(nextListId ? { listId: nextListId } : {}),
    });
  }

  function requestReminderPermissionOnGesture(): void {
    const localNotifications = getCapacitorLocalNotifications();
    if (localNotifications?.checkPermissions) {
      void localNotifications
        .checkPermissions()
        .then((perm) =>
          perm?.display === 'granted' ? perm : localNotifications.requestPermissions?.(),
        )
        .catch(() => undefined);
    } else if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      void Notification.requestPermission().catch(() => undefined);
    }
  }

  function autoCommitDockedDetail(): void {
    if (!editingTaskId || !taskDialog.open || !taskDialog.classList.contains('is-docked')) return;
    commitTaskDetailEdits();
    const task = store.tasks.find((item) => item.id === editingTaskId && item.deletedAt === null);
    if (task) {
      const detailLinksEl = document.getElementById('detailDetectedLinks');
      if (detailLinksEl) {
        detailLinksEl.replaceChildren();
        const urls = extractTaskUrls(`${task.title}\n${task.note}`);
        detailLinksEl.hidden = urls.length === 0;
        for (const url of urls) {
          const link = document.createElement('a');
          link.href = url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.className = 'task-link-chip';
          link.textContent = url.replace(/^https?:\/\//i, '').replace(/\/$/, '');
          detailLinksEl.appendChild(link);
        }
      }
    }
    render();
  }

  [
    'detailTitleInput',
    'detailDueDateInput',
    'detailReminderInput',
    'detailRecurrenceSelect',
    'detailRecurrenceIntervalInput',
    'detailNoteInput',
    'detailAssigneeInput',
    'detailListSelect',
  ].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', autoCommitDockedDetail);
  });

  document.getElementById('presetDueTodayBtn')?.addEventListener('click', () => {
    (document.getElementById('detailDueDateInput') as HTMLInputElement).value = getLocalIsoDate();
    autoCommitDockedDetail();
  });
  document.getElementById('presetDueTomorrowBtn')?.addEventListener('click', () => {
    (document.getElementById('detailDueDateInput') as HTMLInputElement).value = computeNextDueDate(
      getLocalIsoDate(),
      'daily',
    );
    autoCommitDockedDetail();
  });
  document.getElementById('presetDueNextWeekBtn')?.addEventListener('click', () => {
    (document.getElementById('detailDueDateInput') as HTMLInputElement).value = computeNextDueDate(
      getLocalIsoDate(),
      'weekly',
    );
    autoCommitDockedDetail();
  });
  document.getElementById('clearDueDateBtn')?.addEventListener('click', () => {
    (document.getElementById('detailDueDateInput') as HTMLInputElement).value = '';
    autoCommitDockedDetail();
  });
  document.getElementById('detailReminderInput')?.addEventListener('change', (event) => {
    if ((event.target as HTMLInputElement).value) {
      requestReminderPermissionOnGesture();
    }
  });
  document.getElementById('presetRemPlus1hBtn')?.addEventListener('click', () => {
    (document.getElementById('detailReminderInput') as HTMLInputElement).value =
      computeSnoozedReminderIso(Date.now(), 'plus-1h');
    requestReminderPermissionOnGesture();
    autoCommitDockedDetail();
  });
  document.getElementById('presetRemTodayBtn')?.addEventListener('click', () => {
    (document.getElementById('detailReminderInput') as HTMLInputElement).value =
      `${getLocalIsoDate()}T18:00`;
    requestReminderPermissionOnGesture();
    autoCommitDockedDetail();
  });
  document.getElementById('presetRemTomorrowBtn')?.addEventListener('click', () => {
    const tomorrow = computeNextDueDate(getLocalIsoDate(), 'daily');
    (document.getElementById('detailReminderInput') as HTMLInputElement).value =
      `${tomorrow}T09:00`;
    requestReminderPermissionOnGesture();
    autoCommitDockedDetail();
  });
  document.getElementById('clearReminderBtn')?.addEventListener('click', () => {
    (document.getElementById('detailReminderInput') as HTMLInputElement).value = '';
    autoCommitDockedDetail();
  });

  document.getElementById('detailRecurrenceSelect')?.addEventListener('change', () => {
    const intervalInput = document.getElementById(
      'detailRecurrenceIntervalInput',
    ) as HTMLInputElement | null;
    if (intervalInput && (!Number.isFinite(Number(intervalInput.value)) || Number(intervalInput.value) < 1)) {
      intervalInput.value = '1';
    }
    syncDetailRecurrenceControls();
  });
  document
    .getElementById('detailRecurrenceIntervalInput')
    ?.addEventListener('input', syncDetailRecurrenceControls);
  document
    .getElementById('detailRecurrenceIntervalInput')
    ?.addEventListener('change', syncDetailRecurrenceControls);

  document.getElementById('taskDetailForm')?.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!editingTaskId) return;
    commitTaskDetailEdits();
    closeTaskDetailInspector({ skipCommit: true });
  });

  taskDialog.addEventListener('close', () => {
    if (suppressDetailCloseCommit || taskDialog.open) return;
    taskDialog.classList.remove('is-docked');
    taskDialog.setAttribute('closedby', 'any');
    appShellEl?.classList.remove('has-detail-pane');
    if (!editingTaskId) {
      syncInspectorActiveRows();
      return;
    }
    commitTaskDetailEdits();
    editingTaskId = null;
    render();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!taskDialog.open || !taskDialog.classList.contains('is-docked')) return;
    const modalOpen = [
      shareDialog,
      renameListDialog,
      renameFolderDialog,
      importDialog,
      settingsDialog,
      helpDialog,
      legalDialog,
      confirmDeleteDialog,
    ].some((d) => Boolean(d?.open));
    if (modalOpen) return;
    event.preventDefault();
    closeTaskDetailInspector();
  });

  window.addEventListener('resize', () => {
    if (taskDialog.open && editingTaskId) {
      if (isDesktopInspectorViewport() !== taskDialog.classList.contains('is-docked')) {
        openTaskDetail(editingTaskId);
      }
    }
  });

  async function triggerLocalBackupDownload(
    filename: string,
    content: string,
    mimeType: string,
  ): Promise<void> {
    if (
      isNativeShellOrigin() &&
      !/Windows NT/i.test(navigator.userAgent ?? '') &&
      typeof File === 'function' &&
      typeof navigator.share === 'function'
    ) {
      try {
        const file = new File([content], filename, { type: mimeType });
        if (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: filename });
          return;
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    const blob = new Blob([content], { type: mimeType });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }

  document.getElementById('exportBackupJsonBtn')?.addEventListener('click', () => {
    void triggerLocalBackupDownload(
      `plinglist-backup-${getLocalIsoDate()}.json`,
      store.exportBackupJson(),
      'application/json;charset=utf-8',
    );
  });

  document.getElementById('exportBackupCsvBtn')?.addEventListener('click', () => {
    void triggerLocalBackupDownload(
      `plinglist-backup-${getLocalIsoDate()}.csv`,
      store.exportBackupCsv(),
      'text/csv;charset=utf-8',
    );
  });

  let pendingImportRawText: string | null = null;
  const resetImportInputState = (): void => {
    pendingImportRawText = null;
    const textarea = document.getElementById('importJsonInput') as HTMLTextAreaElement | null;
    if (textarea) {
      textarea.value = '';
      textarea.placeholder = '';
    }
  };

  document.getElementById('openImportBtn')?.addEventListener('click', () => {
    closeMobileDrawer();
    if (settingsDialog.open) {
      void closeTopLayer(settingsDialog);
    }
    resetImportInputState();
    (document.getElementById('importErrorText') as HTMLElement).hidden = true;
    importDialog.showModal();
  });

  document.getElementById('importJsonInput')?.addEventListener('input', () => {
    pendingImportRawText = null;
  });

  document.getElementById('importFileInput')?.addEventListener('change', async (event) => {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const text = await file.text();
    const textarea = document.getElementById('importJsonInput') as HTMLTextAreaElement;
    if (text.length > 100_000) {
      pendingImportRawText = text;
      textarea.value = '';
      textarea.placeholder = `${file.name} (${Math.ceil(text.length / 1024)} KB)`;
    } else {
      pendingImportRawText = null;
      textarea.value = text;
      textarea.placeholder = '';
    }
  });

  document.getElementById('loadSampleImportBtn')?.addEventListener('click', () => {
    pendingImportRawText = null;
    const textarea = document.getElementById('importJsonInput') as HTMLTextAreaElement;
    textarea.placeholder = '';
    textarea.value = buildSampleWunderlistJson(store.locale);
  });

  document.getElementById('importForm')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const textarea = document.getElementById('importJsonInput') as HTMLTextAreaElement;
    const errEl = document.getElementById('importErrorText') as HTMLElement;
    const payload = pendingImportRawText ?? textarea.value;
    try {
      const stats = store.importJson(payload);
      errEl.hidden = true;
      resetImportInputState();
      void closeTopLayer(importDialog);
      trackDiagnostic('import_completed');
      showToast(
        `${t(store.locale, 'importer.success')}: +${stats.importedLists} / +${stats.importedTasks}`,
      );
      render();
    } catch {
      errEl.textContent = t(store.locale, 'importer.error');
      errEl.hidden = false;
    }
  });

  function wireTablistKeyboard(
    tablist: HTMLElement | null,
    onSelect: (tab: HTMLButtonElement) => void,
  ): void {
    if (!tablist) return;
    tablist.addEventListener('keydown', (event) => {
      const tabs = Array.from(tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
      const currentIdx = tabs.indexOf(document.activeElement as HTMLButtonElement);
      if (currentIdx < 0) return;
      let nextIdx = -1;
      if (event.key === 'ArrowRight') nextIdx = (currentIdx + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') nextIdx = (currentIdx - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') nextIdx = 0;
      else if (event.key === 'End') nextIdx = tabs.length - 1;
      if (nextIdx >= 0) {
        event.preventDefault();
        tabs[nextIdx].focus();
        onSelect(tabs[nextIdx]);
      }
    });
  }

  function selectSettingsTab(tabName: 'general' | 'lists' | 'sync' | 'about'): void {
    document.querySelectorAll<HTMLButtonElement>('[data-settings-tab]').forEach((tab) => {
      const isSelected = tab.dataset.settingsTab === tabName;
      tab.setAttribute('aria-selected', String(isSelected));
      tab.tabIndex = isSelected ? 0 : -1;
    });
    document.querySelectorAll<HTMLElement>('[data-settings-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.settingsPanel !== tabName;
    });
  }

  document.querySelectorAll<HTMLButtonElement>('[data-settings-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.settingsTab as 'general' | 'lists' | 'sync' | 'about' | undefined;
      if (target) selectSettingsTab(target);
    });
  });

  wireTablistKeyboard(settingsDialog.querySelector('[role="tablist"]'), (tab) => {
    const target = tab.dataset.settingsTab as 'general' | 'lists' | 'sync' | 'about' | undefined;
    if (target) selectSettingsTab(target);
  });

  document.getElementById('openSettingsBtn')?.addEventListener('click', () => {
    closeMobileDrawer();
    selectSettingsTab('general');
    (document.getElementById('settingsLocaleSelect') as HTMLSelectElement).value = store.locale;
    const themeSelect = document.getElementById('settingsThemeSelect') as HTMLSelectElement | null;
    if (themeSelect) themeSelect.value = store.preferences.theme;
    const displayNameInput = document.getElementById(
      'settingsDisplayNameInput',
    ) as HTMLInputElement | null;
    if (displayNameInput) displayNameInput.value = store.preferences.displayName;
    const syncKeyInput = document.getElementById('settingsSyncKeyInput') as HTMLInputElement;
    syncKeyInput.value = store.syncKey;
    syncKeyInput.readOnly = true;
    const editSyncKeyBtn = document.getElementById('editSettingsSyncKeyBtn') as HTMLButtonElement | null;
    if (editSyncKeyBtn) editSyncKeyBtn.hidden = false;
    (document.getElementById('settingsServerUrlInput') as HTMLInputElement).value = store.serverUrl;
    (document.getElementById('settingsSoundCheckbox') as HTMLInputElement).checked =
      store.soundEnabled;
    (document.getElementById('settingsAddNewOnTopCheckbox') as HTMLInputElement).checked =
      store.preferences.addNewTasksOnTop;
    (document.getElementById('settingsMoveStarredToTopCheckbox') as HTMLInputElement).checked =
      store.preferences.moveStarredToTop;
    (document.getElementById('settingsConfirmDeleteCheckbox') as HTMLInputElement).checked =
      store.preferences.confirmBeforeDelete;
    (document.getElementById('settingsAutoDueTodayCheckbox') as HTMLInputElement).checked =
      store.preferences.autoAddDueTodayToMyDay;
    (document.getElementById('settingsAutoHideEmptyCheckbox') as HTMLInputElement).checked =
      store.preferences.autoHideEmptySmartLists;
    (document.getElementById('settingsShowAllListCheckbox') as HTMLInputElement).checked =
      store.preferences.showAllSmartList;
    const syncEnabledCheckbox = document.getElementById(
      'settingsSyncEnabledCheckbox',
    ) as HTMLInputElement | null;
    if (syncEnabledCheckbox) syncEnabledCheckbox.checked = store.preferences.syncEnabled;
    const telemetrySupported = store.isTelemetrySupported();
    const telemetryCheckbox = document.getElementById(
      'settingsTelemetryCheckbox',
    ) as HTMLInputElement;
    telemetryCheckbox.checked = telemetrySupported && store.preferences.telemetryEnabled;
    telemetryCheckbox.disabled = !telemetrySupported;
    const telemetryHint = document.getElementById(
      'settingsTelemetryHint',
    ) as HTMLElement | null;
    if (telemetryHint) telemetryHint.hidden = !telemetrySupported;
    const telemetrySelfHostedHint = document.getElementById(
      'settingsTelemetrySelfHostedHint',
    ) as HTMLElement | null;
    if (telemetrySelfHostedHint) telemetrySelfHostedHint.hidden = telemetrySupported;
    updateSyncLabels();
    (document.getElementById('settingsErrorText') as HTMLElement).hidden = true;
    settingsDialog.showModal();
  });

  function selectLegalTab(tabName: 'imprint' | 'privacy'): void {
    document.querySelectorAll<HTMLButtonElement>('[data-legal-tab]').forEach((tab) => {
      const isSelected = tab.dataset.legalTab === tabName;
      tab.setAttribute('aria-selected', String(isSelected));
      tab.tabIndex = isSelected ? 0 : -1;
    });
    document.querySelectorAll<HTMLElement>('[data-legal-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.legalPanel !== tabName;
    });
  }

  document.querySelectorAll<HTMLButtonElement>('[data-legal-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.legalTab as 'imprint' | 'privacy' | undefined;
      if (target) selectLegalTab(target);
    });
  });

  wireTablistKeyboard(legalDialog.querySelector('[role="tablist"]'), (tab) => {
    const target = tab.dataset.legalTab as 'imprint' | 'privacy' | undefined;
    if (target) selectLegalTab(target);
  });

  const openHelpModal = (): void => {
    closeMobileDrawer();
    if (settingsDialog.open) void closeTopLayer(settingsDialog);
    helpDialog.showModal();
  };
  const openLegalModal = (tabName: 'imprint' | 'privacy' = 'imprint'): void => {
    closeMobileDrawer();
    if (settingsDialog.open) void closeTopLayer(settingsDialog);
    selectLegalTab(tabName);
    legalDialog.showModal();
  };
  document.getElementById('openHelpBtn')?.addEventListener('click', openHelpModal);
  const showOperatorLegal = isOfficialCloudOrigin() || isNativeShellOrigin();
  if (!showOperatorLegal) {
    const sidebarLegalRow = document.querySelector<HTMLElement>('.sidebar-legal-row');
    if (sidebarLegalRow) sidebarLegalRow.hidden = true;
    const settingsImprintBtn = document.getElementById('openSettingsImprintBtn');
    const settingsPrivacyBtn = document.getElementById('openSettingsPrivacyBtn');
    settingsImprintBtn?.setAttribute('hidden', '');
    settingsPrivacyBtn?.setAttribute('hidden', '');
    const metaRow = settingsImprintBtn?.parentElement;
    if (metaRow) {
      metaRow.querySelectorAll<HTMLElement>('span[aria-hidden="true"]').forEach((sep) => {
        if (sep.previousElementSibling === document.getElementById('aboutGuideLink') || sep.previousElementSibling === settingsImprintBtn) {
          sep.hidden = true;
        }
      });
    }
  }
  document.getElementById('openImprintBtn')?.addEventListener('click', () => openLegalModal('imprint'));
  document
    .getElementById('openSettingsImprintBtn')
    ?.addEventListener('click', () => openLegalModal('imprint'));
  document.getElementById('openPrivacyBtn')?.addEventListener('click', () => openLegalModal('privacy'));
  document
    .getElementById('openSettingsPrivacyBtn')
    ?.addEventListener('click', () => openLegalModal('privacy'));

  const settingsSyncKeyInputEl = document.getElementById(
    'settingsSyncKeyInput',
  ) as HTMLInputElement | null;
  const stripSettingsSyncKeyInputUrl = (): void => {
    if (!settingsSyncKeyInputEl || settingsSyncKeyInputEl.readOnly) return;
    if (!/[/:?=\s]/.test(settingsSyncKeyInputEl.value)) return;
    const stripped = extractSyncKeyFromInput(settingsSyncKeyInputEl.value);
    if (stripped && stripped !== settingsSyncKeyInputEl.value) {
      settingsSyncKeyInputEl.value = stripped;
    }
  };
  settingsSyncKeyInputEl?.addEventListener('input', stripSettingsSyncKeyInputUrl);
  settingsSyncKeyInputEl?.addEventListener('change', stripSettingsSyncKeyInputUrl);

  document.getElementById('editSettingsSyncKeyBtn')?.addEventListener('click', () => {
    const syncKeyInput = document.getElementById('settingsSyncKeyInput') as HTMLInputElement | null;
    const editBtn = document.getElementById('editSettingsSyncKeyBtn') as HTMLButtonElement | null;
    if (!syncKeyInput) return;
    syncKeyInput.readOnly = false;
    if (editBtn) editBtn.hidden = true;
    syncKeyInput.focus();
    syncKeyInput.select();
  });

  document.getElementById('manualSyncBtn')?.addEventListener('click', async () => {
    const btn = document.getElementById('manualSyncBtn') as HTMLButtonElement | null;
    const errEl = document.getElementById('settingsErrorText') as HTMLElement | null;
    const syncKeyInput = document.getElementById('settingsSyncKeyInput') as HTMLInputElement | null;
    const serverUrlInput = document.getElementById(
      'settingsServerUrlInput',
    ) as HTMLInputElement | null;
    const editBtn = document.getElementById('editSettingsSyncKeyBtn') as HTMLButtonElement | null;

    if (serverUrlInput && serverUrlInput.value.trim()) {
      try {
        store.setServerUrl(serverUrlInput.value);
      } catch {
        if (errEl) {
          selectSettingsTab('sync');
          errEl.textContent = t(store.locale, 'settings.serverUrlInvalid');
          errEl.hidden = false;
        }
        return;
      }
    }

    let shouldPairReset = false;
    let syncKeyToPair: string | null = null;
    if (syncKeyInput) {
      const rawVal = syncKeyInput.value.trim();
      const candidate = extractSyncKeyFromInput(rawVal);
      const wasUnlocked = !syncKeyInput.readOnly || /[/:?=\s]/.test(rawVal);
      if (candidate !== store.syncKey || wasUnlocked) {
        try {
          const clean = extractSyncKeyFromInput(rawVal);
          if (clean.length < 8) throw new Error('Sync-Key too short');
          syncKeyToPair = rawVal;
          shouldPairReset = true;
        } catch {
          if (errEl) {
            selectSettingsTab('sync');
            errEl.textContent = t(store.locale, 'settings.syncKeyInvalid');
            errEl.hidden = false;
          }
          return;
        }
      }
    }
    if (errEl) errEl.hidden = true;

    if (btn) {
      btn.disabled = true;
      btn.dataset.loading = 'true';
    }
    try {
      let res: { synced: boolean; pulledTasks: number };
      if (syncKeyToPair) {
        res = await store.pairWithSyncKey(syncKeyToPair, undefined, { replaceOldestDevice: true });
      } else {
        store.forceFullSync();
        res = await store.syncWithServer(undefined, { replaceOldestDevice: true });
      }
      if (res.synced) {
        if (syncKeyInput) {
          syncKeyInput.value = store.syncKey;
          syncKeyInput.readOnly = true;
          if (editBtn) editBtn.hidden = false;
        }
        hasSyncedOnce = true;
        deviceLimitNotified = false;
        if (shouldPairReset || res.pulledTasks > 0) {
          selectBestViewAfterPairing();
        }
        if (shouldPairReset) {
          showToast(t(store.locale, 'toast.devicePaired'));
          trackDiagnostic('device_paired');
        }
        render();
      } else if (shouldPairReset) {
        showToast(t(store.locale, 'toast.pairFailed'));
        trackDiagnostic('device_paired');
        render();
      } else if (store.lastSyncErrorCode === 'DEVICE_LIMIT_REACHED') {
        showToast(t(store.locale, 'toast.deviceLimitReached'));
      }
      updateSyncLabels();
    } finally {
      if (btn) {
        delete btn.dataset.loading;
        btn.disabled = false;
      }
    }
  });

  document.getElementById('deleteWorkspaceBtn')?.addEventListener('click', () => {
    const btn = document.getElementById('deleteWorkspaceBtn') as HTMLButtonElement | null;
    requestDeleteConfirmation(t(store.locale, 'confirm.deleteWorkspacePrompt'), () => {
      void (async () => {
        if (btn) {
          btn.disabled = true;
          btn.dataset.loading = 'true';
        }
        try {
          const ok = await store.deleteCloudAndResetLocal();
          if (!ok && store.preferences.syncEnabled) {
            showToast(t(store.locale, 'sync.error'));
            return;
          }
          showToast(t(store.locale, ok ? 'toast.workspaceDeleted' : 'sync.offline'));
          hasSyncedOnce = false;
          syncRealtimeSubscription();
          activeView = 'my-day';
          activeListId = store.getDefaultTasksListId();
          searchQuery = '';
          if (searchInput) searchInput.value = '';
          if (settingsDialog.open) void closeTopLayer(settingsDialog);
          render();
        } finally {
          if (btn) {
            delete btn.dataset.loading;
            btn.disabled = false;
          }
        }
      })();
    });
  });

  document.getElementById('settingsForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errEl = document.getElementById('settingsErrorText') as HTMLElement;
    const nextLocale = normalizeSupportedLocale(
      (document.getElementById('settingsLocaleSelect') as HTMLSelectElement).value,
      store.locale,
    );
    await ensureLocaleLoaded(nextLocale);
    const nextTheme = normalizeThemePreference(
      (document.getElementById('settingsThemeSelect') as HTMLSelectElement | null)?.value,
    );
    const nextSyncKey = (document.getElementById('settingsSyncKeyInput') as HTMLInputElement).value;
    const nextUrl = (document.getElementById('settingsServerUrlInput') as HTMLInputElement).value;
    const nextSound = (document.getElementById('settingsSoundCheckbox') as HTMLInputElement)
      .checked;
    const syncEnabledEl = document.getElementById(
      'settingsSyncEnabledCheckbox',
    ) as HTMLInputElement | null;
    const nextPrefs = {
      theme: nextTheme,
      addNewTasksOnTop: (
        document.getElementById('settingsAddNewOnTopCheckbox') as HTMLInputElement
      ).checked,
      moveStarredToTop: (
        document.getElementById('settingsMoveStarredToTopCheckbox') as HTMLInputElement
      ).checked,
      confirmBeforeDelete: (
        document.getElementById('settingsConfirmDeleteCheckbox') as HTMLInputElement
      ).checked,
      autoAddDueTodayToMyDay: (
        document.getElementById('settingsAutoDueTodayCheckbox') as HTMLInputElement
      ).checked,
      autoHideEmptySmartLists: (
        document.getElementById('settingsAutoHideEmptyCheckbox') as HTMLInputElement
      ).checked,
      showAllSmartList: (
        document.getElementById('settingsShowAllListCheckbox') as HTMLInputElement
      ).checked,
      syncEnabled: syncEnabledEl ? syncEnabledEl.checked : store.preferences.syncEnabled,
      displayName:
        (
          document.getElementById('settingsDisplayNameInput') as HTMLInputElement | null
        )?.value
          .trim()
          .replace(/^@+/, '') ?? store.preferences.displayName,
      telemetryEnabled:
        store.isTelemetrySupported() &&
        (document.getElementById('settingsTelemetryCheckbox') as HTMLInputElement).checked,
    };

    const syncKeyInputEl = document.getElementById('settingsSyncKeyInput') as HTMLInputElement | null;
    const editSyncKeyBtnEl = document.getElementById('editSettingsSyncKeyBtn') as HTMLButtonElement | null;
    const wasEditingSyncKey =
      Boolean(syncKeyInputEl && !syncKeyInputEl.readOnly) || /[/:?=\s]/.test(nextSyncKey);
    const prevSyncKey = store.syncKey;
    let keyChanged = false;
    try {
      const clean = extractSyncKeyFromInput(nextSyncKey);
      if (clean.length < 8) throw new Error('Sync-Key too short');
      if (clean !== prevSyncKey || wasEditingSyncKey) {
        const pairRes = await store.pairWithSyncKey(nextSyncKey, undefined, { replaceOldestDevice: true });
        keyChanged = pairRes.synced;
        if (!pairRes.synced) {
          showToast(t(store.locale, 'toast.pairFailed'));
        }
      }
      if (syncKeyInputEl) {
        syncKeyInputEl.value = store.syncKey;
        syncKeyInputEl.readOnly = true;
      }
      if (editSyncKeyBtnEl) {
        editSyncKeyBtnEl.hidden = false;
      }
    } catch {
      selectSettingsTab('sync');
      errEl.textContent = t(store.locale, 'settings.syncKeyInvalid');
      errEl.hidden = false;
      return;
    }

    try {
      store.setServerUrl(nextUrl);
      store.setLocale(nextLocale);
      store.setSoundEnabled(nextSound);
      store.setPreferences(nextPrefs);
      syncTelemetryRuntime();
      errEl.hidden = true;
      window.clearTimeout(syncDebounceTimer);
      await closeTopLayer(settingsDialog);
      if (keyChanged) {
        const res = await store.syncWithServer(undefined, { replaceOldestDevice: true });
        if (res.synced) {
          hasSyncedOnce = true;
          deviceLimitNotified = false;
          selectBestViewAfterPairing();
          showToast(t(store.locale, 'toast.devicePaired'));
        } else {
          showToast(t(store.locale, 'toast.pairFailed'));
        }
        trackDiagnostic('device_paired');
        render();
        return;
      }
      showToast(t(store.locale, 'toast.settingsSaved'));
      render();
      void runSyncNow();
    } catch {
      selectSettingsTab('sync');
      errEl.textContent = t(store.locale, 'settings.serverUrlInvalid');
      errEl.hidden = false;
    }
  });

  function getCapacitorLocalNotifications() {
    return (
      window as {
        Capacitor?: {
          Plugins?: {
            LocalNotifications?: {
              checkPermissions?: () => Promise<{ display?: string }>;
              requestPermissions?: () => Promise<{ display?: string }>;
              getPending?: () => Promise<{ notifications?: Array<{ id: number }> }>;
              cancel?: (opts: { notifications: Array<{ id: number }> }) => Promise<void>;
              addListener?: (
                eventName: string,
                cb: (event: { notification?: { extra?: { taskId?: string; listId?: string } } }) => void,
              ) => void;
              schedule?: (opts: {
                notifications: Array<{
                  id: number;
                  title: string;
                  body: string;
                  schedule: { at: Date; allowWhileIdle?: boolean };
                  extra?: { taskId: string; listId: string };
                }>;
              }) => Promise<void>;
            };
          };
        };
      }
    ).Capacitor?.Plugins?.LocalNotifications;
  }

  getCapacitorLocalNotifications()?.addListener?.('localNotificationActionPerformed', (event) => {
    const taskId = event?.notification?.extra?.taskId;
    if (typeof taskId === 'string' && taskId) {
      openTaskDetail(taskId);
    }
  });

  async function syncNativeLocalNotifications(): Promise<void> {
    if (!isNativeShellOrigin()) return;
    const localNotifications = getCapacitorLocalNotifications();
    if (!localNotifications?.schedule) return;

    const nowMs = Date.now();
    const upcoming = store.tasks
      .filter((task) => {
        if (task.deletedAt !== null || task.completed || !task.reminderAt) return false;
        const atMs = Date.parse(task.reminderAt);
        return Number.isFinite(atMs) && atMs > nowMs + 2000;
      })
      .sort((a, b) => Date.parse(a.reminderAt!) - Date.parse(b.reminderAt!))
      .slice(0, 60)
      .map((task) => {
        let hash = 2166136261;
        const key = `${task.id}:${task.reminderAt}`;
        for (let i = 0; i < key.length; i += 1) {
          hash ^= key.charCodeAt(i);
          hash = Math.imul(hash, 16777619);
        }
        return {
          key,
          id: (hash & 0x7fffffff) || 1,
          title: 'Plinglist',
          body: task.title,
          atIso: task.reminderAt!,
          schedule: { at: new Date(task.reminderAt!), allowWhileIdle: true },
          extra: { taskId: task.id, listId: task.listId },
        };
      });

    const sig = upcoming.map((n) => `${n.id}@${n.atIso}:${n.body}`).join('|');
    if (sig === lastScheduledNotificationsSig) return;
    lastScheduledNotificationsSig = sig;

    try {
      const perm = await localNotifications.checkPermissions?.();
      if (perm?.display !== 'granted' && upcoming.length > 0) {
        const requested = await localNotifications.requestPermissions?.();
        if (requested?.display !== 'granted') return;
      }
      const pending = await localNotifications.getPending?.();
      if (pending?.notifications?.length) {
        await localNotifications.cancel?.({ notifications: pending.notifications });
      }
      if (upcoming.length > 0) {
        await localNotifications.schedule({
          notifications: upcoming.map(({ id, title, body, schedule, extra }) => ({
            id,
            title,
            body,
            schedule,
            extra,
          })),
        });
        for (const item of upcoming) {
          scheduledNativeReminderKeys.add(item.key);
        }
        persistKeySet(SCHEDULED_NATIVE_REMINDERS_KEY, scheduledNativeReminderKeys);
      }
    } catch {
      // Ignore environments without LocalNotifications permissions
    }
  }

  function showWebNotification(title: string, body: string, tag: string): void {
    if (getCapacitorLocalNotifications()?.schedule) return;
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const sw = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined;
    if (sw?.getRegistration) {
      void sw
        .getRegistration()
        .then((reg) => {
          if (reg?.showNotification) {
            return reg.showNotification(title, { body, tag });
          }
          new Notification(title, { body, tag });
          return undefined;
        })
        .catch(() => {
          try {
            new Notification(title, { body, tag });
          } catch {
            // Ignore environments where Notification constructor is restricted
          }
        });
      return;
    }
    try {
      new Notification(title, { body, tag });
    } catch {
      // Ignore environments where Notification constructor is restricted
    }
  }

  function checkDueReminders(): void {
    if (store.purgeExpiredTrash() > 0) {
      render();
    }
    const nowMs = Date.now();
    const dueTasks = getDueReminderTasks(store.tasks, nowMs, firedReminderKeys);
    if (dueTasks.length === 0) return;

    let firedChanged = false;
    for (const task of dueTasks) {
      if (!task.reminderAt) continue;
      const key = `${task.id}:${task.reminderAt}`;
      firedReminderKeys.add(key);
      firedChanged = true;

      const dueMs = Date.parse(task.reminderAt);
      const alreadyDeliveredInNativeBackground =
        isNativeShellOrigin() &&
        scheduledNativeReminderKeys.has(key) &&
        Number.isFinite(dueMs) &&
        nowMs - dueMs > 60_000;
      if (alreadyDeliveredInNativeBackground) {
        continue;
      }

      if (store.soundEnabled) playPlingChime();
      showReminderToast(task);
      showWebNotification('Plinglist', task.title, key);
    }
    if (firedChanged) {
      persistKeySet(FIRED_REMINDERS_STORAGE_KEY, firedReminderKeys);
    }
  }

  window.addEventListener('online', () => {
    render();
    syncRealtimeSubscription();
    void runSyncNow();
  });
  window.addEventListener('offline', () => {
    syncRealtimeSubscription();
    render();
  });
  window.addEventListener('focus', () => {
    checkDueReminders();
    syncRealtimeSubscription();
    void runSyncNow();
  });
  window.addEventListener('storage', (event) => {
    if (!event.key || event.key === 'plinglist.local.v1') {
      if (store.reloadFromStorage()) {
        render();
        syncRealtimeSubscription();
      }
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkDueReminders();
      syncRealtimeSubscription();
      void runSyncNow();
    } else {
      syncRealtimeSubscription();
    }
  });
  window.addEventListener('pageshow', (event) => {
    syncRealtimeSubscription();
    if ((event as PageTransitionEvent).persisted) {
      void runSyncNow();
    }
  });
  window.addEventListener('pagehide', () => {
    realtimeBridge.update({ url: store.getRealtimeEventsUrl(), active: false });
  });
  window.addEventListener('plinglist:native-lifecycle', (event) => {
    const state = (event as CustomEvent<{ state?: string }>).detail?.state;
    if (state === 'background') {
      nativeInBackground = true;
      syncRealtimeSubscription();
    } else if (state === 'foreground') {
      nativeInBackground = false;
      checkDueReminders();
      syncRealtimeSubscription();
      void runSyncNow();
    }
  });
  window.setInterval(() => {
    checkDueReminders();
    if (
      document.visibilityState !== 'hidden' &&
      !nativeInBackground &&
      (!realtimeBridge.isConnected() || Date.now() - lastSyncAttemptAt >= 60_000)
    ) {
      void runSyncNow();
    }
  }, 15_000);

  if ('serviceWorker' in navigator) {
    void navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .catch(() => undefined);
  }

  let lastHandledDeepLinkUrl = '';
  let lastHandledDeepLinkAt = 0;

  function syncDialogKeyFieldsAfterDeepLink(): void {
    const settingsSyncInput = document.getElementById(
      'settingsSyncKeyInput',
    ) as HTMLInputElement | null;
    if (settingsSyncInput) settingsSyncInput.value = store.syncKey;
    const shareSyncKeyEl = document.getElementById('shareSyncKeyCode');
    if (shareSyncKeyEl) shareSyncKeyEl.textContent = store.syncKey;
    if (settingsDialog.open) void closeTopLayer(settingsDialog);
    if (shareDialog.open) void closeTopLayer(shareDialog);
  }

  function applyQuickActionParam(actionOrLink: string | QuickActionDeepLink | null): boolean {
    const quickLink: QuickActionDeepLink | null =
      typeof actionOrLink === 'string'
        ? actionOrLink === 'new' || actionOrLink === 'search'
          ? { action: actionOrLink, title: null, dueDate: null, starred: false }
          : null
        : actionOrLink;
    if (!quickLink) return false;
    for (const dlg of [
      confirmDeleteDialog,
      renameListDialog,
      renameFolderDialog,
      taskDialog,
      shareDialog,
      importDialog,
      settingsDialog,
      helpDialog,
      legalDialog,
    ]) {
      if (dlg === taskDialog && dlg?.open && dlg.classList.contains('is-docked')) {
        closeTaskDetailInspector();
      } else if (dlg?.open) {
        void closeTopLayer(dlg);
      }
    }
    if (headerOverflowGroupEl?.classList.contains('is-open')) {
      closeHeaderOverflowMenu();
    }
    if (sidebar.classList.contains('is-open')) {
      closeMobileDrawer();
    }
    if (activeView === 'trash') {
      activeView = 'my-day';
      syncUrlState();
    }
    if (quickLink.action === 'search') {
      searchExpanded = true;
      render();
      searchInput?.focus();
    } else {
      render();
      const titleEl = document.getElementById('newTaskTitle') as HTMLInputElement | null;
      const dueEl = document.getElementById('newTaskDueDate') as HTMLInputElement | null;
      if (quickLink.title && titleEl) {
        titleEl.value = quickLink.title;
      }
      if (quickLink.dueDate && dueEl) {
        dueEl.value = quickLink.dueDate;
        updateQuickAddDateChip();
      }
      if (quickLink.starred) {
        quickAddStarred = true;
        setStarButtonState(newTaskStarBtn, true);
      }
      titleEl?.focus();
    }
    return true;
  }

  async function handleIncomingDeepLinkUrl(rawUrl: string): Promise<void> {
    const trimmed = rawUrl.trim();
    if (!trimmed) return;
    const nowMs = Date.now();
    if (trimmed === lastHandledDeepLinkUrl && nowMs - lastHandledDeepLinkAt < 3000) {
      return;
    }
    lastHandledDeepLinkUrl = trimmed;
    lastHandledDeepLinkAt = nowMs;
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return;
    }

    const legal = parsed.searchParams.get('legal');
    if (legal === 'imprint' || legal === 'privacy') {
      openLegalModal(legal);
    }
    applyQuickActionParam(parseQuickActionDeepLink(trimmed, getLocalIsoDate()));

    const pairCandidate = parsed.searchParams.get('pair') ?? parsed.searchParams.get('key');
    if (pairCandidate?.trim()) {
      try {
        const res = await store.pairWithSyncKey(extractSyncKeyFromInput(trimmed), undefined, {
          replaceOldestDevice: true,
        });
        if (res.synced) {
          selectBestViewAfterPairing();
          hasSyncedOnce = true;
          syncDialogKeyFieldsAfterDeepLink();
          trackDiagnostic('device_paired');
          showToast(t(store.locale, 'toast.devicePaired'));
        } else {
          showToast(
            t(
              store.locale,
              store.lastSyncErrorCode === 'DEVICE_LIMIT_REACHED'
                ? 'toast.deviceLimitReached'
                : 'toast.pairFailed',
            ),
          );
        }
        render();
      } catch {
        showToast(t(store.locale, 'toast.pairFailed'));
      }
    }

    const joinCandidate = extractInviteTokenFromInput(trimmed);
    const hasJoinSignal =
      Boolean(parsed.searchParams.get('join') || parsed.searchParams.get('token')) ||
      /\/join\/[^/?#]+/.test(parsed.pathname);
    if (hasJoinSignal && joinCandidate) {
      try {
        const joinedList = await store.joinSharedListByToken(joinCandidate);
        hasSyncedOnce = true;
        activeView = 'lists';
        activeListId = joinedList.id;
        syncDialogKeyFieldsAfterDeepLink();
        syncRealtimeSubscription();
        trackDiagnostic('list_joined');
        showToast(`${joinedList.title} (${t(store.locale, 'list.sharedBadge')})`);
        render();
      } catch {
        showToast(t(store.locale, 'toast.joinFailed'));
      }
    }
  }

  window.addEventListener('plinglist:open-url', (event) => {
    const detailUrl = (event as CustomEvent<{ url?: string }>).detail?.url;
    if (typeof detailUrl === 'string') {
      void handleIncomingDeepLinkUrl(detailUrl);
    }
  });

  function handleNativeBackNavigation(): boolean {
    const openDialogOrder = [
      confirmDeleteDialog,
      renameListDialog,
      renameFolderDialog,
      taskDialog,
      shareDialog,
      importDialog,
      settingsDialog,
      helpDialog,
      legalDialog,
    ].filter((dlg): dlg is HTMLDialogElement => Boolean(dlg));
    const topmostOpen = openDialogOrder.find((dlg) => dlg.open);
    if (topmostOpen) {
      if (topmostOpen === taskDialog && taskDialog.classList.contains('is-docked')) {
        closeTaskDetailInspector();
      } else {
        void closeTopLayer(topmostOpen);
      }
      return true;
    }
    if (headerOverflowGroupEl?.classList.contains('is-open')) {
      closeHeaderOverflowMenu();
      return true;
    }
    if (sidebar.classList.contains('is-open')) {
      closeMobileDrawer();
      return true;
    }
    if (selectionMode) {
      selectionMode = false;
      selectedTaskIds.clear();
      render();
      return true;
    }
    if (searchExpanded || searchQuery.trim().length > 0) {
      searchQuery = '';
      searchExpanded = false;
      if (searchInput) searchInput.value = '';
      render();
      return true;
    }
    if (activeView !== 'my-day') {
      activeView = 'my-day';
      syncUrlState();
      render();
      return true;
    }
    const now = Date.now();
    if (now - lastNativeBackPressAt < 2200) {
      lastNativeBackPressAt = 0;
      return false;
    }
    lastNativeBackPressAt = now;
    showToast(t(store.locale, 'toast.pressBackToExit'));
    return true;
  }

  const capacitorAppPlugin = (
    window as {
      Capacitor?: {
        Plugins?: {
          App?: {
            addListener?: (
              eventName: string,
              cb: (data: { url?: string; isActive?: boolean }) => void,
            ) => void;
            getLaunchUrl?: () => Promise<{ url?: string } | null | undefined>;
            getInfo?: () => Promise<{ version?: string; build?: string } | null | undefined>;
            exitApp?: () => Promise<void> | void;
            minimizeApp?: () => Promise<void> | void;
          };
        };
      };
    }
  ).Capacitor?.Plugins?.App;
  capacitorAppPlugin?.addListener?.('appUrlOpen', (data) => {
    if (typeof data?.url === 'string') {
      void handleIncomingDeepLinkUrl(data.url);
    }
  });
  window.addEventListener('plinglist:deep-link', (event) => {
    const detail = (event as CustomEvent<{ url?: string }>).detail;
    if (typeof detail?.url === 'string') {
      void handleIncomingDeepLinkUrl(detail.url);
    }
  });
  capacitorAppPlugin?.addListener?.('appStateChange', (data) => {
    const isActive = data?.isActive !== false;
    nativeAppActive = isActive;
    if (isActive) {
      nativeInBackground = false;
      checkDueReminders();
      syncRealtimeSubscription();
      void runSyncNow();
    } else if (!isMacNative) {
      syncRealtimeSubscription();
    }
  });
  capacitorAppPlugin?.addListener?.('backButton', () => {
    if (!handleNativeBackNavigation()) {
      void capacitorAppPlugin?.exitApp?.();
    }
  });

  async function handleJoinParamOnStartup(): Promise<void> {
    const params = new URLSearchParams(window.location.search);
    const legalParam = params.get('legal');
    if (legalParam === 'imprint' || legalParam === 'privacy') {
      openLegalModal(legalParam);
    }
    const quickAction = parseQuickActionDeepLink(window.location.href, getLocalIsoDate());
    if (quickAction) {
      for (const key of ['action', 'title', 'text', 'url', 'due', 'starred']) {
        params.delete(key);
      }
      const cleanQuery = params.toString();
      const cleanUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
      applyQuickActionParam(quickAction);
    }

    let didStartupSync = false;
    const pairKey = params.get('pair');
    if (pairKey) {
      params.delete('pair');
      const cleanQuery = params.toString();
      const cleanUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
      try {
        const res = await store.pairWithSyncKey(pairKey, undefined, { replaceOldestDevice: true });
        didStartupSync = true;
        if (res.synced) {
          selectBestViewAfterPairing();
          hasSyncedOnce = true;
          trackDiagnostic('device_paired');
          showToast(t(store.locale, 'toast.devicePaired'));
        } else {
          showToast(
            t(
              store.locale,
              store.lastSyncErrorCode === 'DEVICE_LIMIT_REACHED'
                ? 'toast.deviceLimitReached'
                : 'toast.pairFailed',
            ),
          );
        }
        render();
      } catch {
        showToast(t(store.locale, 'toast.pairFailed'));
      }
    }

    try {
      const launchData = await capacitorAppPlugin?.getLaunchUrl?.();
      if (typeof launchData?.url === 'string' && launchData.url.trim()) {
        await handleIncomingDeepLinkUrl(launchData.url);
        didStartupSync = true;
      }
    } catch {
      // Ignore platforms where App.getLaunchUrl is unavailable
    }

    const nativeLaunchWin = window as { __PLINGLIST_LAUNCH_URL__?: string };
    const bootLaunchUrl = nativeLaunchWin.__PLINGLIST_LAUNCH_URL__;
    if (typeof bootLaunchUrl === 'string' && bootLaunchUrl.trim()) {
      delete nativeLaunchWin.__PLINGLIST_LAUNCH_URL__;
      await handleIncomingDeepLinkUrl(bootLaunchUrl);
      didStartupSync = true;
    }

    const joinToken = params.get('join');
    if (!joinToken) {
      if (!didStartupSync) {
        void runSyncNow();
      }
      return;
    }
    params.delete('join');
    const cleanQuery = params.toString();
    const cleanUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);
    try {
      const joinedList = await store.joinSharedListByToken(joinToken);
      hasSyncedOnce = true;
      activeView = 'lists';
      activeListId = joinedList.id;
      syncRealtimeSubscription();
      trackDiagnostic('list_joined');
      showToast(`${joinedList.title} (${t(store.locale, 'list.sharedBadge')})`);
      render();
    } catch {
      showToast(t(store.locale, 'toast.joinFailed'));
      void runSyncNow();
    }
  }

  render();
  syncTelemetryRuntime();
  checkDueReminders();
  void handleJoinParamOnStartup();
  realtimeReady = true;
  syncRealtimeSubscription();
}

async function bootstrapApp(): Promise<void> {
  let initialLocale: SupportedLocale = resolvePreferredLocale();
  try {
    const raw = window.localStorage.getItem('plinglist.local.v1');
    if (raw) {
      const parsed = JSON.parse(raw) as { locale?: unknown };
      initialLocale = normalizeSupportedLocale(parsed.locale, initialLocale);
    }
  } catch {
    // Ignore storage read errors
  }
  await ensureLocaleLoaded(initialLocale);
  initApp(initialLocale);
}

export { initApp };

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  void bootstrapApp();
}
