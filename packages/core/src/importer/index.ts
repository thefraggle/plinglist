import type {
  HlcTimestamp,
  RecurrencePattern,
  RecurrenceUnit,
  TaskItem,
  TaskList,
  TaskStep,
} from '../types.ts';
import { formatRecurrencePattern, parseRecurrencePattern } from '../views.ts';

export interface ImportResult {
  lists: TaskList[];
  tasks: TaskItem[];
}

interface WunderlistRaw {
  data?: {
    folders?: Array<{
      id: string | number;
      title: string;
      list_ids?: Array<string | number>;
    }>;
    lists?: Array<{ id: string | number; title: string; created_at?: string }>;
    tasks?: Array<{
      id: string | number;
      list_id: string | number;
      title: string;
      completed?: boolean;
      completed_at?: string | null;
      starred?: boolean;
      due_date?: string | null;
      recurrence_type?: string | null;
      recurrence_count?: number | null;
      created_at?: string;
    }>;
    subtasks?: Array<{
      id: string | number;
      task_id: string | number;
      title: string;
      completed?: boolean;
    }>;
    notes?: Array<{
      task_id: string | number;
      content?: string;
    }>;
  };
}

interface MicrosoftToDoRaw {
  lists?: Array<{
    id: string;
    displayName: string;
    wellknownListName?: string | null;
    tasks?: Array<{
      id: string;
      title: string;
      status?: string;
      importance?: string;
      completedDateTime?: { dateTime?: string } | null;
      dueDateTime?: { dateTime?: string } | null;
      isReminderOn?: boolean;
      reminderDateTime?: { dateTime?: string; timeZone?: string } | null;
      body?: { content?: string; contentType?: string } | null;
      recurrence?: { pattern?: { type?: string; interval?: number; daysOfWeek?: string[] } } | null;
      checklistItems?: Array<{
        id: string;
        displayName: string;
        isChecked?: boolean;
      }>;
      createdDateTime?: string;
    }>;
  }>;
}

const WEEKDAY_NAMES = new Set(['monday', 'tuesday', 'wednesday', 'thursday', 'friday']);

function isWeekdaysPattern(daysOfWeek?: readonly string[] | null): boolean {
  if (!daysOfWeek || daysOfWeek.length !== 5) return false;
  const normalized = new Set(daysOfWeek.map((d) => d.trim().toLowerCase()));
  if (normalized.size !== 5) return false;
  for (const day of WEEKDAY_NAMES) {
    if (!normalized.has(day)) return false;
  }
  return true;
}

function mapRecurrence(
  raw: string | null | undefined,
  daysOfWeek?: readonly string[] | null,
  interval?: number | null,
): RecurrencePattern | null {
  const step =
    typeof interval === 'number' && Number.isFinite(interval) && interval >= 2
      ? Math.min(365, Math.trunc(interval))
      : 1;
  let unit: RecurrenceUnit | null = null;
  switch (raw?.toLowerCase()) {
    case 'day':
    case 'daily':
      unit = 'daily';
      break;
    case 'week':
    case 'weekly':
      unit = step === 1 && isWeekdaysPattern(daysOfWeek) ? 'weekdays' : 'weekly';
      break;
    case 'weekdays':
      unit = 'weekdays';
      break;
    case 'month':
    case 'monthly':
    case 'absolutemonthly':
    case 'relativemonthly':
      unit = 'monthly';
      break;
    case 'year':
    case 'yearly':
    case 'absoluteyearly':
    case 'relativeyearly':
      unit = 'yearly';
      break;
    default:
      return null;
  }
  return formatRecurrencePattern(unit, step);
}

function decodeNumericCodePoint(match: string, raw: string, radix: 10 | 16): string {
  const code = Number.parseInt(raw, radix);
  return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
    ? String.fromCodePoint(code)
    : match;
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => decodeNumericCodePoint(_m, dec, 10))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => decodeNumericCodePoint(_m, hex, 16));
}

function normalizeTaskNoteBody(
  content: string | undefined,
  contentType?: string | null,
): string {
  if (!content) return '';
  const looksLikeHtml =
    contentType?.trim().toLowerCase() === 'html' ||
    /<(?:html|body|div|p|br|span|ul|ol|li|a|table|tr|td|h[1-6])\b/i.test(content);
  if (!looksLikeHtml) {
    return content;
  }
  const stripped = content
    .replace(/<head[\s\S]*?<\/head>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '- ')
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeHtmlEntities(stripped)
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeIsoDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const match = raw.match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : null;
}

