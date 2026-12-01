export const SUPPORTED_LOCALES = [
  'en',
  'de',
  'pt',
  'es',
  'fr',
  'it',
  'nl',
  'pl',
  'sv',
  'da',
  'no',
  'tr',
  'uk',
  'ru',
  'ja',
  'ko',
  'zh-CN',
  'id',
  'vi',
  'hi',
  'bn',
  'mr',
] as const;

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

export interface LocaleMeta {
  label: string;
  bcp47: string;
  webPath: string;
  websiteOriginUrl: string;
  defaultTasksTitle: string;
  defaultGroceriesTitle: string;
  starterPlingTitle: string;
  starterInfoTitle: string;
}

export const LOCALE_META: Record<SupportedLocale, LocaleMeta> = {
  en: { label: 'English', bcp47: 'en-US', webPath: '/', websiteOriginUrl: 'https://plinglist.com', defaultTasksTitle: 'Tasks', defaultGroceriesTitle: 'Groceries', starterPlingTitle: 'Click me for the Pling sound', starterInfoTitle: 'More info at plinglist.com' },
  de: { label: 'Deutsch', bcp47: 'de-DE', webPath: '/de/', websiteOriginUrl: 'https://plinglist.de', defaultTasksTitle: 'Aufgaben', defaultGroceriesTitle: 'Einkauf', starterPlingTitle: 'Klick mich für den Pling-Sound', starterInfoTitle: 'Mehr Infos auf plinglist.de' },
  pt: { label: 'Português', bcp47: 'pt-BR', webPath: '/pt/', websiteOriginUrl: 'https://plinglist.com/pt/', defaultTasksTitle: 'Tarefas', defaultGroceriesTitle: 'Compras', starterPlingTitle: 'Toque em mim para ouvir o som Pling', starterInfoTitle: 'Mais informações em plinglist.com/pt/' },
  es: { label: 'Español', bcp47: 'es-419', webPath: '/es/', websiteOriginUrl: 'https://plinglist.com/es/', defaultTasksTitle: 'Tareas', defaultGroceriesTitle: 'Compras', starterPlingTitle: 'Tócame para escuchar el sonido Pling', starterInfoTitle: 'Más info en plinglist.com/es/' },
  fr: { label: 'Français', bcp47: 'fr-FR', webPath: '/fr/', websiteOriginUrl: 'https://plinglist.com/fr/', defaultTasksTitle: 'Tâches', defaultGroceriesTitle: 'Courses', starterPlingTitle: 'Cliquez-moi pour le son Pling', starterInfoTitle: 'Plus d’infos sur plinglist.com/fr/' },
  it: { label: 'Italiano', bcp47: 'it-IT', webPath: '/it/', websiteOriginUrl: 'https://plinglist.com/it/', defaultTasksTitle: 'Attività', defaultGroceriesTitle: 'Spesa', starterPlingTitle: 'Clicca qui per il suono Pling', starterInfoTitle: 'Maggiori info su plinglist.com/it/' },
  nl: { label: 'Nederlands', bcp47: 'nl-NL', webPath: '/nl/', websiteOriginUrl: 'https://plinglist.com/nl/', defaultTasksTitle: 'Taken', defaultGroceriesTitle: 'Boodschappen', starterPlingTitle: 'Klik mij voor het Pling-geluid', starterInfoTitle: 'Meer info op plinglist.com/nl/' },
  pl: { label: 'Polski', bcp47: 'pl-PL', webPath: '/pl/', websiteOriginUrl: 'https://plinglist.com/pl/', defaultTasksTitle: 'Zadania', defaultGroceriesTitle: 'Zakupy', starterPlingTitle: 'Kliknij mnie, aby usłyszeć dźwięk Pling', starterInfoTitle: 'Więcej informacji na plinglist.com/pl/' },
  sv: { label: 'Svenska', bcp47: 'sv-SE', webPath: '/sv/', websiteOriginUrl: 'https://plinglist.com/sv/', defaultTasksTitle: 'Uppgifter', defaultGroceriesTitle: 'Inköp', starterPlingTitle: 'Klicka på mig för Pling-ljudet', starterInfoTitle: 'Mer info på plinglist.com/sv/' },
  da: { label: 'Dansk', bcp47: 'da-DK', webPath: '/da/', websiteOriginUrl: 'https://plinglist.com/da/', defaultTasksTitle: 'Opgaver', defaultGroceriesTitle: 'Indkøb', starterPlingTitle: 'Klik på mig for Pling-lyden', starterInfoTitle: 'Mere info på plinglist.com/da/' },
  no: { label: 'Norsk', bcp47: 'nb-NO', webPath: '/no/', websiteOriginUrl: 'https://plinglist.com/no/', defaultTasksTitle: 'Oppgaver', defaultGroceriesTitle: 'Handleliste', starterPlingTitle: 'Klikk på meg for Pling-lyden', starterInfoTitle: 'Mer info på plinglist.com/no/' },
  tr: { label: 'Türkçe', bcp47: 'tr-TR', webPath: '/tr/', websiteOriginUrl: 'https://plinglist.com/tr/', defaultTasksTitle: 'Görevler', defaultGroceriesTitle: 'Alışveriş', starterPlingTitle: 'Pling sesi için bana tıkla', starterInfoTitle: 'Daha fazla bilgi: plinglist.com/tr/' },
  uk: { label: 'Українська', bcp47: 'uk-UA', webPath: '/uk/', websiteOriginUrl: 'https://plinglist.com/uk/', defaultTasksTitle: 'Завдання', defaultGroceriesTitle: 'Покупки', starterPlingTitle: 'Натисніть на мене для звуку Pling', starterInfoTitle: 'Докладніше на plinglist.com/uk/' },
  ru: { label: 'Русский', bcp47: 'ru-RU', webPath: '/ru/', websiteOriginUrl: 'https://plinglist.com/ru/', defaultTasksTitle: 'Задачи', defaultGroceriesTitle: 'Покупки', starterPlingTitle: 'Нажмите на меня для звука Pling', starterInfoTitle: 'Подробнее на plinglist.com/ru/' },
  ja: { label: '日本語', bcp47: 'ja-JP', webPath: '/ja/', websiteOriginUrl: 'https://plinglist.com/ja/', defaultTasksTitle: 'タスク', defaultGroceriesTitle: '買い物', starterPlingTitle: 'タップして Pling サウンドを再生', starterInfoTitle: '詳細は plinglist.com/ja/ へ' },
  ko: { label: '한국어', bcp47: 'ko-KR', webPath: '/ko/', websiteOriginUrl: 'https://plinglist.com/ko/', defaultTasksTitle: '할 일', defaultGroceriesTitle: '장보기', starterPlingTitle: '눌러서 Pling 소리 듣기', starterInfoTitle: '자세한 정보: plinglist.com/ko/' },
  'zh-CN': { label: '简体中文', bcp47: 'zh-CN', webPath: '/zh-cn/', websiteOriginUrl: 'https://plinglist.com/zh-cn/', defaultTasksTitle: '任务', defaultGroceriesTitle: '购物', starterPlingTitle: '点我试听 Pling 提示音', starterInfoTitle: '更多信息请访问 plinglist.com/zh-cn/' },
  id: { label: 'Bahasa Indonesia', bcp47: 'id-ID', webPath: '/id/', websiteOriginUrl: 'https://plinglist.com/id/', defaultTasksTitle: 'Tugas', defaultGroceriesTitle: 'Belanja', starterPlingTitle: 'Ketuk saya untuk mendengar suara Pling', starterInfoTitle: 'Info lebih lanjut di plinglist.com/id/' },
  vi: { label: 'Tiếng Việt', bcp47: 'vi-VN', webPath: '/vi/', websiteOriginUrl: 'https://plinglist.com/vi/', defaultTasksTitle: 'Việc cần làm', defaultGroceriesTitle: 'Mua sắm', starterPlingTitle: 'Nhấn vào đây để nghe âm thanh Pling', starterInfoTitle: 'Thông tin thêm tại plinglist.com/vi/' },
  hi: { label: 'हिन्दी', bcp47: 'hi-IN', webPath: '/hi/', websiteOriginUrl: 'https://plinglist.com/hi/', defaultTasksTitle: 'कार्य', defaultGroceriesTitle: 'खरीदारी', starterPlingTitle: 'Pling ध्वनि के लिए मुझे क्लिक करें', starterInfoTitle: 'अधिक जानकारी plinglist.com/hi/ पर' },
  bn: { label: 'বাংলা', bcp47: 'bn-BD', webPath: '/bn/', websiteOriginUrl: 'https://plinglist.com/bn/', defaultTasksTitle: 'কাজ', defaultGroceriesTitle: 'কেনাকাটা', starterPlingTitle: 'Pling শব্দের জন্য আমাকে ক্লিক করুন', starterInfoTitle: 'আরও তথ্য plinglist.com/bn/ এ' },
  mr: { label: 'मराठी', bcp47: 'mr-IN', webPath: '/mr/', websiteOriginUrl: 'https://plinglist.com/mr/', defaultTasksTitle: 'कामे', defaultGroceriesTitle: 'खरेदी', starterPlingTitle: 'Pling ध्वनीसाठी मला क्लिक करा', starterInfoTitle: 'अधिक माहिती plinglist.com/mr/ वर' },
};

