import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  FREE_MAX_DEVICES,
  FREE_MAX_OWNED_SHARED_LISTS,
  FREE_TRASH_RETENTION_DAYS,
  HlcClock,
  SCRUBBED_TOMBSTONE_MAX_AGE_DAYS,
  compareHlc,
  mergeListLww,
  mergeTaskLww,
  parseHlc,
  type HlcTimestamp,
  type ListAccessRole,
  type TaskItem,
  type TaskList,
  type WorkspaceSnapshotMeta,
} from '../../packages/core/src/index.ts';
import {
  DeviceLimitReachedError,
  EntitlementRequiredError,
  SharedListLimitError,
  advanceWatermarkIfNeeded,
  buildRestoredFieldHlcs,
  buildSnapshotPayloadBuffer,
  collectListSyncTopics,
  getCallerAccessRole,
  getSnapshotCutoffDay,
  isEntitlementActive,
  isGuestShareRequest,
  parseSnapshotPayloadBuffer,
  pickHigherHlc,
  prepareIncomingListForMerge,
  sanitizeListForRole,
  type CloudEntitlementGuard,
  type EntitlementPlan,
  type EntitlementRecord,
  type EntitlementSource,
  type SyncChangeNotification,
  type SyncRepository,
  type SyncRequest,
  type SyncResponse,
} from './sync-engine.ts';

function chunkIds(ids: readonly string[], size = 900): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += size) {
    chunks.push(ids.slice(i, i + size));
  }
  return chunks;
}

function pickValidHigherHlc(
  current: HlcTimestamp | null,
  candidate: unknown,
): HlcTimestamp | null {
  if (typeof candidate !== 'string' || candidate.length === 0) {
    return current;
  }
  try {
    parseHlc(candidate);
  } catch {
    return current;
  }
  return pickHigherHlc(current, candidate);
}

interface StoredListRow {
  id: string;
  owner_sync_key: string | null;
  invite_token: string | null;
  readonly_invite_token?: string | null;
  payload_json: string;
}

export class SqliteSyncRepository implements SyncRepository {
  private readonly db: DatabaseSync;
  private readonly serverClock = new HlcClock('server');
  private readonly guard?: CloudEntitlementGuard;
  private changeListener?: (event: SyncChangeNotification) => void;

