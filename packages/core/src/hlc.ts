import type {
  FieldHlcMap,
  HlcTimestamp,
  MergeableTaskField,
  TaskItem,
  TaskList,
} from './types.ts';

export interface ParsedHlc {
  wallMs: number;
  counter: number;
  nodeId: string;
}

export const MERGEABLE_FIELDS: readonly MergeableTaskField[] = [
  'listId',
  'title',
  'completed',
  'completedAt',
  'starred',
  'myDayDate',
  'dueDate',
  'reminderAt',
  'recurrence',
  'note',
  'steps',
  'assignee',
  'position',
  'deletedAt',
];

export function formatHlc(wallMs: number, counter: number, nodeId: string): HlcTimestamp {
  const paddedWall = Math.max(0, Math.floor(wallMs)).toString().padStart(15, '0');
  const paddedCounter = Math.max(0, Math.floor(counter)).toString().padStart(5, '0');
  return `${paddedWall}:${paddedCounter}:${nodeId}`;
}

export function parseHlc(hlc: HlcTimestamp): ParsedHlc {
  const parts = hlc.split(':');
  if (parts.length < 3) {
    throw new Error(`Invalid HLC timestamp: ${hlc}`);
  }
  const wallMs = Number(parts[0]);
  const counter = Number(parts[1]);
  const nodeId = parts.slice(2).join(':');
  if (!Number.isFinite(wallMs) || !Number.isFinite(counter) || !nodeId) {
    throw new Error(`Invalid HLC timestamp: ${hlc}`);
  }
  return { wallMs, counter, nodeId };
}

export function compareHlc(a: HlcTimestamp, b: HlcTimestamp): number {
  const pa = parseHlc(a);
  const pb = parseHlc(b);
  if (pa.wallMs !== pb.wallMs) return pa.wallMs < pb.wallMs ? -1 : 1;
  if (pa.counter !== pb.counter) return pa.counter < pb.counter ? -1 : 1;
  if (pa.nodeId !== pb.nodeId) return pa.nodeId < pb.nodeId ? -1 : 1;
  return 0;
}

/**
 * Monotonic Hybrid Logical Clock for deterministic offline-first ordering.
 */
export class HlcClock {
  private wallMs = 0;
  private counter = 0;
  private readonly nodeId: string;

  constructor(nodeId: string, initialWallMs = 0, initialCounter = 0) {
    if (!nodeId.trim()) {
      throw new Error('HlcClock requires a non-empty nodeId');
    }
    this.nodeId = nodeId;
    this.wallMs = initialWallMs;
    this.counter = initialCounter;
  }

  now(physicalWallMs = Date.now()): HlcTimestamp {
    if (physicalWallMs > this.wallMs) {
      this.wallMs = physicalWallMs;
      this.counter = 0;
    } else {
      this.counter += 1;
      if (this.counter > 99_999) {
        this.wallMs += 1;
        this.counter = 0;
      }
    }
    return formatHlc(this.wallMs, this.counter, this.nodeId);
  }

  receive(remoteHlc: HlcTimestamp, physicalWallMs = Date.now()): HlcTimestamp {
    const remote = parseHlc(remoteHlc);
    const maxWall = Math.max(this.wallMs, remote.wallMs, physicalWallMs);

    if (maxWall === this.wallMs && maxWall === remote.wallMs) {
      this.counter = Math.max(this.counter, remote.counter) + 1;
    } else if (maxWall === this.wallMs) {
      this.counter += 1;
    } else if (maxWall === remote.wallMs) {
      this.counter = remote.counter + 1;
    } else {
      this.counter = 0;
    }

    if (this.counter > 99_999) {
      this.wallMs = maxWall + 1;
      this.counter = 0;
    } else {
      this.wallMs = maxWall;
    }
    return formatHlc(this.wallMs, this.counter, this.nodeId);
  }
}

function getFieldHlc(task: TaskItem, field: MergeableTaskField): HlcTimestamp {
  return task.fieldHlcs?.[field] ?? task.hlc;
}

/**
 * Field-level Last-Write-Wins merge: concurrent offline edits to distinct fields
 * (e.g. completing a task on Device A while editing its note on Device B) combine cleanly.
 */