const SUPPORTED_LOCALE_SET = new Set<string>(SUPPORTED_LOCALES);

export function isSupportedLocale(value: unknown): value is SupportedLocale {
  return typeof value === 'string' && SUPPORTED_LOCALE_SET.has(value);
}

export function normalizeSupportedLocale(
  input: unknown,
  fallback: SupportedLocale = 'en',
): SupportedLocale {
  if (typeof input !== 'string') return fallback;
  const trimmed = input.trim();
  if (!trimmed) return fallback;
  if (isSupportedLocale(trimmed)) return trimmed;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('zh')) return 'zh-CN';
  const prefix = lower.split(/[-_]/)[0];
  if (prefix === 'nb' || prefix === 'nn' || prefix === 'no') return 'no';
  if (prefix === 'in') return 'id';
  if (isSupportedLocale(prefix)) return prefix;
  return fallback;
}

export function resolvePreferredLocale(candidates?: readonly string[]): SupportedLocale {
  const list =
    candidates && candidates.length > 0
      ? candidates
      : typeof globalThis.navigator !== 'undefined'
        ? globalThis.navigator.languages?.length
          ? globalThis.navigator.languages
          : [globalThis.navigator.language]
        : ['en'];
  for (const raw of list) {
    const normalized = normalizeSupportedLocale(raw, '' as SupportedLocale);
    if (normalized && isSupportedLocale(normalized)) {
      return normalized;
    }
  }
  return 'en';
}