  constructor(sqlitePath: string, guard?: CloudEntitlementGuard) {
    this.guard = guard;
    if (sqlitePath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(sqlitePath)), { recursive: true });
    }
    this.db = new DatabaseSync(sqlitePath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA busy_timeout = 5000;

      CREATE TABLE IF NOT EXISTS lists (
        id TEXT PRIMARY KEY,
        owner_sync_key TEXT,
        invite_token TEXT,
        readonly_invite_token TEXT,
        hlc TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_lists_invite ON lists(invite_token);

      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        list_id TEXT NOT NULL,
        hlc TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_tasks_list_hlc ON tasks(list_id, hlc);

      CREATE TABLE IF NOT EXISTS entitlements (
        user_key TEXT PRIMARY KEY,
        plan TEXT NOT NULL,
        expires_at_ms INTEGER,
        source TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS workspace_devices (
        sync_key TEXT NOT NULL,
        device_id TEXT NOT NULL,
        first_seen_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        PRIMARY KEY (sync_key, device_id)
      );

      CREATE TABLE IF NOT EXISTS workspace_memberships (
        sync_key TEXT NOT NULL,
        list_id TEXT NOT NULL,
        invite_token TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (sync_key, list_id)
      );

      CREATE TABLE IF NOT EXISTS workspace_snapshots (
        id TEXT PRIMARY KEY,
        owner_sync_key TEXT NOT NULL,
        snapshot_day TEXT NOT NULL,
        created_at TEXT NOT NULL,
        list_count INTEGER NOT NULL,
        task_count INTEGER NOT NULL,
        payload_gzip BLOB NOT NULL,
        UNIQUE(owner_sync_key, snapshot_day)
      );
    `);

    try {
      this.db.exec('ALTER TABLE lists ADD COLUMN owner_sync_key TEXT');
    } catch {
      // Column already exists on newly created or previously migrated databases.
    }
    try {
      this.db.exec('ALTER TABLE lists ADD COLUMN readonly_invite_token TEXT');
    } catch {
      // Column already exists on newly created or previously migrated databases.
    }
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_lists_owner ON lists(owner_sync_key)');
    this.db.exec(
      'CREATE INDEX IF NOT EXISTS idx_lists_readonly_invite ON lists(readonly_invite_token)',
    );
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_lists_hlc ON lists(hlc)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_tasks_hlc ON tasks(hlc)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_memberships_list ON workspace_memberships(list_id)');
  }

  setChangeListener(listener: (event: SyncChangeNotification) => void): void {
    this.changeListener = listener;
  }

  private emitChanges(topics: Set<string>, originClientId?: string): void {
    if (topics.size === 0 || !this.changeListener) return;
    this.changeListener({
      topics: Array.from(topics),
      ...(originClientId ? { originClientId } : {}),
    });
  }

  private getListRowRole(
    row: StoredListRow | undefined,
    callerKey: string,
    callerUserId: string,
    listId: string,
    inviteTokens?: Record<string, string>,
    incomingInviteToken?: string | null,
  ): ListAccessRole | null {
    if (!row) {
      return 'owner';
    }
    const existing = JSON.parse(row.payload_json) as TaskList;
    return getCallerAccessRole({
      ownerKey: row.owner_sync_key,
      callerKey,
      callerUserId,
      shared: existing.shared,
      storedInviteToken: existing.inviteToken,
      storedReadonlyInviteToken: existing.readonlyInviteToken ?? row.readonly_invite_token ?? null,
      listId,
      inviteTokens,
      incomingInviteToken,
    });
  }

  private getEffectivePlan(callerKey: string, nowMs = Date.now()): EntitlementPlan {
    const record = this.getEntitlement(callerKey);
    return isEntitlementActive(record, nowMs) ? record!.plan : 'free';
  }

  private registerDeviceInTransaction(
    callerKey: string,
    callerUserId: string,
    isPro: boolean,
    replaceOldestDevice: boolean,
    nowIso: string,
  ): number {
    const existing = this.db
      .prepare('SELECT device_id FROM workspace_devices WHERE sync_key = ? AND device_id = ?')
      .get(callerKey, callerUserId) as { device_id: string } | undefined;
    if (existing) {
      this.db
        .prepare(
          'UPDATE workspace_devices SET last_seen_at = ? WHERE sync_key = ? AND device_id = ?',
        )
        .run(nowIso, callerKey, callerUserId);
      const countRow = this.db
        .prepare('SELECT COUNT(*) AS cnt FROM workspace_devices WHERE sync_key = ?')
        .get(callerKey) as { cnt: number };
      return countRow.cnt;
    }

    const devices = this.db
      .prepare(
        'SELECT device_id, last_seen_at FROM workspace_devices WHERE sync_key = ? ORDER BY last_seen_at ASC',
      )
      .all(callerKey) as Array<{ device_id: string; last_seen_at: string }>;

    if (!isPro && devices.length >= FREE_MAX_DEVICES) {
      if (replaceOldestDevice && devices.length > 0) {
        this.db
          .prepare('DELETE FROM workspace_devices WHERE sync_key = ? AND device_id = ?')
          .run(callerKey, devices[0].device_id);
      } else {
        throw new DeviceLimitReachedError(callerKey);
      }
    }

    this.db
      .prepare(
        'INSERT INTO workspace_devices (sync_key, device_id, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?)',
      )
      .run(callerKey, callerUserId, nowIso, nowIso);
    const countRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM workspace_devices WHERE sync_key = ?')
      .get(callerKey) as { cnt: number };
    return countRow.cnt;
  }

  private countActiveOwnedSharedLists(
    callerKey: string,
    callerUserId: string,
    excludeListId: string,
  ): number {
    const rows = this.db
      .prepare(
        "SELECT id, payload_json FROM lists WHERE (owner_sync_key = ? OR (? != '' AND owner_sync_key = ?)) AND id != ?",
      )
      .all(callerKey, callerUserId, callerUserId, excludeListId) as Array<{
      id: string;
      payload_json: string;
    }>;
    let count = 0;
    for (const row of rows) {
      const list = JSON.parse(row.payload_json) as TaskList;
      if (list.shared && list.deletedAt === null) {
        count += 1;
      }
    }
    return count;
  }

  private recordDailySnapshotInTransaction(callerKey: string, nowMs: number): void {
    const listRows = this.db
      .prepare('SELECT id, payload_json FROM lists WHERE owner_sync_key = ?')
      .all(callerKey) as Array<{ id: string; payload_json: string }>;
    if (listRows.length === 0) return;

    const ownedLists = listRows.map((row) => JSON.parse(row.payload_json) as TaskList);
    const ownedIds = ownedLists.map((l) => l.id);
    const taskRows: Array<{ payload_json: string }> = [];
    for (const idChunk of chunkIds(ownedIds)) {
      const placeholders = idChunk.map(() => '?').join(', ');
      const chunkRows = this.db
        .prepare(`SELECT payload_json FROM tasks WHERE list_id IN (${placeholders})`)
        .all(...idChunk) as Array<{ payload_json: string }>;
      taskRows.push(...chunkRows);
    }
    const ownedTasks = taskRows.map((row) => JSON.parse(row.payload_json) as TaskItem);

    const nowIso = new Date(nowMs).toISOString();
    const snapshotDay = nowIso.slice(0, 10);
    const cutoffDay = getSnapshotCutoffDay(nowMs);
    const payloadGzip = buildSnapshotPayloadBuffer(ownedLists, ownedTasks);
    const listCount = ownedLists.filter((l) => l.deletedAt === null).length;
    const taskCount = ownedTasks.filter((t) => t.deletedAt === null).length;

    const existingSnap = this.db
      .prepare(
        'SELECT list_count, task_count FROM workspace_snapshots WHERE owner_sync_key = ? AND snapshot_day = ?',
      )
      .get(callerKey, snapshotDay) as { list_count: number; task_count: number } | undefined;

    if (
      !existingSnap ||
      (listCount >= existingSnap.list_count && taskCount >= existingSnap.task_count)
    ) {
      this.db
        .prepare(
          `
          INSERT INTO workspace_snapshots (id, owner_sync_key, snapshot_day, created_at, list_count, task_count, payload_gzip)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(owner_sync_key, snapshot_day) DO UPDATE SET
            created_at = excluded.created_at,
            list_count = excluded.list_count,
            task_count = excluded.task_count,
            payload_gzip = excluded.payload_gzip
          `,
        )
        .run(
          `snap-${snapshotDay}-${crypto.randomUUID().slice(0, 8)}`,
          callerKey,
          snapshotDay,
          nowIso,
          listCount,
          taskCount,
          payloadGzip,
        );
    }

    this.db
      .prepare('DELETE FROM workspace_snapshots WHERE owner_sync_key = ? AND snapshot_day < ?')
      .run(callerKey, cutoffDay);
  }

  async applyAndPullDeltas(request: SyncRequest): Promise<SyncResponse> {
    const callerUserId = request.userId.trim();
    const hasSyncKey = Boolean(request.syncKey?.trim());
    const callerKey = request.syncKey?.trim() || callerUserId;
    if (this.guard) {
      const allowed = await this.guard(callerKey);
      if (!allowed) {
        throw new EntitlementRequiredError(callerKey);
      }
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const plan = this.getEffectivePlan(callerKey, nowMs);
    const isPro = plan !== 'free';

    const requestedListIds = Array.from(
      new Set(
        [
          ...request.listIds,
          ...(request.clientLists ?? []).map((list) => list.id),
          ...request.clientTasks.map((task) => task.listId),
        ].filter((id) => id.trim().length > 0),
      ),
    );
    const requestedSet = new Set(requestedListIds);
    let acceptedCount = 0;
    let deviceCount: number | undefined;
    let ownedChanged = false;
    const changedTopics = new Set<string>();
    const originClientId = request.clientId?.trim() || undefined;

    const selectListStmt = this.db.prepare(
      'SELECT id, owner_sync_key, invite_token, readonly_invite_token, payload_json FROM lists WHERE id = ?',
    );
    const upsertListStmt = this.db.prepare(`
      INSERT INTO lists (id, owner_sync_key, invite_token, readonly_invite_token, hlc, payload_json)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        owner_sync_key = CASE
          WHEN lists.owner_sync_key IS NULL OR lists.owner_sync_key = ? THEN excluded.owner_sync_key
          ELSE lists.owner_sync_key
        END,
        invite_token = excluded.invite_token,
        readonly_invite_token = excluded.readonly_invite_token,
        hlc = excluded.hlc,
        payload_json = excluded.payload_json
    `);

    const selectTaskStmt = this.db.prepare('SELECT payload_json FROM tasks WHERE id = ?');
    const upsertTaskStmt = this.db.prepare(`
      INSERT INTO tasks (id, list_id, hlc, payload_json)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        list_id = excluded.list_id,
        hlc = excluded.hlc,
        payload_json = excluded.payload_json
    `);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (hasSyncKey) {
        deviceCount = this.registerDeviceInTransaction(
          callerKey,
          callerUserId,
          isPro,
          request.replaceOldestDevice !== false,
          nowIso,
        );
        if (request.leaveListIds?.length) {
          const deleteMembershipStmt = this.db.prepare(
            'DELETE FROM workspace_memberships WHERE sync_key = ? AND list_id = ?',
          );
          for (const leaveId of request.leaveListIds) {
            const info = deleteMembershipStmt.run(callerKey, leaveId);
            if (info.changes > 0) {
              collectListSyncTopics(changedTopics, callerKey);
            }
          }
        }
      }

      let preRequestMaxHlc: HlcTimestamp | null = null;
      const ownedHlcRow = this.db
        .prepare(
          "SELECT MAX(hlc) AS max_hlc FROM lists WHERE owner_sync_key = ? OR (? != '' AND owner_sync_key = ?)",
        )
        .get(callerKey, callerUserId, callerUserId) as { max_hlc: string | null } | undefined;
      const ownedTaskHlcRow = this.db
        .prepare(
          "SELECT MAX(t.hlc) AS max_hlc FROM tasks t JOIN lists l ON l.id = t.list_id WHERE l.owner_sync_key = ? OR (? != '' AND l.owner_sync_key = ?)",
        )
        .get(callerKey, callerUserId, callerUserId) as { max_hlc: string | null } | undefined;
      preRequestMaxHlc = pickHigherHlc(
        ownedHlcRow?.max_hlc ?? null,
        ownedTaskHlcRow?.max_hlc ?? null,
      );
      for (const idChunk of chunkIds(requestedListIds)) {
        const placeholders = idChunk.map(() => '?').join(', ');
        const maxListHlcRow = this.db
          .prepare(`SELECT MAX(hlc) AS max_hlc FROM lists WHERE id IN (${placeholders})`)
          .get(...idChunk) as { max_hlc: string | null } | undefined;
        const maxTaskHlcRow = this.db
          .prepare(`SELECT MAX(hlc) AS max_hlc FROM tasks WHERE list_id IN (${placeholders})`)
          .get(...idChunk) as { max_hlc: string | null } | undefined;
        preRequestMaxHlc = pickHigherHlc(
          preRequestMaxHlc,
          pickHigherHlc(maxListHlcRow?.max_hlc ?? null, maxTaskHlcRow?.max_hlc ?? null),
        );
      }
      let maxWatermarkHlc = preRequestMaxHlc;

      const workspaceMaxHlcCache = new Map<string, HlcTimestamp | null>();
      const selectWsListMaxStmt = this.db.prepare(
        'SELECT MAX(hlc) AS max_hlc FROM lists WHERE owner_sync_key = ?',
      );
      const selectWsTaskMaxStmt = this.db.prepare(
        'SELECT MAX(t.hlc) AS max_hlc FROM tasks t JOIN lists l ON l.id = t.list_id WHERE l.owner_sync_key = ?',
      );
      const getWorkspaceMaxHlc = (workspaceKey: string): HlcTimestamp | null => {
        if (workspaceMaxHlcCache.has(workspaceKey)) {
          return workspaceMaxHlcCache.get(workspaceKey) ?? null;
        }
        const listMax = (
          selectWsListMaxStmt.get(workspaceKey) as { max_hlc: string | null } | undefined
        )?.max_hlc;
        const taskMax = (
          selectWsTaskMaxStmt.get(workspaceKey) as { max_hlc: string | null } | undefined
        )?.max_hlc;
        let wsMax = pickValidHigherHlc(null, listMax ?? null);
        wsMax = pickValidHigherHlc(wsMax, taskMax ?? null);
        workspaceMaxHlcCache.set(workspaceKey, wsMax);
        return wsMax;
      };

      const sharedParticipantsHlcCache = new Map<string, HlcTimestamp | null>();
      const selectListMembersStmt = this.db.prepare(
        'SELECT sync_key FROM workspace_memberships WHERE list_id = ?',
      );
      const getSharedParticipantsMaxHlc = (
        listId: string,
        ownerKey: string | null | undefined,
        isShared: boolean,
      ): HlcTimestamp | null => {
        if (sharedParticipantsHlcCache.has(listId)) {
          return sharedParticipantsHlcCache.get(listId) ?? null;
        }
        let participantsMax: HlcTimestamp | null = null;
        if (ownerKey) {
          participantsMax = pickHigherHlc(participantsMax, getWorkspaceMaxHlc(ownerKey));
        }
        if (isShared) {
          const memberRows = selectListMembersStmt.all(listId) as Array<{ sync_key: string }>;
          for (const memberRow of memberRows) {
            participantsMax = pickHigherHlc(
              participantsMax,
              getWorkspaceMaxHlc(memberRow.sync_key),
            );
          }
        }
        sharedParticipantsHlcCache.set(listId, participantsMax);
        return participantsMax;
      };

      for (const incomingList of request.clientLists ?? []) {
        if (!requestedSet.has(incomingList.id)) continue;
        const row = selectListStmt.get(incomingList.id) as StoredListRow | undefined;
        const role = this.getListRowRole(
          row,
          callerKey,
          callerUserId,
          incomingList.id,
          request.inviteTokens,
          incomingList.inviteToken,
        );
        if (!role || role === 'viewer') {
          continue;
        }
        if (role === 'owner' && incomingList.shared && incomingList.deletedAt === null && !isPro) {
          const activeOwnedShared = this.countActiveOwnedSharedLists(
            callerKey,
            callerUserId,
            incomingList.id,
          );
          if (activeOwnedShared >= FREE_MAX_OWNED_SHARED_LISTS) {
            throw new SharedListLimitError(callerKey);
          }
        }

        const existingList = row ? (JSON.parse(row.payload_json) as TaskList) : null;
        const cleanIncoming = prepareIncomingListForMerge(incomingList, existingList, role);
        if (!cleanIncoming) {
          continue;
        }
        const merged = existingList ? mergeListLww(existingList, cleanIncoming) : cleanIncoming;
        const isLegacyOwner = Boolean(callerUserId && row?.owner_sync_key === callerUserId);
        const ownerKey =
          !row?.owner_sync_key || isLegacyOwner ? callerKey : row.owner_sync_key;
        const ownerUpgraded = Boolean(row && row.owner_sync_key !== ownerKey);
        const mergedJsonBeforeWatermark = JSON.stringify(merged);
        const changed =
          !row || ownerUpgraded || mergedJsonBeforeWatermark !== row.payload_json;
        let effectivePreMaxHlc = preRequestMaxHlc;
        if (changed && (merged.shared || ownerKey !== callerKey)) {
          const participantsMax = getSharedParticipantsMaxHlc(
            merged.id,
            ownerKey,
            merged.shared,
          );
          effectivePreMaxHlc = pickHigherHlc(effectivePreMaxHlc, participantsMax);
          maxWatermarkHlc = pickHigherHlc(maxWatermarkHlc, participantsMax);
        }
        if (changed && effectivePreMaxHlc && compareHlc(merged.hlc, effectivePreMaxHlc) <= 0) {
          merged.hlc = advanceWatermarkIfNeeded(merged.hlc, maxWatermarkHlc, this.serverClock);
        }
        if (changed && ownerKey === callerKey) {
          ownedChanged = true;
        }
        if (changed) {
          collectListSyncTopics(changedTopics, row?.owner_sync_key, existingList);
          collectListSyncTopics(changedTopics, ownerKey, merged);
        }
        maxWatermarkHlc = pickHigherHlc(maxWatermarkHlc, merged.hlc);

        upsertListStmt.run(
          merged.id,
          ownerKey,
          merged.inviteToken,
          merged.readonlyInviteToken ?? null,
          merged.hlc,
          JSON.stringify(merged),
          callerUserId,
        );
        acceptedCount += 1;
      }

      for (const incomingTask of request.clientTasks) {
        if (!requestedSet.has(incomingTask.listId)) continue;
        const listRow = selectListStmt.get(incomingTask.listId) as StoredListRow | undefined;
        const role = this.getListRowRole(
          listRow,
          callerKey,
          callerUserId,
          incomingTask.listId,
          request.inviteTokens,
        );
        if (!role || role === 'viewer') {
          continue;
        }

        const taskRow = selectTaskStmt.get(incomingTask.id) as { payload_json: string } | undefined;
        const existingTask = taskRow ? (JSON.parse(taskRow.payload_json) as TaskItem) : null;
        if (existingTask && existingTask.listId !== incomingTask.listId) {
          const existingListRow = selectListStmt.get(existingTask.listId) as
            | StoredListRow
            | undefined;
          const existingRole = existingListRow
            ? this.getListRowRole(
                existingListRow,
                callerKey,
                callerUserId,
                existingTask.listId,
                request.inviteTokens,
              )
            : null;
          if (!existingRole || existingRole === 'viewer') {
            continue;
          }
        }
        const merged = existingTask ? mergeTaskLww(existingTask, incomingTask) : { ...incomingTask };
        const mergedJsonBeforeWatermark = JSON.stringify(merged);
        const changed = !taskRow || mergedJsonBeforeWatermark !== taskRow.payload_json;
        const targetListObj = listRow
          ? (JSON.parse(listRow.payload_json) as TaskList)
          : null;
        let effectivePreMaxHlc = preRequestMaxHlc;
        if (
          changed &&
          (targetListObj?.shared ||
            (listRow?.owner_sync_key && listRow.owner_sync_key !== callerKey))
        ) {
          const participantsMax = getSharedParticipantsMaxHlc(
            incomingTask.listId,
            listRow?.owner_sync_key,
            Boolean(targetListObj?.shared),
          );
          effectivePreMaxHlc = pickHigherHlc(effectivePreMaxHlc, participantsMax);
          maxWatermarkHlc = pickHigherHlc(maxWatermarkHlc, participantsMax);
        }
        if (changed && effectivePreMaxHlc && compareHlc(merged.hlc, effectivePreMaxHlc) <= 0) {
          merged.hlc = advanceWatermarkIfNeeded(merged.hlc, maxWatermarkHlc, this.serverClock);
        }
        if (changed && listRow?.owner_sync_key === callerKey) {
          ownedChanged = true;
        }
        if (changed) {
          collectListSyncTopics(changedTopics, listRow?.owner_sync_key ?? callerKey, targetListObj);
          if (existingTask && existingTask.listId !== incomingTask.listId) {
            const existingListRow = selectListStmt.get(existingTask.listId) as
              | StoredListRow
              | undefined;
            const existingListObj = existingListRow
              ? (JSON.parse(existingListRow.payload_json) as TaskList)
              : null;
            collectListSyncTopics(changedTopics, existingListRow?.owner_sync_key, existingListObj);
          }
        }
        maxWatermarkHlc = pickHigherHlc(maxWatermarkHlc, merged.hlc);

        upsertTaskStmt.run(
          merged.id,
          merged.listId,
          merged.hlc,
          JSON.stringify(merged),
        );
        acceptedCount += 1;
      }

      if (hasSyncKey && ownedChanged) {
        this.recordDailySnapshotInTransaction(callerKey, nowMs);
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    const pullRoleByListId = new Map<string, ListAccessRole>();
    const revokedListIds: string[] = [];
    const selectMembershipStmt = this.db.prepare(
      'SELECT invite_token FROM workspace_memberships WHERE sync_key = ? AND list_id = ?',
    );
    const upsertMembershipStmt = this.db.prepare(`
      INSERT INTO workspace_memberships (sync_key, list_id, invite_token, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(sync_key, list_id) DO UPDATE SET
        invite_token = excluded.invite_token,
        updated_at = excluded.updated_at
    `);
    const deleteMembershipStmt = this.db.prepare(
      'DELETE FROM workspace_memberships WHERE sync_key = ? AND list_id = ?',
    );

    for (const listId of requestedListIds) {
      const row = selectListStmt.get(listId) as StoredListRow | undefined;
      const role = this.getListRowRole(row, callerKey, callerUserId, listId, request.inviteTokens);
      if (role) {
        pullRoleByListId.set(listId, role);
        if (hasSyncKey && (role === 'editor' || role === 'viewer')) {
          const token = request.inviteTokens?.[listId];
          if (token) {
            const existingMembership = selectMembershipStmt.get(callerKey, listId) as
              | { invite_token: string }
              | undefined;
            if (!existingMembership || existingMembership.invite_token !== token) {
              collectListSyncTopics(changedTopics, callerKey);
              upsertMembershipStmt.run(callerKey, listId, token, nowIso);
            }
          }
        }
      } else if (row && isGuestShareRequest(listId, request)) {
        revokedListIds.push(listId);
        if (hasSyncKey) {
          deleteMembershipStmt.run(callerKey, listId);
        }
      }
    }

    if (hasSyncKey) {
      const membershipRows = this.db
        .prepare('SELECT list_id, invite_token FROM workspace_memberships WHERE sync_key = ?')
        .all(callerKey) as Array<{ list_id: string; invite_token: string }>;
      for (const mRow of membershipRows) {
        const listRow = selectListStmt.get(mRow.list_id) as StoredListRow | undefined;
        if (!listRow) {
          deleteMembershipStmt.run(callerKey, mRow.list_id);
          continue;
        }
        const existingList = JSON.parse(listRow.payload_json) as TaskList;
        if (!existingList.shared || existingList.deletedAt !== null) {
          deleteMembershipStmt.run(callerKey, mRow.list_id);
          continue;
        }
        const role = this.getListRowRole(
          listRow,
          callerKey,
          callerUserId,
          mRow.list_id,
          { [mRow.list_id]: mRow.invite_token },
        );
        if (role) {
          pullRoleByListId.set(mRow.list_id, role);
        } else {
          deleteMembershipStmt.run(callerKey, mRow.list_id);
        }
      }
    }

    const ownedRows = this.db
      .prepare('SELECT id FROM lists WHERE owner_sync_key = ? OR owner_sync_key = ?')
      .all(callerKey, callerUserId) as Array<{ id: string }>;
    for (const owned of ownedRows) {
      pullRoleByListId.set(owned.id, 'owner');
    }

    const pullIds = Array.from(pullRoleByListId.keys());
    if (pullIds.length === 0) {
      this.emitChanges(changedTopics, originClientId);
      return {
        acceptedCount,
        serverLists: [],
        serverTasks: [],
        revokedListIds,
        cursorHlc: request.sinceHlc ?? null,
        plan,
        ...(deviceCount !== undefined ? { deviceCount } : {}),
        maxDevices: isPro ? null : FREE_MAX_DEVICES,
        maxOwnedSharedLists: isPro ? null : FREE_MAX_OWNED_SHARED_LISTS,
      };
    }

    const canSqlDeltaFilter = Boolean(
      request.sinceHlc && /^\d{15}:\d{5}:.+$/.test(request.sinceHlc),
    );
    let maxListPullHlc: HlcTimestamp | null = null;
    let maxTaskPullHlc: HlcTimestamp | null = null;
    const listRows: Array<{ payload_json: string }> = [];
    const taskRows: Array<{ payload_json: string }> = [];

    for (const pullChunk of chunkIds(pullIds)) {
      const placeholders = pullChunk.map(() => '?').join(', ');
      const maxListPullRow = this.db
        .prepare(`SELECT MAX(hlc) AS max_hlc FROM lists WHERE id IN (${placeholders})`)
        .get(...pullChunk) as { max_hlc: string | null } | undefined;
      const maxTaskPullRow = this.db
        .prepare(`SELECT MAX(hlc) AS max_hlc FROM tasks WHERE list_id IN (${placeholders})`)
        .get(...pullChunk) as { max_hlc: string | null } | undefined;
      maxListPullHlc = pickHigherHlc(maxListPullHlc, maxListPullRow?.max_hlc ?? null);
      maxTaskPullHlc = pickHigherHlc(maxTaskPullHlc, maxTaskPullRow?.max_hlc ?? null);

      const chunkListRows = (
        canSqlDeltaFilter
          ? this.db
              .prepare(`SELECT payload_json FROM lists WHERE id IN (${placeholders}) AND hlc > ?`)
              .all(...pullChunk, request.sinceHlc!)
          : this.db
              .prepare(`SELECT payload_json FROM lists WHERE id IN (${placeholders})`)
              .all(...pullChunk)
      ) as Array<{ payload_json: string }>;
      const chunkTaskRows = (
        canSqlDeltaFilter
          ? this.db
              .prepare(`SELECT payload_json FROM tasks WHERE list_id IN (${placeholders}) AND hlc > ?`)
              .all(...pullChunk, request.sinceHlc!)
          : this.db
              .prepare(`SELECT payload_json FROM tasks WHERE list_id IN (${placeholders})`)
              .all(...pullChunk)
      ) as Array<{ payload_json: string }>;
      listRows.push(...chunkListRows);
      taskRows.push(...chunkTaskRows);
    }

    const serverLists: TaskList[] = [];
    const serverTasks: TaskItem[] = [];
    let maxHlc: HlcTimestamp | null = pickHigherHlc(
      pickHigherHlc(request.sinceHlc ?? null, maxListPullHlc),
      maxTaskPullHlc,
    );

    for (const row of listRows) {
      const list = JSON.parse(row.payload_json) as TaskList;
      const role = pullRoleByListId.get(list.id) ?? 'owner';
      if (!request.sinceHlc || compareHlc(list.hlc, request.sinceHlc) > 0) {
        serverLists.push(sanitizeListForRole(list, role));
      }
      if (!maxHlc || compareHlc(list.hlc, maxHlc) > 0) {
        maxHlc = list.hlc;
      }
    }

    for (const row of taskRows) {
      const task = JSON.parse(row.payload_json) as TaskItem;
      if (!request.sinceHlc || compareHlc(task.hlc, request.sinceHlc) > 0) {
        serverTasks.push(task);
      }
      if (!maxHlc || compareHlc(task.hlc, maxHlc) > 0) {
        maxHlc = task.hlc;
      }
    }

    serverLists.sort((a, b) => compareHlc(a.hlc, b.hlc));
    serverTasks.sort((a, b) => compareHlc(a.hlc, b.hlc));
    this.emitChanges(changedTopics, originClientId);

    return {
      acceptedCount,
      serverLists,
      serverTasks,
      revokedListIds,
      cursorHlc: maxHlc,
      plan,
      ...(deviceCount !== undefined ? { deviceCount } : {}),
      maxDevices: isPro ? null : FREE_MAX_DEVICES,
      maxOwnedSharedLists: isPro ? null : FREE_MAX_OWNED_SHARED_LISTS,
    };
  }

  async resolveInviteToken(inviteToken: string): Promise<TaskList | null> {
    const clean = inviteToken.trim();
    if (!clean) return null;
    const row = this.db
      .prepare(
        'SELECT payload_json FROM lists WHERE invite_token = ? OR readonly_invite_token = ? LIMIT 1',
      )
      .get(clean, clean) as { payload_json: string } | undefined;
    if (!row) return null;
    const list = JSON.parse(row.payload_json) as TaskList;
    if (!list.shared || list.deletedAt !== null) {
      return null;
    }
    const role: ListAccessRole = list.readonlyInviteToken === clean ? 'viewer' : 'editor';
    return sanitizeListForRole(list, role);
  }

  async listSnapshots(syncKey: string): Promise<WorkspaceSnapshotMeta[]> {
    const cleanKey = syncKey.trim();
    if (!cleanKey) return [];
    const rows = this.db
      .prepare(
        'SELECT id, snapshot_day, created_at, list_count, task_count FROM workspace_snapshots WHERE owner_sync_key = ? ORDER BY snapshot_day DESC',
      )
      .all(cleanKey) as Array<{
      id: string;
      snapshot_day: string;
      created_at: string;
      list_count: number;
      task_count: number;
    }>;
    return rows.map((row) => ({
      id: row.id,
      snapshotDay: row.snapshot_day,
      createdAt: row.created_at,
      listCount: row.list_count,
      taskCount: row.task_count,
    }));
  }

  async restoreSnapshot(
    syncKey: string,
    snapshotId: string,
    listId?: string,
  ): Promise<{ restoredLists: number; restoredTasks: number; cursorHlc: HlcTimestamp | null }> {
    const cleanKey = syncKey.trim();
    const row = this.db
      .prepare('SELECT payload_gzip FROM workspace_snapshots WHERE id = ? AND owner_sync_key = ?')
      .get(snapshotId, cleanKey) as { payload_gzip: Uint8Array } | undefined;
    if (!row) {
      throw new Error(`Snapshot not found: ${snapshotId}`);
    }

    const { lists, tasks } = parseSnapshotPayloadBuffer(row.payload_gzip);
    const targetLists = listId ? lists.filter((l) => l.id === listId) : lists;
    const targetListIds = new Set(targetLists.map((l) => l.id));
    const targetTasks = listId
      ? tasks.filter((t) => t.listId === listId)
      : tasks.filter((t) => targetListIds.has(t.listId));

    const nowIso = new Date().toISOString();
    let maxHlc: HlcTimestamp | null = null;
    const changedTopics = new Set<string>();
    const listMap = new Map<string, TaskList>();
    for (const l of targetLists) listMap.set(l.id, l);
    const upsertListStmt = this.db.prepare(`
      INSERT INTO lists (id, owner_sync_key, invite_token, readonly_invite_token, hlc, payload_json)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        owner_sync_key = excluded.owner_sync_key,
        invite_token = excluded.invite_token,
        readonly_invite_token = excluded.readonly_invite_token,
        hlc = excluded.hlc,
        payload_json = excluded.payload_json
    `);
    const upsertTaskStmt = this.db.prepare(`
      INSERT INTO tasks (id, list_id, hlc, payload_json)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        list_id = excluded.list_id,
        hlc = excluded.hlc,
        payload_json = excluded.payload_json
    `);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const list of targetLists) {
        const hlc = this.serverClock.now();
        const restoredList: TaskList = {
          ...list,
          deletedAt: null,
          updatedAt: nowIso,
          hlc,
        };
        upsertListStmt.run(
          restoredList.id,
          cleanKey,
          restoredList.inviteToken,
          restoredList.readonlyInviteToken ?? null,
          restoredList.hlc,
          JSON.stringify(restoredList),
        );
        collectListSyncTopics(changedTopics, cleanKey, restoredList);
        maxHlc = pickHigherHlc(maxHlc, hlc);
      }

      for (const task of targetTasks) {
        const hlc = this.serverClock.now();
        const restoredTask: TaskItem = {
          ...task,
          deletedAt: null,
          updatedAt: nowIso,
          hlc,
          fieldHlcs: buildRestoredFieldHlcs(hlc),
        };
        upsertTaskStmt.run(
          restoredTask.id,
          restoredTask.listId,
          restoredTask.hlc,
          JSON.stringify(restoredTask),
        );
        collectListSyncTopics(changedTopics, cleanKey, listMap.get(restoredTask.listId));
        maxHlc = pickHigherHlc(maxHlc, hlc);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    this.emitChanges(changedTopics);
    return {
      restoredLists: targetLists.length,
      restoredTasks: targetTasks.length,
      cursorHlc: maxHlc,
    };
  }

  async deleteWorkspace(syncKey: string, userId?: string): Promise<number> {
    const cleanKey = syncKey.trim();
    const cleanUserId = userId?.trim() || '';
    if (!cleanKey && !cleanUserId) return 0;

    const changedTopics = new Set<string>();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const ownedRows = this.db
        .prepare('SELECT id, owner_sync_key, payload_json FROM lists WHERE owner_sync_key = ? OR (? != \'\' AND owner_sync_key = ?)')
        .all(cleanKey, cleanUserId, cleanUserId) as Array<{
        id: string;
        owner_sync_key: string | null;
        payload_json: string;
      }>;
      const ownedIds = ownedRows.map((row) => row.id);
      for (const row of ownedRows) {
        collectListSyncTopics(
          changedTopics,
          row.owner_sync_key,
          JSON.parse(row.payload_json) as TaskList,
        );
      }
      for (const idChunk of chunkIds(ownedIds)) {
        const placeholders = idChunk.map(() => '?').join(', ');
        this.db.prepare(`DELETE FROM tasks WHERE list_id IN (${placeholders})`).run(...idChunk);
        this.db.prepare(`DELETE FROM lists WHERE id IN (${placeholders})`).run(...idChunk);
      }
      if (cleanKey) {
        this.db.prepare('DELETE FROM entitlements WHERE user_key = ?').run(cleanKey);
        this.db.prepare('DELETE FROM workspace_devices WHERE sync_key = ?').run(cleanKey);
        this.db.prepare('DELETE FROM workspace_memberships WHERE sync_key = ?').run(cleanKey);
        this.db.prepare('DELETE FROM workspace_snapshots WHERE owner_sync_key = ?').run(cleanKey);
      }
      this.db.exec('COMMIT');
      this.emitChanges(changedTopics);
      return ownedIds.length;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  upsertEntitlement(state: EntitlementRecord): void {
    const cleanKey = state.userId.trim();
    if (!cleanKey) {
      throw new Error('Entitlement userId must not be empty');
    }
    this.db
      .prepare(
        `
        INSERT INTO entitlements (user_key, plan, expires_at_ms, source, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(user_key) DO UPDATE SET
          plan = excluded.plan,
          expires_at_ms = excluded.expires_at_ms,
          source = excluded.source,
          updated_at = excluded.updated_at
        `,
      )
      .run(
        cleanKey,
        state.plan,
        state.expiresAtMs ?? null,
        state.source,
        new Date().toISOString(),
      );
  }

  getEntitlement(userKey: string): EntitlementRecord | null {
    const cleanKey = userKey.trim();
    if (!cleanKey) return null;
    const row = this.db
      .prepare('SELECT user_key, plan, expires_at_ms, source FROM entitlements WHERE user_key = ?')
      .get(cleanKey) as
      | {
          user_key: string;
          plan: EntitlementPlan;
          expires_at_ms: number | null;
          source: EntitlementSource;
        }
      | undefined;
    if (!row) return null;
    return {
      userId: row.user_key,
      plan: row.plan,
      expiresAtMs: row.expires_at_ms,
      source: row.source,
    };
  }

  hasActiveEntitlement(userKey: string, nowMs = Date.now()): boolean {
    return isEntitlementActive(this.getEntitlement(userKey), nowMs);
  }

  cleanupExpiredData(nowMs = Date.now()): {
    deletedSnapshots: number;
    scrubbedTasks: number;
    purgedTombstones: number;
  } {
    const cutoffDay = getSnapshotCutoffDay(nowMs);
    const trashCutoffMs = nowMs - FREE_TRASH_RETENTION_DAYS * 86_400_000;
    const tombstoneCutoffMs = nowMs - SCRUBBED_TOMBSTONE_MAX_AGE_DAYS * 86_400_000;
    const nowIso = new Date(nowMs).toISOString();

    let deletedSnapshots = 0;
    let scrubbedTasks = 0;
    let purgedTombstones = 0;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const snapInfo = this.db
        .prepare('DELETE FROM workspace_snapshots WHERE snapshot_day < ?')
        .run(cutoffDay);
      deletedSnapshots = Number(snapInfo.changes ?? 0);

      const deletedTaskRows = this.db
        .prepare("SELECT id, payload_json FROM tasks WHERE json_extract(payload_json, '$.deletedAt') IS NOT NULL")
        .all() as Array<{ id: string; payload_json: string }>;

      const updateTaskStmt = this.db.prepare(
        'UPDATE tasks SET hlc = ?, payload_json = ? WHERE id = ?',
      );
      const deleteTaskStmt = this.db.prepare('DELETE FROM tasks WHERE id = ?');
      const selectListMetaStmt = this.db.prepare(
        'SELECT owner_sync_key, hlc FROM lists WHERE id = ?',
      );
      const selectListMaxTaskHlcStmt = this.db.prepare(
        'SELECT MAX(hlc) AS max_hlc FROM tasks WHERE list_id = ?',
      );
      const selectOwnerMaxListHlcStmt = this.db.prepare(
        'SELECT MAX(hlc) AS max_hlc FROM lists WHERE owner_sync_key = ?',
      );
      const selectOwnerMaxTaskHlcStmt = this.db.prepare(
        'SELECT MAX(t.hlc) AS max_hlc FROM tasks t JOIN lists l ON l.id = t.list_id WHERE l.owner_sync_key = ?',
      );
      const listWatermarkCache = new Map<string, HlcTimestamp | null>();
      const ownerWatermarkCache = new Map<string, HlcTimestamp | null>();

      const getOwnerWatermarkHlc = (ownerKey: string): HlcTimestamp | null => {
        if (ownerWatermarkCache.has(ownerKey)) {
          return ownerWatermarkCache.get(ownerKey) ?? null;
        }
        const maxListRow = selectOwnerMaxListHlcStmt.get(ownerKey) as
          | { max_hlc: string | null }
          | undefined;
        const maxTaskRow = selectOwnerMaxTaskHlcStmt.get(ownerKey) as
          | { max_hlc: string | null }
          | undefined;
        let ownerMax = pickValidHigherHlc(null, maxListRow?.max_hlc ?? null);
        ownerMax = pickValidHigherHlc(ownerMax, maxTaskRow?.max_hlc ?? null);
        ownerWatermarkCache.set(ownerKey, ownerMax);
        return ownerMax;
      };

      const getListWatermarkHlc = (listId: string): HlcTimestamp | null => {
        if (listWatermarkCache.has(listId)) {
          return listWatermarkCache.get(listId) ?? null;
        }
        const listMeta = selectListMetaStmt.get(listId) as
          | { owner_sync_key: string | null; hlc: string | null }
          | undefined;
        const maxTaskRow = selectListMaxTaskHlcStmt.get(listId) as
          | { max_hlc: string | null }
          | undefined;
        let listMax = pickValidHigherHlc(null, listMeta?.hlc ?? null);
        listMax = pickValidHigherHlc(listMax, maxTaskRow?.max_hlc ?? null);
        if (listMeta?.owner_sync_key) {
          listMax = pickValidHigherHlc(listMax, getOwnerWatermarkHlc(listMeta.owner_sync_key));
        }
        listWatermarkCache.set(listId, listMax);
        return listMax;
      };

      for (const row of deletedTaskRows) {
        const task = JSON.parse(row.payload_json) as TaskItem;
        if (!task.deletedAt) continue;
        const deletedMs = Date.parse(task.deletedAt);
        if (!Number.isFinite(deletedMs)) continue;

        const isScrubbed =
          task.title === '' && task.note === '' && (!task.steps || task.steps.length === 0);
        if (isScrubbed && deletedMs < tombstoneCutoffMs) {
          deleteTaskStmt.run(task.id);
          purgedTombstones += 1;
          continue;
        }
        if (!isScrubbed && deletedMs < trashCutoffMs) {
          let maxTaskHlc = pickValidHigherHlc(getListWatermarkHlc(task.listId), task.hlc);
          for (const fieldHlc of Object.values(task.fieldHlcs ?? {})) {
            maxTaskHlc = pickValidHigherHlc(maxTaskHlc, fieldHlc);
          }
          const hlc = maxTaskHlc
            ? this.serverClock.receive(maxTaskHlc, nowMs)
            : this.serverClock.now(nowMs);
          task.title = '';
          task.note = '';
          task.steps = [];
          task.dueDate = null;
          task.reminderAt = null;
          task.myDayDate = null;
          task.starred = false;
          task.assignee = null;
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
          };
          updateTaskStmt.run(hlc, JSON.stringify(task), task.id);
          scrubbedTasks += 1;
        }
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return { deletedSnapshots, scrubbedTasks, purgedTombstones };
  }

  close(): void {
    this.db.close();
  }
}