function normalizeIsoDateTime(
  raw: string | null | undefined,
  timeZone?: string | null,
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const hasExplicitOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  if (hasExplicitOffset) {
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return null;
  if (timeZone?.trim().toUpperCase() === 'UTC') {
    return new Date(
      Date.UTC(
        Number(match[1]),
        Number(match[2]) - 1,
        Number(match[3]),
        Number(match[4]),
        Number(match[5]),
        Number(match[6] ?? '0'),
      ),
    ).toISOString();
  }
  return `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}`;
}

export function importWunderlistJson(rawJson: string, nowHlc: HlcTimestamp): ImportResult {
  const parsed = JSON.parse(rawJson) as WunderlistRaw;
  const data = parsed.data ?? {};
  const nowIso = new Date().toISOString();

  const folderByListId = new Map<string, string>();
  for (const folder of data.folders ?? []) {
    const folderTitle = folder.title?.trim();
    if (!folderTitle) continue;
    for (const lid of folder.list_ids ?? []) {
      folderByListId.set(String(lid), folderTitle);
    }
  }

  const lists: TaskList[] = (data.lists ?? []).map((list) => ({
    id: `wl-list-${String(list.id)}`,
    title: list.title,
    folder: folderByListId.get(String(list.id)) ?? null,
    shared: false,
    inviteToken: null,
    createdAt: list.created_at ?? nowIso,
    updatedAt: nowIso,
    deletedAt: null,
    hlc: nowHlc,
  }));

  const notesByTask = new Map<string, string>();
  for (const note of data.notes ?? []) {
    if (note.content) {
      notesByTask.set(String(note.task_id), note.content);
    }
  }

  const stepsByTask = new Map<string, TaskStep[]>();
  for (const sub of data.subtasks ?? []) {
    const key = String(sub.task_id);
    const existing = stepsByTask.get(key) ?? [];
    existing.push({
      id: `wl-step-${String(sub.id)}`,
      title: sub.title,
      completed: Boolean(sub.completed),
      position: existing.length,
    });
    stepsByTask.set(key, existing);
  }

  const tasks: TaskItem[] = (data.tasks ?? []).map((task) => {
    const key = String(task.id);
    return {
      id: `wl-task-${key}`,
      listId: `wl-list-${String(task.list_id)}`,
      title: task.title,
      completed: Boolean(task.completed),
      completedAt: task.completed_at ?? null,
      starred: Boolean(task.starred),
      myDayDate: null,
      dueDate: normalizeIsoDate(task.due_date),
      reminderAt: null,
      recurrence: mapRecurrence(task.recurrence_type, undefined, task.recurrence_count),
      note: notesByTask.get(key) ?? '',
      steps: stepsByTask.get(key) ?? [],
      createdAt: task.created_at ?? nowIso,
      updatedAt: nowIso,
      deletedAt: null,
      hlc: nowHlc,
    };
  });

  return { lists, tasks };
}

export function importMicrosoftToDoJson(rawJson: string, nowHlc: HlcTimestamp): ImportResult {
  const parsed = JSON.parse(rawJson) as MicrosoftToDoRaw;
  const nowIso = new Date().toISOString();

  const lists: TaskList[] = [];
  const tasks: TaskItem[] = [];

  for (const rawList of parsed.lists ?? []) {
    const listId =
      rawList.wellknownListName === 'defaultList' ? 'list-tasks' : `ms-list-${rawList.id}`;
    lists.push({
      id: listId,
      title: rawList.displayName,
      shared: false,
      inviteToken: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
      hlc: nowHlc,
    });

    for (const rawTask of rawList.tasks ?? []) {
      const completed = rawTask.status === 'completed';
      const steps: TaskStep[] = (rawTask.checklistItems ?? []).map((item, index) => ({
        id: `ms-step-${item.id}`,
        title: item.displayName,
        completed: Boolean(item.isChecked),
        position: index,
      }));

      tasks.push({
        id: `ms-task-${rawTask.id}`,
        listId,
        title: rawTask.title,
        completed,
        completedAt: rawTask.completedDateTime?.dateTime ?? null,
        starred: rawTask.importance === 'high',
        myDayDate: null,
        dueDate: normalizeIsoDate(rawTask.dueDateTime?.dateTime),
        reminderAt:
          rawTask.isReminderOn === false
            ? null
            : normalizeIsoDateTime(
                rawTask.reminderDateTime?.dateTime,
                rawTask.reminderDateTime?.timeZone,
              ),
        recurrence: mapRecurrence(
          rawTask.recurrence?.pattern?.type,
          rawTask.recurrence?.pattern?.daysOfWeek,
          rawTask.recurrence?.pattern?.interval,
        ),
        note: normalizeTaskNoteBody(rawTask.body?.content, rawTask.body?.contentType),
        steps,
        createdAt: rawTask.createdDateTime ?? nowIso,
        updatedAt: nowIso,
        deletedAt: null,
        hlc: nowHlc,
      });
    }
  }

  return { lists, tasks };
}

function normalizeCsvDate(raw: string | undefined): string | null {
  const clean = raw?.trim();
  if (!clean) return null;
  const isoMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }
  const deMatch = clean.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (deMatch) {
    const day = deMatch[1].padStart(2, '0');
    const month = deMatch[2].padStart(2, '0');
    return `${deMatch[3]}-${month}-${day}`;
  }
  return null;
}