export const TRANSLATIONS = {
  en: {
    'app.title': 'Plinglist',
    'app.tagline': 'Pling. Done. – The simple to-do list that stays.',
    'nav.myDay': 'My Day',
    'nav.starred': 'Starred',
    'nav.planned': 'Planned',
    'nav.all': 'All',
    'nav.tasks': 'Tasks',
    'nav.assigned': 'Assigned to me',
    'nav.trash': 'Trash',
    'nav.lists': 'Lists',
    'nav.newListPlaceholder': 'New list...',
    'nav.newListFolderAria': 'Assign folder / group',
    'nav.createList': '+',
    'nav.import': 'Import',
    'nav.settings': 'Settings',
    'nav.help': 'Help & Tour',
    'nav.openMenu': 'Open navigation menu',
    'nav.closeMenu': 'Close navigation menu',
    'search.placeholder': 'Search tasks...',
    'search.clear': 'Clear search',
    'search.toggle': 'Search tasks',
    'search.createFromQuery': '+ Add "{query}" as task',
    'help.openAria': 'Open Help & Quickstart',
    'help.title': 'Help & Quickstart',
    'help.step1Title': '1. My Day & Smart Lists',
    'help.step1Body':
      'My Day resets at midnight every morning and suggests open tasks. Starred (★), Planned (with filters for Today, Tomorrow & Overdue), and Assigned to me bundle tasks automatically. Once at least one list has a folder (e.g. Work, Personal), a local folder-focus dropdown (All folders / Only / Without) appears in the top-right header next to Sort.',
    'help.step2Title': '2. Share lists & @assignments',
    'help.step2Body':
      'Open any custom list and click "Share" to copy an invite link. Family or team members collaborate live in real time without signing up; freshly checked-off items stay visible and crossed out for 15 minutes before moving into Completed, and @name assigns tasks directly to people.',
    'help.step3Title': '3. Pair your phone & computer (Sync Key)',
    'help.step3Body':
      'Copy the "Pairing link" under Settings → Sync & Import and open it on your second device (or paste it into the Sync Key field there) to keep all lists in sync live and privately.',
    'help.step4Title': '4. 1-Click Import, Backup Export & 7-Day Trash',
    'help.step4Body':
      'Switch seamlessly from Wunderlist or Microsoft To Do via JSON or CSV import under Settings → Sync & Import (export CSV via outlook.live.com → To Do or JSON via account.microsoft.com/privacy), or export a local JSON/CSV backup anytime in one click. Deleted tasks and lists remain recoverable in Trash for 7 days.',
    'help.tipsTitle': 'Tips, Shortcuts, #Tags & Folders',
    'help.tipsBody':
      'Type #tags or @name in quick-add · Paste multi-line checklists to create multiple tasks at once · Tap any task to edit steps inline, reminder, recurrence & notes · Assign lists to folders to focus My Day per device · Shortcuts: n (new task), 1–5 (views), / (search), ? (help).',
    'legal.title': 'Legal & Privacy Policy',
    'legal.tabImprint': 'Imprint',
    'legal.tabPrivacy': 'Privacy',
    'legal.countryGermany': 'Germany',
    'legal.phoneLabel': 'Phone:',
    'legal.emailLabel': 'Email:',
    'legal.webLabel': 'Web:',
    'legal.ddgHeading': 'Operator Information (§ 5 DDG)',
    'legal.ddgIntro': 'This imprint applies to Plinglist (plinglist.app & plinglist.com):',
    'legal.contactHeading': 'Contact',
    'legal.vatHeading': 'Tax & Business ID',
    'legal.vatBody':
      'Small business according to § 19 UStG (no VAT charged or shown) · Business ID (W-IdNr.): DE448013678-00001',
    'legal.mstvHeading': 'Editorial Responsibility (§ 18 Abs. 2 MStV)',
    'legal.liabilityHeading': 'Disclaimer',
    'legal.liabilityBody':
      'Plinglist is an organizational tool. Despite careful operation, we assume no liability for continuous server availability or missed reminders due to browser/OS restrictions.',
    'legal.copyrightHeading': 'Copyright & Open-Source License',
    'legal.copyrightBody':
      '© 2026 Daniel Notthoff (Goork). Core app and sync server code are licensed under AGPLv3. The "Plinglist" name, logo, and official "Pling" sound remain protected by copyright and trademark (TRADEMARK.md). Plinglist is an independent project and is not affiliated with, endorsed by, or sponsored by Microsoft Corporation (Wunderlist / Microsoft To Do).',
    'legal.priv1Heading': '1. Data Controller',
    'legal.priv1Body':
      'Daniel Notthoff, Rudolf-Virchow-Str. 20, 58300 Wetter, Germany · Phone: +49 2335 8873531 · Email: hey@goork.de',
    'legal.priv2Heading': '2. Local-First, Zero-Auth & Server Logs',
    'legal.priv2Body':
      'Plinglist requires no account, email, or password, loads no external font CDNs, and sets no tracking cookies. Lists, tasks, and preferences stay in your browser localStorage (§ 25(2)(2) TDDDG), and reminder notifications are scheduled locally by your device OS or browser without transmitting task contents to Apple or Google push servers. On delivery of plinglist.app, the web server processes technical connection data (IP address, timestamp, user agent) in server logfiles for security and stability (Art. 6(1)(f) GDPR), which are rotated automatically.',
    'legal.priv3Heading': '3. Cloud Sync, Storage Duration & Hosting (Contabo Germany)',
    'legal.priv3Body':
      'When Cloud Sync is active (toggleable anytime in Settings → Sync & Import), lists and tasks are stored under your pseudonymous Sync Key or invite token on servers in Germany (Contabo GmbH, DPA pursuant to Art. 28 GDPR) strictly to sync your devices and shared lists (Art. 6(1)(b)/(f) GDPR). For backup recovery and pairing, the server stores compressed 30-day workspace snapshots and pseudonymous device/shared-list memberships. Deleted items remain recoverable in Trash for 7 days before all text contents are cleared automatically (empty sync tombstone); you can empty Trash immediately or delete all local and server-stored workspace data (including snapshots and memberships) anytime under Settings → Sync & Import.',
    'legal.priv4Heading': '4. Anonymous Diagnostic Telemetry (Umami & Aptabase)',
    'legal.priv4Body':
      'Only when using our official cloud (plinglist.app or native iOS/macOS/Android apps using api.plinglist.app) do we run self-hosted, cookie-free analytics in Germany: Umami (telemetry.goork.de) for web app loads without URL tokens, and Aptabase (telemetry-apps.goork.de) for native app launches and OS/version metrics, plus anonymous feature counters (app_started, task_created, task_completed, list_created, list_shared, list_joined, device_paired, import_completed; Art. 6(1)(f) GDPR). Task titles, list names, notes, or Sync Keys are never sent. Disable anytime in Settings → General; permanently off when self-hosted.',
    'legal.priv5Heading': '5. Your Rights (GDPR)',
    'legal.priv5Body':
      'You have the right to access (Art. 15), rectification (Art. 16), erasure (Art. 17), restriction (Art. 18), data portability (Art. 20), objection (Art. 21), and to lodge a complaint with a data protection supervisory authority (e.g., LDI NRW).',
    'myDay.suggestionsTitle': 'Suggestions for today',
    'myDay.suggestionsToggle': 'Suggestions',
    'myDay.addToMyDay': 'Add to My Day',
    'myDay.inMyDay': 'Added to My Day',
    'myDay.removeFromMyDay': 'Remove from My Day',
    'myDay.resetHint': 'Resets automatically at midnight',
    'task.addPlaceholder': 'Add a task...',
    'task.addButton': 'Add',
    'task.completeAria': 'Mark task as completed',
    'task.starAria': 'Mark task as important',
    'task.steps': 'Steps',
    'task.stepToggleAria': 'Toggle step completion',
    'task.stepDeleteAria': 'Delete step',
    'task.listLabel': 'List',
    'task.titleLabel': 'Task title',
    'task.addStepPlaceholder': 'Next step...',
    'task.addStepButton': '+',
    'task.dueDate': 'Due date',
    'task.reminder': 'Remind me',
    'task.recurrence': 'Repeat',
    'task.recurrenceNone': 'Never',
    'task.recurrenceDaily': 'Daily',
    'task.recurrenceWeekdays': 'Weekdays',
    'task.recurrenceWeekly': 'Weekly',
    'task.recurrenceMonthly': 'Monthly',
    'task.recurrenceYearly': 'Yearly',
    'task.note': 'Notes',
    'task.notePlaceholder': 'Add note...',
    'task.assigneeLabel': 'Assigned to (@name)',
    'task.assigneePlaceholder': 'e.g. Daniel',
    'task.clearCompletedBtn': 'Move completed to trash',
    'task.delete': 'Delete',
    'task.completedSection': 'Completed',
    'task.emptyView': 'Pling. Done. — Nothing open here. Ready when you are.',
    'task.emptySearch': 'No matching tasks found.',
    'task.reminderToastPrefix': 'Reminder',
    'list.share': 'Share',
    'list.sharedBadge': 'Shared',
    'list.readOnlyBadge': 'Read-only',
    'list.leaveBtn': 'Leave list',
    'list.inviteCopied': 'Invite link copied',
    'list.rename': 'Edit list & folder',
    'list.duplicate': 'Duplicate list',
    'list.delete': 'Delete list',
    'list.renameDialogTitle': 'Edit list & folder',
    'list.folderLabel': 'Folder / group (optional)',
    'list.folderPlaceholder': 'e.g. Work, Projects, Family',
    'list.orderLabel': 'Position in sidebar',
    'list.moveUpBtn': '↑ Move up',
    'list.moveDownBtn': '↓ Move down',
    'list.renamedToast': 'List renamed',
    'list.duplicatedToast': 'List duplicated',
    'list.deletedToast': 'List deleted',
    'list.unsharedToast': 'List sharing stopped',
    'trash.subtitle': 'Deleted items are kept for 7 days before permanent removal',
    'trash.empty': 'Trash is empty.',
    'trash.emptyBtn': 'Empty trash',
    'trash.restoreBtn': 'Restore',
    'trash.deletePermanentBtn': 'Delete permanently',
    'trash.listBadge': 'Deleted list',
    'share.dialogTitle': 'Share & Pair Devices',
    'share.listSectionTitle': 'Invite people to a list',
    'share.listSectionHint':
      'Anyone with this link can view and check off items in the selected list.',
    'share.freeLimitHint':
      'You can share 1 own list at a time (you can join unlimited lists from others). Stop sharing your current list to share another one.',
    'share.selectListLabel': 'List to share',
    'share.readOnlyLabel': 'Read-only link (guests can only view)',
    'share.copyInviteBtn': 'Copy link',
    'share.unshareBtn': 'Stop sharing',
    'share.notSharedYet': 'Click "Copy link" to activate sharing for this list',
    'share.nativeShareBtn': 'Share…',
    'share.pairSectionTitle': 'Sync your own phone & computer',
    'share.pairSectionHint':
      'Open this pairing link on your second device (or paste your Sync Key in Settings) to sync all your lists without an account.',
    'share.copyPairBtn': 'Copy pairing link',
    'share.pairCopied': 'Pairing link copied',
    'share.joinSectionTitle': 'Join a shared list',
    'share.joinSectionHint': 'Paste an invite link (?join=...) or invite code (inv-...) you received.',
    'share.joinPlaceholder': 'Paste invite link or inv-... code',
    'share.joinBtn': 'Join',
    'importer.title': 'Import from Wunderlist or Microsoft To Do',
    'importer.description':
      'Select a JSON or CSV export file or paste it below. How to export from Microsoft To Do: Open outlook.live.com → To Do / Tasks to export a CSV file, or request your JSON archive at account.microsoft.com/privacy (Download your data). Lists, subtasks, due dates, stars, and notes are imported locally.',
    'importer.fileLabel': 'Choose JSON or CSV file',
    'importer.pasteLabel': 'Or paste JSON / CSV',
    'importer.loadSample': 'Sample data',
    'importer.submit': 'Import',
    'importer.success': 'Import complete',
    'importer.error': 'Could not parse Wunderlist JSON or Microsoft To Do JSON/CSV.',
    'importer.exportLabel': 'Export local backup',
    'sync.offline': 'Offline – saved locally',
    'sync.localReady': 'Local-First ready',
    'sync.synced': 'Synced',
    'settings.title': 'Settings',
    'settings.tabGeneral': 'General',
    'settings.tabLists': 'Lists',
    'settings.tabSync': 'Sync & Import',
    'settings.tabAbout': 'About',
    'settings.language': 'Language',
    'settings.theme': 'Theme',
    'settings.themeSystem': 'System',
    'settings.themeLight': 'Light',
    'settings.themeDark': 'Dark',
    'settings.themeOled': 'OLED Black',
    'settings.syncKey': 'Sync Key (Pair devices without an account)',
    'settings.editSyncKeyBtn': 'Pair with another Sync Key…',
    'settings.syncKeyHint':
      'Paste the same Sync Key on your other device to sync privately without login.',
    'settings.syncKeyInvalid': 'Sync Key must be at least 8 characters long.',
    'settings.serverUrl': 'Server URL (Cloud or Self-Hosted)',
    'settings.serverUrlHint': 'Default: current app origin (or custom self-hosted URL)',
    'settings.serverUrlInvalid': 'Please enter a valid http:// or https:// URL.',
    'settings.soundEnabled': 'Play "Pling" sound on task completion',
    'settings.addNewOnTop': 'Add new tasks on top',
    'settings.moveStarredToTop': 'Move starred tasks to top',
    'settings.confirmBeforeDelete': 'Confirm before deleting',
    'settings.displayNameLabel': 'Your name / handle (for @assignments in shared lists)',
    'settings.displayNamePlaceholder': 'e.g. Daniel',
    'settings.autoAddDueToday': 'Show "Due today" tasks in My Day',
    'settings.autoHideEmptySmart': 'Auto-hide empty smart lists',
    'settings.showAllSmartList': 'Show "All" smart list',
    'settings.telemetryEnabled': 'Send anonymous diagnostic data (cookie-free, no user data)',
    'settings.telemetryHint':
      'Self-hosted in Germany: counts anonymous app starts and feature actions only — never task titles, lists, notes, or Sync Keys.',
    'settings.telemetrySelfHostedHint': 'Permanently disabled on self-hosted instances.',
    'settings.syncEnabled': 'Enable Cloud Sync (uncheck for local-only mode)',
    'settings.deleteWorkspaceBtn': 'Delete all local & synced data…',
    'settings.syncNowBtn': 'Sync now',
    'settings.aboutIntro':
      'Plinglist is the fast local-first successor to Wunderlist and Microsoft To Do — with no account required and 100% offline-ready. Your tasks stay on your device first and sync across devices or shared lists with a simple link. Bring your existing lists via quick import — clean, private, and with zero ad or profile tracking.',
    'settings.aboutAppsLabel': 'Apps:',
    'settings.aboutMacSoon': 'macOS (coming soon)',
    'settings.aboutAndroidSoon': 'Android (Beta)',
    'settings.aboutFooter': 'Plinglist v0.1.45',
    'settings.save': 'Save',
    'confirm.deleteTitle': 'Confirm deletion',
    'confirm.deleteTaskPrompt': 'Do you really want to delete this task?',
    'confirm.deleteListPrompt': 'Do you really want to delete this list and its tasks?',
    'confirm.deleteWorkspacePrompt':
      'Do you really want to permanently delete all local and server-synced lists and tasks?',
    'confirm.cancel': 'Cancel',
    'dialog.close': 'Close',
    'toast.plingDone': 'Pling. Done.',
    'toast.nextRecurring': 'Next occurrence scheduled',
    'toast.settingsSaved': 'Settings saved',
    'toast.devicePaired': 'Device paired – all lists synced',
    'toast.shareRevoked': 'Shared list access was stopped by the owner',
    'toast.workspaceDeleted': 'All local and synced data deleted',
    'toast.joinFailed': 'Invite link invalid or sharing ended',
    'toast.pairFailed': 'Pairing link is invalid',
    'toast.copyFallback': 'Link selected – press Ctrl/Cmd+C to copy',
    'toast.restored': 'Restored from trash',
    'toast.trashEmptied': 'Trash emptied permanently',
    'toast.shareLimitReached':
      'You already share 1 own list. Stop sharing it first or join unlimited lists from others.',
    'toast.deviceLimitReached': 'Up to 2 own devices can be paired simultaneously.',
    'toast.leftSharedList': 'Left shared list',
    'toast.completedCleared': 'Completed tasks moved to trash',
    'toast.storageWarning': 'Browser storage is full or restricted – changes only stay in memory',
    'toast.unshareBeforeDelete': 'Stop sharing this list under "Share" before deleting it',
    'planned.filterAll': 'All planned',
    'planned.filterOverdue': 'Overdue',
    'planned.filterToday': 'Today',
    'planned.filterTomorrow': 'Tomorrow',
    'planned.filterThisWeek': 'This week',
    'planned.filterLater': 'Later',
    'sort.label': 'Sort',
    'sort.default': 'Default order',
    'sort.dueDate': 'By due date',
    'sort.starred': 'By importance',
    'sort.title': 'Alphabetical (A–Z)',
    'focus.label': 'Folder focus',
    'focus.all': 'All folders',
    'focus.onlyPrefix': 'Only: {folder}',
    'focus.excludePrefix': 'Hide: {folder}',
    'preset.today': 'Today',
    'preset.tomorrow': 'Tomorrow',
    'preset.nextWeek': 'Next week',
    'preset.laterToday': 'Today 18:00',
    'preset.tomorrowMorning': 'Tomorrow 09:00',
    'legal.websiteLink': 'plinglist.com',
    'help.moreInfoLabel': 'More info:',
    'starter.plingTitle': 'Click me for the Pling sound',
    'starter.infoTitle': 'More info at plinglist.com',
    'starter.infoNote': 'https://plinglist.com',
  },
  de: {
    'app.title': 'Plinglist',
    'app.tagline': 'Pling. Done. – The simple to-do list that stays.',
    'nav.myDay': 'Mein Tag',
    'nav.starred': 'Wichtig',
    'nav.planned': 'Geplant',
    'nav.all': 'Alle',
    'nav.tasks': 'Aufgaben',
    'nav.assigned': 'Mir zugewiesen',
    'nav.trash': 'Papierkorb',
    'nav.lists': 'Listen',
    'nav.newListPlaceholder': 'Neue Liste...',
    'nav.newListFolderAria': 'Ordner / Gruppe zuweisen',
    'nav.createList': '+',
    'nav.import': 'Import',
    'nav.settings': 'Einstellungen',
    'nav.help': 'Hilfe & Tour',
    'nav.openMenu': 'Navigationsmenü öffnen',
    'nav.closeMenu': 'Navigationsmenü schließen',
    'search.placeholder': 'Aufgaben durchsuchen...',
    'search.clear': 'Suche leeren',
    'search.toggle': 'Aufgaben durchsuchen',
    'search.createFromQuery': '+ „{query}“ als Aufgabe hinzufügen',
    'help.openAria': 'Hilfe & Schnellstart öffnen',
    'help.title': 'Hilfe & Schnellstart',
    'help.step1Title': '1. Mein Tag & Intelligente Listen',
    'help.step1Body':
      '„Mein Tag“ setzt sich jede Nacht um Mitternacht frisch zurück und schlägt offene Aufgaben vor. „Wichtig“ (★), „Geplant“ (mit Filtern für Heute, Morgen & Überfällig) und „Mir zugewiesen“ bündeln Aufgaben automatisch. Sobald mindestens eine Liste einen Ordner hat (z. B. Arbeit, Privat), erscheint oben rechts neben der Sortierung ein geräte-lokales Ordner-Fokus-Dropdown (Alle Ordner / Nur / Ohne).',
    'help.step2Title': '2. Listen teilen & @Zuweisungen',
    'help.step2Body':
      'Öffne eine eigene Liste und klicke auf „Teilen“, um einen Einladungslink zu kopieren. Familie oder Team arbeiten ohne Registrierung in Echtzeit mit; frisch abgehakte Punkte bleiben 15 Minuten durchgestrichen sichtbar, bevor sie in „Erledigt“ wandern, und per @Name lassen sich Aufgaben direkt zuweisen.',
    'help.step3Title': '3. Handy & PC koppeln (Sync-Key)',
    'help.step3Body':
      'Kopiere unter Einstellungen → Sync & Import den „Koppellink“ und öffne ihn auf deinem Zweitgerät (oder füge ihn dort ins Feld Sync-Key ein), um alle Listen privat und live synchron zu halten.',
    'help.step4Title': '4. 1-Klick-Import, Backup-Export & 7-Tage-Papierkorb',
    'help.step4Body':
      'Importiere Wunderlist- oder Microsoft-To-Do-Exporte (JSON/CSV) unter Einstellungen → Sync & Import (CSV über outlook.live.com → To Do oder JSON über account.microsoft.com/privacy) oder exportiere jederzeit dein lokales JSON-/CSV-Backup mit einem Klick. Gelöschte Aufgaben und Listen bleiben 7 Tage im Papierkorb.',
    'help.tipsTitle': 'Tipps, Tastenkürzel, #Tags & Ordner',
    'help.tipsBody':
      'Tippe #tags oder @Name in die Schnelleingabe · Mehrzeilige Checklisten einfügen für Bulk-Aufgaben · Teilschritte im Detailfenster direkt umbenennen · Listen Ordnern zuweisen für den Geräte-Fokus · Kürzel: n (neue Aufgabe), 1–5 (Ansichten), / (Suche), ? (Hilfe).',
    'legal.title': 'Rechtliches & Datenschutz',
    'legal.tabImprint': 'Impressum',
    'legal.tabPrivacy': 'Datenschutz',
    'legal.countryGermany': 'Deutschland',
    'legal.phoneLabel': 'Telefon:',
    'legal.emailLabel': 'E-Mail:',
    'legal.webLabel': 'Website:',
    'legal.ddgHeading': 'Angaben gemäß § 5 DDG',
    'legal.ddgIntro': 'Dieses Impressum gilt für Plinglist (plinglist.app & plinglist.com):',
    'legal.contactHeading': 'Kontakt',
    'legal.vatHeading': 'Umsatzsteuer & Identifikation',
    'legal.vatBody':
      'Gemäß § 19 UStG wird keine Umsatzsteuer ausgewiesen (Kleinunternehmerregelung) · Wirtschafts-Identifikationsnummer (W-IdNr.): DE448013678-00001',
    'legal.mstvHeading': 'Verantwortlich (§ 18 Abs. 2 MStV)',
    'legal.liabilityHeading': 'Haftung für Inhalte & Erinnerungen',
    'legal.liabilityBody':
      'Plinglist ist ein organisatorisches Hilfsmittel. Trotz größter Sorgfalt übernehmen wir keine Gewähr für ständige Serververfügbarkeit oder verpasste Browser-/System-Erinnerungen.',
    'legal.copyrightHeading': 'Urheberrecht & Open-Source-Lizenz',
    'legal.copyrightBody':
      '© 2026 Daniel Notthoff (Goork). Quellcode der Kern-App und des Sync-Servers unter AGPLv3. Name „Plinglist“, Logo und offizieller „Pling“-Sound unterliegen dem Urheber- und Markenrecht (TRADEMARK.md). Plinglist ist ein unabhängiges Projekt und steht in keiner Verbindung zur Microsoft Corporation (Wunderlist / Microsoft To Do).',
    'legal.priv1Heading': '1. Verantwortlicher',
    'legal.priv1Body':
      'Daniel Notthoff, Rudolf-Virchow-Str. 20, 58300 Wetter, Deutschland · Telefon: +49 2335 8873531 · E-Mail: hey@goork.de',
    'legal.priv2Heading': '2. Local-First, Zero-Auth & Server-Logfiles',
    'legal.priv2Body':
      'Plinglist benötigt kein Benutzerkonto, keine E-Mail-Adresse und kein Passwort, lädt keine externen Font-CDNs und setzt keine Tracking-Cookies. Listen, Aufgaben und Einstellungen bleiben lokal im browser-eigenen localStorage (§ 25 Abs. 2 Nr. 2 TDDDG); Erinnerungs-Mitteilungen werden ausschließlich lokal durch dein Endgerät bzw. den Browser geplant, ohne Aufgabeninhalte an Push-Server von Apple oder Google zu übertragen. Beim Abruf von plinglist.app verarbeitet der Webserver technische Verbindungsdaten (IP-Adresse, Zeitstempel, User-Agent) in Server-Logfiles zur Systemsicherheit (Art. 6 Abs. 1 lit. f DSGVO), die automatisch rotiert werden.',
    'legal.priv3Heading': '3. Cloud-Sync, Speicherdauer & Hosting (Contabo Deutschland)',
    'legal.priv3Body':
      'Bei aktiviertem Sync (jederzeit deaktivierbar unter Einstellungen → Sync & Import) werden Listen und Aufgaben unter deinem pseudonymen Sync-Key bzw. Einladungs-Token auf Servern in Deutschland (Contabo GmbH, AVV gem. Art. 28 DSGVO) gespeichert, ausschließlich zur Synchronisation deiner Geräte und geteilten Listen (Art. 6 Abs. 1 lit. b/f DSGVO). Zur Datensicherung speichert der Server zudem komprimierte 30-Tage-Snapshots sowie pseudonyme Geräte- und Listen-Zuordnungen. Gelöschte Einträge bleiben 7 Tage im Papierkorb wiederherstellbar, bevor alle Textinhalte automatisch geleert werden (inhaltsleerer Tombstone); über „Papierkorb leeren“ oder unter Einstellungen → Sync & Import lassen sich alle lokalen und serverseitig gespeicherten Daten (inkl. Snapshots und Zuordnungen) jederzeit sofort und vollständig löschen.',
    'legal.priv4Heading': '4. Anonyme Diagnosedaten (Umami & Aptabase)',
    'legal.priv4Body':
      'Ausschließlich bei Nutzung unserer offiziellen Cloud (plinglist.app bzw. native iOS-/macOS-/Android-Apps mit api.plinglist.app) erfassen wir in Deutschland eigene, cookie-freie Diagnosedaten ohne Personenprofile: Umami (telemetry.goork.de) im Web ohne URL-Tokens sowie Aptabase (telemetry-apps.goork.de) in den nativen Apps für App-Start, OS-/App-Version und anonyme Funktionszähler (app_started, task_created, task_completed, list_created, list_shared, list_joined, device_paired, import_completed; Art. 6 Abs. 1 lit. f DSGVO). Aufgabentitel, Listennamen, Notizen oder Sync-Keys werden niemals übertragen. Jederzeit unter Einstellungen → Allgemein deaktivierbar; bei Self-Hosting dauerhaft inaktiv.',
    'legal.priv5Heading': '5. Deine Rechte nach DSGVO',
    'legal.priv5Body':
      'Dir stehen die Rechte auf Auskunft (Art. 15), Berichtigung (Art. 16), Löschung (Art. 17), Einschränkung (Art. 18), Datenübertragbarkeit (Art. 20), Widerspruch (Art. 21) sowie Beschwerde bei einer Datenschutz-Aufsichtsbehörde (z. B. LDI NRW) zu.',
    'myDay.suggestionsTitle': 'Vorschläge für heute',
    'myDay.suggestionsToggle': 'Vorschläge',
    'myDay.addToMyDay': 'Zu Mein Tag hinzufügen',
    'myDay.inMyDay': 'In Mein Tag',
    'myDay.removeFromMyDay': 'Aus Mein Tag entfernen',
    'myDay.resetHint': 'Setzt sich um Mitternacht automatisch zurück',
    'task.addPlaceholder': 'Aufgabe hinzufügen...',
    'task.addButton': 'Hinzufügen',
    'task.completeAria': 'Aufgabe als erledigt markieren',
    'task.starAria': 'Aufgabe als wichtig markieren',
    'task.steps': 'Schritte',
    'task.stepToggleAria': 'Schritt als erledigt markieren',
    'task.stepDeleteAria': 'Schritt löschen',
    'task.listLabel': 'Liste',
    'task.titleLabel': 'Aufgabentitel',
    'task.addStepPlaceholder': 'Nächster Schritt...',
    'task.addStepButton': '+',
    'task.dueDate': 'Fälligkeitsdatum',
    'task.reminder': 'Erinnerung',
    'task.recurrence': 'Wiederholung',
    'task.recurrenceNone': 'Nie',
    'task.recurrenceDaily': 'Täglich',
    'task.recurrenceWeekdays': 'Werktags',
    'task.recurrenceWeekly': 'Wöchentlich',
    'task.recurrenceMonthly': 'Monatlich',
    'task.recurrenceYearly': 'Jährlich',
    'task.note': 'Notizen',
    'task.notePlaceholder': 'Notiz hinzufügen...',
    'task.assigneeLabel': 'Zugewiesen an (@Name)',
    'task.assigneePlaceholder': 'z. B. Daniel',
    'task.clearCompletedBtn': 'Erledigte in Papierkorb',
    'task.delete': 'Löschen',
    'task.completedSection': 'Erledigt',
    'task.emptyView': 'Pling. Done. — Alles erledigt. Bereit für neue Aufgaben.',
    'task.emptySearch': 'Keine passenden Aufgaben gefunden.',
    'task.reminderToastPrefix': 'Erinnerung',
    'list.share': 'Teilen',
    'list.sharedBadge': 'Geteilt',
    'list.readOnlyBadge': 'Schreibgeschützt',
    'list.leaveBtn': 'Liste verlassen',
    'list.inviteCopied': 'Einladungslink kopiert',
    'list.rename': 'Liste & Ordner bearbeiten',
    'list.duplicate': 'Liste duplizieren',
    'list.delete': 'Liste löschen',
    'list.renameDialogTitle': 'Liste & Ordner bearbeiten',
    'list.folderLabel': 'Ordner / Gruppe (optional)',
    'list.folderPlaceholder': 'z. B. Arbeit, Projekte, Familie',
    'list.orderLabel': 'Position in der Seitenleiste',
    'list.moveUpBtn': '↑ Nach oben',
    'list.moveDownBtn': '↓ Nach unten',
    'list.renamedToast': 'Liste umbenannt',
    'list.duplicatedToast': 'Liste dupliziert',
    'list.deletedToast': 'Liste gelöscht',
    'list.unsharedToast': 'Freigabe beendet',
    'trash.subtitle': 'Gelöschte Einträge bleiben 7 Tage wiederherstellbar',
    'trash.empty': 'Der Papierkorb ist leer.',
    'trash.emptyBtn': 'Papierkorb leeren',
    'trash.restoreBtn': 'Wiederherstellen',
    'trash.deletePermanentBtn': 'Endgültig löschen',
    'trash.listBadge': 'Gelöschte Liste',
    'share.dialogTitle': 'Teilen & Geräte koppeln',
    'share.listSectionTitle': 'Personen zu einer Liste einladen',
    'share.listSectionHint':
      'Jeder mit diesem Link kann Aufgaben in der gewählten Liste sehen und abhaken.',
    'share.freeLimitHint':
      'Du kannst 1 eigene Liste gleichzeitig teilen (fremden Listen kannst du unbegrenzt beitreten). Beende die aktuelle Freigabe, um eine andere Liste zu teilen.',
    'share.selectListLabel': 'Liste auswählen',
    'share.readOnlyLabel': 'Schreibgeschützter Link (Gäste können nur lesen)',
    'share.copyInviteBtn': 'Link kopieren',
    'share.unshareBtn': 'Freigabe beenden',
    'share.notSharedYet': 'Klicke auf „Link kopieren“, um diese Liste freizugeben',
    'share.nativeShareBtn': 'Teilen…',
    'share.pairSectionTitle': 'Eigenes Handy & PC synchronisieren',
    'share.pairSectionHint':
      'Öffne diesen Koppellink auf deinem Zweitgerät (oder gib deinen Sync-Key dort in den Einstellungen ein), um alle Listen ohne Account synchron zu halten.',
    'share.copyPairBtn': 'Koppellink kopieren',
    'share.pairCopied': 'Koppellink kopiert',
    'share.joinSectionTitle': 'Geteilter Liste beitreten',
    'share.joinSectionHint':
      'Füge einen erhaltenen Einladungslink (?join=...) oder Einladungscode (inv-...) ein.',
    'share.joinPlaceholder': 'Einladungslink oder inv-... Code einfügen',
    'share.joinBtn': 'Beitreten',
    'importer.title': 'Aus Wunderlist oder Microsoft To Do importieren',
    'importer.description':
      'Wähle eine JSON- oder CSV-Exportdatei oder füge den Export unten ein. So exportierst du aus Microsoft To Do: Öffne outlook.live.com → To Do / Aufgaben für einen CSV-Export oder lade dein JSON-Archiv unter account.microsoft.com/privacy (Daten herunterladen) herunter. Listen, Teilschritte, Fälligkeiten, Sterne und Notizen werden lokal übernommen.',
    'importer.fileLabel': 'JSON- oder CSV-Datei wählen',
    'importer.pasteLabel': 'Oder JSON / CSV einfügen',
    'importer.loadSample': 'Demo-Daten',
    'importer.submit': 'Importieren',
    'importer.success': 'Import abgeschlossen',
    'importer.error': 'Wunderlist-JSON oder Microsoft-To-Do-JSON/CSV konnte nicht gelesen werden.',
    'importer.exportLabel': 'Lokales Backup exportieren',
    'sync.offline': 'Offline – lokal gespeichert',
    'sync.localReady': 'Local-First aktiv',
    'sync.synced': 'Synchronisiert',
    'settings.title': 'Einstellungen',
    'settings.tabGeneral': 'Allgemein',
    'settings.tabLists': 'Listen',
    'settings.tabSync': 'Sync & Import',
    'settings.tabAbout': 'Über',
    'settings.language': 'Sprache',
    'settings.theme': 'Design',
    'settings.themeSystem': 'System',
    'settings.themeLight': 'Hell',
    'settings.themeDark': 'Dunkel',
    'settings.themeOled': 'OLED Schwarz',
    'settings.syncKey': 'Sync-Key (Geräte ohne Account koppeln)',
    'settings.editSyncKeyBtn': 'Mit anderem Sync-Key koppeln…',
    'settings.syncKeyHint':
      'Kopiere diesen Sync-Key auf ein zweites Gerät, um ohne Login privat zu synchronisieren.',
    'settings.syncKeyInvalid': 'Der Sync-Key muss mindestens 8 Zeichen lang sein.',
    'settings.serverUrl': 'Server-URL (Cloud oder Self-Hosted)',
    'settings.serverUrlHint': 'Standard: aktuelle App-Domain (oder eigene Self-Hosted-URL)',
    'settings.serverUrlInvalid': 'Bitte eine gültige http://- oder https://-URL eingeben.',
    'settings.soundEnabled': '„Pling“-Ton beim Abhaken abspielen',
    'settings.addNewOnTop': 'Neue Aufgaben oben hinzufügen',
    'settings.moveStarredToTop': 'Mit einem Stern versehene Aufgaben nach oben verschieben',
    'settings.confirmBeforeDelete': 'Vor dem Löschen bestätigen',
    'settings.displayNameLabel': 'Dein Name / Kürzel (für @Zuweisungen in geteilten Listen)',
    'settings.displayNamePlaceholder': 'z. B. Daniel',
    'settings.autoAddDueToday': '„Heute fällig“-Aufgaben in „Mein Tag“ anzeigen',
    'settings.autoHideEmptySmart': 'Leere intelligente Listen automatisch ausblenden',
    'settings.showAllSmartList': 'Intelligente Liste „Alle“ anzeigen',
    'settings.telemetryEnabled': 'Anonyme Diagnosedaten senden (cookie-frei, keine Nutzerdaten)',
    'settings.telemetryHint':
      'Selbstgehostet in Deutschland: zählt nur anonyme App-Starts und Funktionsaufrufe – niemals Aufgabentitel, Listen, Notizen oder Sync-Keys.',
    'settings.telemetrySelfHostedHint': 'Bei Self-Hosting dauerhaft deaktiviert.',
    'settings.syncEnabled': 'Cloud-Sync aktivieren (deaktivieren für reinen Lokalmodus)',
    'settings.deleteWorkspaceBtn': 'Alle lokalen & synchronisierten Daten löschen…',
    'settings.syncNowBtn': 'Jetzt synchronisieren',
    'settings.aboutIntro':
      'Plinglist ist der schnelle Local-First-Nachfolger für Wunderlist und Microsoft To Do – ohne Account-Zwang und 100 % offline-fähig. Deine Aufgaben bleiben zuerst auf deinem Gerät und lassen sich einfach per Link mit weiteren Geräten oder Personen teilen. Bestehende Listen übernimmst du direkt per Import – klar, privat und ohne Werbe- oder Profil-Tracking.',
    'settings.aboutAppsLabel': 'Apps:',
    'settings.aboutMacSoon': 'macOS (bald)',
    'settings.aboutAndroidSoon': 'Android (Beta)',
    'settings.aboutFooter': 'Plinglist v0.1.45',
    'settings.save': 'Speichern',
    'confirm.deleteTitle': 'Löschen bestätigen',
    'confirm.deleteTaskPrompt': 'Möchtest du diese Aufgabe wirklich löschen?',
    'confirm.deleteListPrompt': 'Möchtest du diese Liste und ihre Aufgaben wirklich löschen?',
    'confirm.deleteWorkspacePrompt':
      'Möchtest du wirklich alle lokalen und auf dem Server synchronisierten Listen und Aufgaben unwiderruflich löschen?',
    'confirm.cancel': 'Abbrechen',
    'dialog.close': 'Schließen',
    'toast.plingDone': 'Pling. Done.',
    'toast.nextRecurring': 'Nächste Wiederholung geplant',
    'toast.settingsSaved': 'Einstellungen gespeichert',
    'toast.devicePaired': 'Gerät gekoppelt – alle Listen synchron',
    'toast.shareRevoked': 'Freigabe der geteilten Liste wurde beendet',
    'toast.workspaceDeleted': 'Alle lokalen und synchronisierten Daten gelöscht',
    'toast.joinFailed': 'Einladungslink ungültig oder Freigabe beendet',
    'toast.pairFailed': 'Koppellink ist ungültig',
    'toast.copyFallback': 'Link markiert – zum Kopieren Strg/Cmd+C drücken',
    'toast.restored': 'Aus Papierkorb wiederhergestellt',
    'toast.trashEmptied': 'Papierkorb endgültig geleert',
    'toast.shareLimitReached':
      'Du teilst bereits 1 eigene Liste. Beende dort zuerst die Freigabe oder tritt beliebig vielen fremden Listen bei.',
    'toast.deviceLimitReached': 'Bis zu 2 eigene Geräte können gleichzeitig gekoppelt sein.',
    'toast.leftSharedList': 'Geteilte Liste verlassen',
    'toast.completedCleared': 'Erledigte Aufgaben in den Papierkorb verschoben',
    'toast.storageWarning': 'Browser-Speicher voll oder blockiert – Änderungen bleiben nur im Arbeitsspeicher',
    'toast.unshareBeforeDelete': 'Beende zuerst die Freigabe unter „Teilen“, bevor du diese Liste löschst',
    'planned.filterAll': 'Alles geplant',
    'planned.filterOverdue': 'Überfällig',
    'planned.filterToday': 'Heute',
    'planned.filterTomorrow': 'Morgen',
    'planned.filterThisWeek': 'Diese Woche',
    'planned.filterLater': 'Später',
    'sort.label': 'Sortierung',
    'sort.default': 'Standard',
    'sort.dueDate': 'Nach Fälligkeit',
    'sort.starred': 'Nach Wichtigkeit',
    'sort.title': 'Alphabetisch (A–Z)',
    'focus.label': 'Ordner-Fokus',
    'focus.all': 'Alle Bereiche',
    'focus.onlyPrefix': 'Nur: {folder}',
    'focus.excludePrefix': 'Ohne: {folder}',
    'preset.today': 'Heute',
    'preset.tomorrow': 'Morgen',
    'preset.nextWeek': 'Nächste Woche',
    'preset.laterToday': 'Heute 18:00',
    'preset.tomorrowMorning': 'Morgen 09:00',
    'legal.websiteLink': 'plinglist.de',
    'help.moreInfoLabel': 'Mehr Infos:',
    'starter.plingTitle': 'Klick mich für den Pling-Sound',
    'starter.infoTitle': 'Mehr Infos auf plinglist.de',
    'starter.infoNote': 'https://plinglist.de',
  },
} as const;