export function mergeTaskLww(local: TaskItem, incoming: TaskItem): TaskItem {
  if (local.id !== incoming.id) {
    throw new Error(`Cannot merge tasks with different IDs: ${local.id} vs ${incoming.id}`);
  }

  const mergedFieldHlcs: FieldHlcMap = {};
  const result: TaskItem = {
    ...local,
    steps: local.steps.map((s) => ({ ...s })),
    fieldHlcs: mergedFieldHlcs,
  };

  for (const field of MERGEABLE_FIELDS) {
    const localFieldHlc = getFieldHlc(local, field);
    const incomingFieldHlc = getFieldHlc(incoming, field);
    const winnerIsIncoming = compareHlc(incomingFieldHlc, localFieldHlc) > 0;

    if (winnerIsIncoming) {
      if (field === 'steps') {
        result.steps = incoming.steps.map((s) => ({ ...s }));
      } else {
        (result as unknown as Record<string, unknown>)[field] = incoming[field];
      }
      mergedFieldHlcs[field] = incomingFieldHlc;
    } else {
      mergedFieldHlcs[field] = localFieldHlc;
    }
  }

  result.hlc = compareHlc(incoming.hlc, local.hlc) > 0 ? incoming.hlc : local.hlc;
  result.createdAt = local.createdAt <= incoming.createdAt ? local.createdAt : incoming.createdAt;
  result.updatedAt = local.updatedAt >= incoming.updatedAt ? local.updatedAt : incoming.updatedAt;

  if (local.completionHistory?.length || incoming.completionHistory?.length) {
    const mergedHistory = Array.from(
      new Set([...(local.completionHistory ?? []), ...(incoming.completionHistory ?? [])]),
    )
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort()
      .slice(-6);
    if (mergedHistory.length > 0) {
      result.completionHistory = mergedHistory;
    }
  }

  return result;
}

export function mergeListLww(local: TaskList, incoming: TaskList): TaskList {
  if (local.id !== incoming.id) {
    throw new Error(`Cannot merge lists with different IDs: ${local.id} vs ${incoming.id}`);
  }
  const winner = compareHlc(incoming.hlc, local.hlc) > 0 ? incoming : local;
  const result: TaskList = {
    id: local.id,
    title: winner.title,
    folder: winner.folder ?? null,
    shared: winner.shared,
    inviteToken: winner.inviteToken,
    readonlyInviteToken: winner.readonlyInviteToken ?? null,
    deletedAt: winner.deletedAt,
    hlc: winner.hlc,
    createdAt: local.createdAt <= incoming.createdAt ? local.createdAt : incoming.createdAt,
    updatedAt: local.updatedAt >= incoming.updatedAt ? local.updatedAt : incoming.updatedAt,
  };
  const position = winner.position ?? local.position;
  if (position !== undefined) {
    result.position = position;
  }
  const accessRole = incoming.accessRole ?? local.accessRole;
  if (accessRole !== undefined) {
    result.accessRole = accessRole;
  }
  return result;
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const SHA256_INIT = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);

function rotr32(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

/**
 * Synchronous pure-TS SHA-256 hex digest so topic derivation works identically in
 * Node.js, HTTPS PWAs, plain-HTTP LAN self-hosting, and native Capacitor WebViews.
 */
export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const hash = new Uint32Array(SHA256_INIT);
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = hash[0];
    let b = hash[1];
    let c = hash[2];
    let d = hash[3];
    let e = hash[4];
    let f = hash[5];
    let g = hash[6];
    let h = hash[7];

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    hash[0] = (hash[0] + a) >>> 0;
    hash[1] = (hash[1] + b) >>> 0;
    hash[2] = (hash[2] + c) >>> 0;
    hash[3] = (hash[3] + d) >>> 0;
    hash[4] = (hash[4] + e) >>> 0;
    hash[5] = (hash[5] + f) >>> 0;
    hash[6] = (hash[6] + g) >>> 0;
    hash[7] = (hash[7] + h) >>> 0;
  }

  let out = '';
  for (let i = 0; i < 8; i += 1) {
    out += hash[i].toString(16).padStart(8, '0');
  }
  return out;
}

export type SyncTopicKind = 'ws' | 'inv';

/**
 * Derives a 128-bit one-way SSE wakeup topic from a workspace Sync-Key or share invite token
 * so raw capability secrets never appear in EventSource URLs or reverse-proxy logs.
 */
export function deriveSyncTopic(kind: SyncTopicKind, capabilityKey: string): string {
  const clean = capabilityKey.trim();
  if (!clean) return '';
  return sha256Hex(`plinglist-topic:${kind}:v1:${clean}`).slice(0, 32);
}

export function isValidSyncTopic(topic: string): boolean {
  return /^[0-9a-f]{32}$/.test(topic);
}