function detectCsvDelimiter(text: string): ',' | ';' {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  let commas = 0;
  let semis = 0;
  let inQuotes = false;
  for (let i = 0; i < firstLine.length; i += 1) {
    const ch = firstLine[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch === ',') commas += 1;
    else if (!inQuotes && ch === ';') semis += 1;
  }
  return semis > commas ? ';' : ',';
}

function parseCsvRows(raw: string, delimiter: ',' | ';'): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inQuotes) {
      if (ch === '"') {
        if (raw[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (raw[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

function slugifyId(input: string): string {
  const slug = input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'default';
}

/**
 * Parses English, German, and localized Microsoft To Do / Outlook CSV exports (comma or semicolon delimited).
 */
export function importMicrosoftToDoCsv(rawCsv: string, nowHlc: HlcTimestamp): ImportResult {
  const cleaned = rawCsv.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    throw new Error('Empty CSV export');
  }

  const delimiter = detectCsvDelimiter(cleaned);
  const rows = parseCsvRows(cleaned, delimiter);
  if (rows.length < 2) {
    throw new Error('CSV export must include a header row and at least one task row');
  }

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const findCol = (candidates: readonly string[]): number =>
    headers.findIndex((h) => candidates.includes(h));

  const titleIdx = findCol([
    'title',
    'subject',
    'betreff',
    'aufgabe',
    'task',
    'assunto',
    'título',
    'tarefa',
    'asunto',
    'tarea',
    'objet',
    'tâche',
    'oggetto',
    'titolo',
    'attività',
    'onderwerp',
    'taak',
    'temat',
    'tytuł',
    'zadanie',
    'ämne',
    'emne',
    'konu',
    'тема',
    'назва',
    'задача',
    '件名',
    '제목',
    '主题',
    '标题',
    'subjek',
    'tiêu đề',
    'विषय',
  ]);
  if (titleIdx < 0) {
    throw new Error('CSV export is missing a title/subject column');
  }

  const listIdx = findCol([
    'list',
    'list name',
    'folder',
    'categories',
    'liste',
    'kategorie',
    'lista',
    'categorias',
    'categorías',
    'catégories',
    'elenco',
    'categorie',
    'lijst',
    'categorieën',
    'kategorie',
    'lista',
    'kategori',
    'список',
    'категории',
    'категорії',
    'リスト',
    '목록',
    '列表',
    'daftar',
    'danh sách',
    'सूची',
  ]);
  const completedIdx = findCol([
    'status',
    'completed',
    'iscompleted',
    'erledigt',
    'concluída',
    'concluído',
    'estado',
    'completado',
    'état',
    'terminé',
    'stato',
    'voltooid',
    'stan',
    'ukończone',
    'durum',
    'статус',
    'стан',
    '状態',
    '상태',
    '状态',
    'trạng thái',
    'स्थिति',
  ]);
  const starredIdx = findCol([
    'importance',
    'priority',
    'starred',
    'priorität',
    'wichtigkeit',
    'importância',
    'prioridade',
    'importancia',
    'prioridad',
    'priorité',
    'priorità',
    'prioriteit',
    'ważność',
    'priorytet',
    'öncelik',
    'важность',
    'важливість',
    '重要度',
    '중요도',
    '重要性',
    'prioritas',
    'ưu tiên',
    'प्राथमिकता',
  ]);
  const dueDateIdx = findCol([
    'due date',
    'duedate',
    'duedatetime',
    'fälligkeitsdatum',
    'fällig am',
    'data de conclusão',
    'data de vencimento',
    'fecha de vencimiento',
    'échéance',
    "date d'échéance",
    'scadenza',
    'data di scadenza',
    'einddatum',
    'vervaldatum',
    'termin',
    'förfallodatum',
    'forfaldsdato',
    'forfallsdato',
    'son tarih',
    'срок',
    'термін',
    '期限',
    '기한',
    '截止日期',
    'tenggat',
    'ngày hết hạn',
    'नियत तारीख',
  ]);
  const noteIdx = findCol([
    'notes',
    'body',
    'description',
    'notizen',
    'beschreibung',
    'notas',
    'observações',
    'remarques',
    'note',
    'notities',
    'notatki',
    'notlar',
    'заметки',
    'нотатки',
    'メモ',
    '메모',
    '备注',
    'catatan',
    'ghi chú',
    'नोट्स',
  ]);

  const nowIso = new Date().toISOString();
  const listsByTitle = new Map<string, TaskList>();
  const tasks: TaskItem[] = [];

  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r];
    const title = row[titleIdx]?.trim();
    if (!title) continue;

    const listTitle = (listIdx >= 0 ? row[listIdx]?.trim() : '') || 'Microsoft To Do Import';
    let list = listsByTitle.get(listTitle);
    if (!list) {
      list = {
        id: `csv-list-${slugifyId(listTitle)}`,
        title: listTitle,
        shared: false,
        inviteToken: null,
        createdAt: nowIso,
        updatedAt: nowIso,
        deletedAt: null,
        hlc: nowHlc,
      };
      listsByTitle.set(listTitle, list);
    }

    const completedVal = (completedIdx >= 0 ? row[completedIdx] : '')?.trim().toLowerCase() ?? '';
    const completed = [
      'completed',
      'done',
      'erledigt',
      'abgeschlossen',
      'concluída',
      'concluído',
      'completada',
      'completado',
      'terminé',
      'terminée',
      'completata',
      'voltooid',
      'ukończone',
      'slutförd',
      'fuldført',
      'fullført',
      'tamamlandı',
      'виконано',
      'выполнено',
      '完了',
      '완료',
      '已完成',
      'selesai',
      'hoàn thành',
      'पूर्ण',
      'true',
      '1',
      'yes',
      'ja',
      'sim',
      'sí',
      'oui',
      'sì',
    ].includes(completedVal);

    const starredVal = (starredIdx >= 0 ? row[starredIdx] : '')?.trim().toLowerCase() ?? '';
    const starred = [
      'high',
      'hoch',
      'important',
      'wichtig',
      'alta',
      'alto',
      'importante',
      'haute',
      'hoog',
      'wysoki',
      'hög',
      'høj',
      'høy',
      'yüksek',
      'високий',
      'высокий',
      '高',
      '높음',
      'tinggi',
      'cao',
      'उच्च',
      'true',
      '1',
    ].includes(starredVal);

    const dueDate = dueDateIdx >= 0 ? normalizeCsvDate(row[dueDateIdx]) : null;
    const note = noteIdx >= 0 ? (row[noteIdx] ?? '').trim() : '';

    tasks.push({
      id: `csv-task-${slugifyId(listTitle)}-${r}`,
      listId: list.id,
      title,
      completed,
      completedAt: completed ? nowIso : null,
      starred,
      myDayDate: null,
      dueDate,
      reminderAt: null,
      recurrence: null,
      note,
      steps: [],
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
      hlc: nowHlc,
    });
  }

  return {
    lists: Array.from(listsByTitle.values()),
    tasks,
  };
}

export interface PlinglistBackupPayload {
  format: 'plinglist-backup-v1';
  exportedAt: string;
  lists: TaskList[];
  tasks: TaskItem[];
}

/**
 * Exports all active lists and tasks as a portable, lossless JSON backup
 * while stripping sharing/invite secrets.
 */
export function exportPlinglistBackupJson(lists: TaskList[], tasks: TaskItem[]): string {
  const activeLists = lists
    .filter((list) => list.deletedAt === null)
    .map((list) => ({
      ...list,
      shared: false,
      inviteToken: null,
      readonlyInviteToken: null,
      accessRole: undefined,
    }));
  const activeListIds = new Set(activeLists.map((list) => list.id));
  const activeTasks = tasks
    .filter((task) => task.deletedAt === null && activeListIds.has(task.listId))
    .map((task) => ({
      ...task,
      steps: task.steps.map((step) => ({ ...step })),
      fieldHlcs: task.fieldHlcs ? { ...task.fieldHlcs } : undefined,
    }));

  const payload: PlinglistBackupPayload = {
    format: 'plinglist-backup-v1',
    exportedAt: new Date().toISOString(),
    lists: activeLists,
    tasks: activeTasks,
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Restores a `plinglist-backup-v1` JSON export with fresh HLC timestamps.
 */
export function importPlinglistBackupJson(
  rawJson: string,
  nowHlc: HlcTimestamp,
): ImportResult {
  const parsed = JSON.parse(rawJson) as Partial<PlinglistBackupPayload>;
  if (
    parsed.format !== 'plinglist-backup-v1' ||
    !Array.isArray(parsed.lists) ||
    !Array.isArray(parsed.tasks)
  ) {
    throw new Error('Invalid Plinglist backup format');
  }
  const nowIso = new Date().toISOString();
  const lists: TaskList[] = parsed.lists
    .filter(
      (list): list is TaskList =>
        Boolean(list && typeof list.id === 'string' && typeof list.title === 'string'),
    )
    .map((list, idx) => ({
      id: list.id,
      title: list.title.trim() || 'Tasks',
      folder: list.folder?.trim() ? list.folder.trim() : null,
      position: typeof list.position === 'number' ? list.position : idx,
      shared: false,
      inviteToken: null,
      readonlyInviteToken: null,
      createdAt: list.createdAt || nowIso,
      updatedAt: nowIso,
      deletedAt: null,
      hlc: nowHlc,
    }));

  const tasks: TaskItem[] = parsed.tasks
    .filter(
      (task): task is TaskItem =>
        Boolean(
          task &&
            typeof task.id === 'string' &&
            typeof task.listId === 'string' &&
            typeof task.title === 'string',
        ),
    )
    .map((task) => {
      const parsedRec =
        typeof task.recurrence === 'string' ? parseRecurrencePattern(task.recurrence) : null;
      return {
        id: task.id,
        listId: task.listId,
        title: task.title.trim() || 'Task',
        completed: Boolean(task.completed),
        completedAt: task.completed ? (task.completedAt ?? nowIso) : null,
        starred: Boolean(task.starred),
        myDayDate: task.myDayDate ?? null,
        dueDate: task.dueDate ?? null,
        reminderAt: task.reminderAt ?? null,
        recurrence: parsedRec ? formatRecurrencePattern(parsedRec.unit, parsedRec.interval) : null,
      note: typeof task.note === 'string' ? task.note : '',
      steps: Array.isArray(task.steps)
        ? task.steps.map((step, idx) => ({
            id: typeof step.id === 'string' ? step.id : `step-${idx}`,
            title: String(step.title ?? '').trim(),
            completed: Boolean(step.completed),
            position: typeof step.position === 'number' ? step.position : idx,
          }))
        : [],
      assignee: task.assignee ?? null,
      position: typeof task.position === 'number' ? task.position : undefined,
      completionHistory: Array.isArray(task.completionHistory)
        ? task.completionHistory.filter((d): d is string => typeof d === 'string')
        : undefined,
      createdAt: task.createdAt || nowIso,
      updatedAt: nowIso,
      deletedAt: null,
      hlc: nowHlc,
      };
    });

  return { lists, tasks };
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n;]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Exports active tasks as UTF-8 CSV compatible with spreadsheets and `importMicrosoftToDoCsv`.
 */
export function exportPlinglistCsv(lists: TaskList[], tasks: TaskItem[]): string {
  const listTitleById = new Map(
    lists.filter((list) => list.deletedAt === null).map((list) => [list.id, list.title]),
  );
  const header = ['Subject', 'Categories', 'Due Date', 'Priority', 'Status', 'Notes'].join(',');
  const rows = tasks
    .filter((task) => task.deletedAt === null && listTitleById.has(task.listId))
    .map((task) =>
      [
        escapeCsvCell(task.title),
        escapeCsvCell(listTitleById.get(task.listId) ?? 'Tasks'),
        escapeCsvCell(task.dueDate ?? ''),
        escapeCsvCell(task.starred ? 'High' : 'Normal'),
        escapeCsvCell(task.completed ? 'Completed' : 'Not Started'),
        escapeCsvCell(task.note ?? ''),
      ].join(','),
    );
  return `\uFEFF${[header, ...rows].join('\r\n')}\r\n`;
}