export type TranslationKey = keyof typeof TRANSLATIONS.en;
export type TranslationDictionary = Record<TranslationKey, string>;

const loadedDictionaries: Partial<Record<SupportedLocale, TranslationDictionary>> = {
  en: TRANSLATIONS.en,
  de: TRANSLATIONS.de,
};

const LOCALE_LOADERS: Partial<Record<SupportedLocale, () => Promise<{ default: TranslationDictionary }>>> = {
  pt: () => import('./locales/pt.ts'),
  es: () => import('./locales/es.ts'),
  fr: () => import('./locales/fr.ts'),
  it: () => import('./locales/it.ts'),
  nl: () => import('./locales/nl.ts'),
  pl: () => import('./locales/pl.ts'),
  sv: () => import('./locales/sv.ts'),
  da: () => import('./locales/da.ts'),
  no: () => import('./locales/no.ts'),
  tr: () => import('./locales/tr.ts'),
  uk: () => import('./locales/uk.ts'),
  ru: () => import('./locales/ru.ts'),
  ja: () => import('./locales/ja.ts'),
  ko: () => import('./locales/ko.ts'),
  'zh-CN': () => import('./locales/zh-CN.ts'),
  id: () => import('./locales/id.ts'),
  vi: () => import('./locales/vi.ts'),
  hi: () => import('./locales/hi.ts'),
  bn: () => import('./locales/bn.ts'),
  mr: () => import('./locales/mr.ts'),
};

export async function ensureLocaleLoaded(locale: SupportedLocale): Promise<TranslationDictionary> {
  const existing = loadedDictionaries[locale];
  if (existing) return existing;
  const loader = LOCALE_LOADERS[locale];
  if (!loader) return TRANSLATIONS.en;
  try {
    const mod = await loader();
    if (mod?.default) {
      loadedDictionaries[locale] = mod.default;
      return mod.default;
    }
  } catch {
    // Fallback to English if a lazy locale chunk fails to load offline before first cache
  }
  return TRANSLATIONS.en;
}

export function t(locale: SupportedLocale, key: TranslationKey): string {
  return loadedDictionaries[locale]?.[key] ?? TRANSLATIONS.en[key];
}
