import crypto from 'node:crypto';
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadServerConfig, type ServerConfig } from './config.ts';
import { isValidSyncTopic, parseHlc } from '../../packages/core/src/index.ts';
import { SqliteSyncRepository } from './sqlite-repo.ts';
import {
  DeviceLimitReachedError,
  EntitlementRequiredError,
  InMemorySyncRepository,
  SharedListLimitError,
  type EntitlementRecord,
  type SyncRepository,
  type SyncRequest,
} from './sync-engine.ts';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.wav': 'audio/wav',
};

const SECURITY_HEADERS: Record<string, string> = {
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; connect-src 'self' https: http:; img-src 'self' data:; style-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
};

const API_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function prefersEnglishOg(acceptLanguageHeader?: string | string[]): boolean {
  const raw = Array.isArray(acceptLanguageHeader)
    ? acceptLanguageHeader.join(',')
    : (acceptLanguageHeader ?? '').trim();
  if (!raw) return false;
  const parts = raw
    .split(',')
    .map((p) => p.trim().split(';')[0].toLowerCase())
    .filter(Boolean);
  for (const lang of parts) {
    if (lang.startsWith('de')) return false;
    if (lang.startsWith('en') || lang.length >= 2) return true;
  }
  return false;
}

async function renderDynamicIndexHtml(
  rawHtml: string,
  requestUrl: URL,
  config: ServerConfig,
  repo: SyncRepository,
  acceptLanguage?: string | string[],
): Promise<{ html: string; hasSensitiveQuery: boolean }> {
  const joinToken = requestUrl.searchParams.get('join')?.trim() || '';
  const pairKey = requestUrl.searchParams.get('pair')?.trim() || '';
  const keyParam = requestUrl.searchParams.get('key')?.trim() || '';
  const hasSensitiveQuery = Boolean(joinToken || pairKey || keyParam);
  const useEn = prefersEnglishOg(acceptLanguage);

  let title = 'Plinglist · Pling. Done.';
  let description = useEn
    ? 'Pling. Done. – The simple to-do & grocery list that stays. Save locally right away, work offline, and sync via link without an account.'
    : 'Pling. Done. – Die einfache To-Do- & Einkaufsliste, die bleibt. Sofort lokal speichern, offline nutzen und ohne Account per Link synchronisieren.';
  let ogUrl = `${config.publicBaseUrl}/`;
  const ogImage = `${config.publicBaseUrl}/og-image.png`;

  if (joinToken) {
    let listTitle = '';
    try {
      const sharedList = await repo.resolveInviteToken?.(joinToken);
      listTitle = sharedList?.title?.trim() || '';
    } catch {
      listTitle = '';
    }
    title = listTitle
      ? useEn
        ? `Invitation to list "${listTitle}" · Plinglist`
        : `Einladung zur Liste „${listTitle}“ — Plinglist`
      : useEn
        ? 'Shared list · Plinglist'
        : 'Geteilte Liste — Plinglist';
    description = useEn
      ? 'Pling. Done. – Open shared to-do & grocery list directly in Plinglist without an account.'
      : 'Pling. Done. – Gemeinsame To-Do- & Einkaufsliste öffnen (direkt in der Plinglist App oder im Browser, ohne Konto).';
    ogUrl = `${config.publicBaseUrl}/?join=${encodeURIComponent(joinToken)}`;
  } else if (pairKey) {
    title = useEn
      ? 'Pair device with Plinglist · Pling. Done.'
      : 'Gerät mit Plinglist koppeln — Pling. Done.';
    description = useEn
      ? 'Open this link on your phone, tablet, or computer to sync your Plinglist tasks via your private Sync-Key.'
      : 'Öffne diesen Link auf deinem Smartphone, Tablet oder Computer, um deine Plinglist-Aufgaben über deinen privaten Sync-Key zu koppeln.';
    ogUrl = `${config.publicBaseUrl}/?pair=${encodeURIComponent(pairKey)}`;
  }

  const safeTitle = escapeHtml(title);
  const safeDesc = escapeHtml(description);
  const safeUrl = escapeHtml(ogUrl);
  const safeImg = escapeHtml(ogImage);

  let html = rawHtml
    .replace(/<meta\s+name="description"[^>]*>/i, `<meta name="description" content="${safeDesc}" />`)
    .replace(/<meta\s+property="og:title"[^>]*>/i, `<meta property="og:title" content="${safeTitle}" />`)
    .replace(
      /<meta\s+property="og:description"[^>]*>/i,
      `<meta property="og:description" content="${safeDesc}" />`,
    )
    .replace(/<meta\s+property="og:url"[^>]*>/i, `<meta property="og:url" content="${safeUrl}" />`)
    .replace(/<meta\s+property="og:image"[^>]*>/i, `<meta property="og:image" content="${safeImg}" />`)
    .replace(/<meta\s+name="twitter:title"[^>]*>/i, `<meta name="twitter:title" content="${safeTitle}" />`)
    .replace(
      /<meta\s+name="twitter:description"[^>]*>/i,
      `<meta name="twitter:description" content="${safeDesc}" />`,
    )
    .replace(/<meta\s+name="twitter:image"[^>]*>/i, `<meta name="twitter:image" content="${safeImg}" />`);

  if (hasSensitiveQuery) {
    if (/<meta\s+name="robots"[^>]*>/i.test(html)) {
      html = html.replace(
        /<meta\s+name="robots"[^>]*>/i,
        '<meta name="robots" content="noindex, nofollow" />',
      );
    } else {
      html = html.replace('</head>', '    <meta name="robots" content="noindex, nofollow" />\n  </head>');
    }
  }

  return { html, hasSensitiveQuery };
}

function safeDecodeUriComponent(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    ...API_CORS_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function isValidBearerSecret(
  authHeader: string | undefined,
  expectedSecret: string | undefined,
): boolean {
  const expected = expectedSecret?.trim();
  if (!expected || !authHeader) {
    return false;
  }
  const actualBuf = Buffer.from(authHeader, 'utf8');
  const expectedBuf = Buffer.from(`Bearer ${expected}`, 'utf8');
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

class RequestValidationError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 400, code = 'INVALID_SYNC_REQUEST') {
    super(message);
    this.name = 'RequestValidationError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const MAX_HLC_DRIFT_MS = 24 * 60 * 60 * 1000;

function parseAndValidateClientHlc(hlc: string, label: string, maxWallMs: number): void {
  let parsed;
  try {
    parsed = parseHlc(hlc);
  } catch {
    throw new RequestValidationError(`${label} must be a valid HLC timestamp`);
  }
  if (parsed.wallMs > maxWallMs) {
    throw new RequestValidationError(`${label} wall clock exceeds allowed drift`);
  }
}

function validateSyncRequest(raw: unknown): SyncRequest {
  const maxAllowedWallMs = Date.now() + MAX_HLC_DRIFT_MS;
  if (!isPlainObject(raw)) {
    throw new RequestValidationError('Sync request body must be a JSON object');
  }
  if (typeof raw.userId !== 'string' || !raw.userId.trim() || raw.userId.length > 128) {
    throw new RequestValidationError('userId must be a non-empty string');
  }
  if (raw.syncKey !== undefined && (typeof raw.syncKey !== 'string' || raw.syncKey.length > 256)) {
    throw new RequestValidationError('syncKey must be a string');
  }
  if (raw.clientId !== undefined && (typeof raw.clientId !== 'string' || raw.clientId.length > 128)) {
    throw new RequestValidationError('clientId must be a string');
  }
  if (raw.sinceHlc !== undefined && raw.sinceHlc !== null) {
    if (typeof raw.sinceHlc !== 'string') {
      throw new RequestValidationError('sinceHlc must be a string or null');
    }
    try {
      parseHlc(raw.sinceHlc);
    } catch {
      throw new RequestValidationError('sinceHlc must be a valid HLC timestamp');
    }
  }
  if (raw.replaceOldestDevice !== undefined && typeof raw.replaceOldestDevice !== 'boolean') {
    throw new RequestValidationError('replaceOldestDevice must be a boolean');
  }
  if (raw.leaveListIds !== undefined) {
    if (!Array.isArray(raw.leaveListIds) || raw.leaveListIds.length > 500) {
      throw new RequestValidationError('leaveListIds must be an array');
    }
    for (const id of raw.leaveListIds) {
      if (typeof id !== 'string' || id.length > 256) {
        throw new RequestValidationError('leaveListIds elements must be strings');
      }
    }
  }
  if (raw.inviteTokens !== undefined) {
    if (!isPlainObject(raw.inviteTokens)) {
      throw new RequestValidationError('inviteTokens must be an object');
    }
    const entries = Object.entries(raw.inviteTokens);
    if (entries.length > 1000) {
      throw new RequestValidationError('Too many inviteTokens');
    }
    for (const [k, v] of entries) {
      if (typeof k !== 'string' || typeof v !== 'string') {
        throw new RequestValidationError('inviteTokens entries must be strings');
      }
    }
  }
  if (!Array.isArray(raw.listIds) || raw.listIds.length > 1000) {
    throw new RequestValidationError('listIds must be an array');
  }
  for (const id of raw.listIds) {
    if (typeof id !== 'string' || id.length > 256) {
      throw new RequestValidationError('listIds elements must be strings');
    }
  }
  if (raw.clientLists !== undefined) {
    if (!Array.isArray(raw.clientLists) || raw.clientLists.length > 1000) {
      throw new RequestValidationError('clientLists must be an array');
    }
    for (const list of raw.clientLists) {
      if (
        !isPlainObject(list) ||
        typeof list.id !== 'string' ||
        typeof list.hlc !== 'string' ||
        (list.title !== undefined && typeof list.title !== 'string')
      ) {
        throw new RequestValidationError('clientLists entries must have string id, hlc, and title');
      }
      try {
        parseAndValidateClientHlc(list.hlc, 'clientLists hlc', maxAllowedWallMs);
      } catch (err) {
        if (err instanceof RequestValidationError) throw err;
        throw new RequestValidationError('clientLists hlc must be a valid HLC timestamp');
      }
    }
  }
  if (!Array.isArray(raw.clientTasks) || raw.clientTasks.length > 5000) {
    throw new RequestValidationError('clientTasks must be an array');
  }
  for (const task of raw.clientTasks) {
    if (
      !isPlainObject(task) ||
      typeof task.id !== 'string' ||
      typeof task.listId !== 'string' ||
      typeof task.hlc !== 'string' ||
      (task.title !== undefined && typeof task.title !== 'string')
    ) {
      throw new RequestValidationError('clientTasks entries must have string id, listId, hlc, and title');
    }
    try {
      parseAndValidateClientHlc(task.hlc, 'clientTasks hlc', maxAllowedWallMs);
    } catch (err) {
      if (err instanceof RequestValidationError) throw err;
      throw new RequestValidationError('clientTasks hlc must be a valid HLC timestamp');
    }
    if (task.steps !== undefined) {
      if (!Array.isArray(task.steps)) {
        throw new RequestValidationError('clientTasks steps must be an array');
      }
      for (const step of task.steps) {
        if (
          !isPlainObject(step) ||
          typeof step.id !== 'string' ||
          typeof step.title !== 'string' ||
          typeof step.completed !== 'boolean'
        ) {
          throw new RequestValidationError('clientTasks steps entries must have id, title, and completed');
        }
      }
    }
    if (task.fieldHlcs !== undefined) {
      if (!isPlainObject(task.fieldHlcs)) {
        throw new RequestValidationError('clientTasks fieldHlcs must be an object');
      }
      for (const fieldHlc of Object.values(task.fieldHlcs)) {
        if (typeof fieldHlc !== 'string') {
          throw new RequestValidationError('clientTasks fieldHlcs values must be strings');
        }
        try {
          parseAndValidateClientHlc(fieldHlc, 'clientTasks fieldHlcs', maxAllowedWallMs);
        } catch (err) {
          if (err instanceof RequestValidationError) throw err;
          throw new RequestValidationError('clientTasks fieldHlcs entries must be valid HLC timestamps');
        }
      }
    }
  }
  return raw as unknown as SyncRequest;
}

function createFixedWindowRateLimiter(windowMs: number, maxRequests: number) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return (key: string, now = Date.now()): boolean => {
    if (buckets.size > 10_000) {
      for (const [k, entry] of buckets.entries()) {
        if (entry.resetAt <= now) {
          buckets.delete(k);
        }
      }
    }
    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    if (existing.count >= maxRequests) {
      return false;
    }
    existing.count += 1;
    return true;
  };
}

function isTrustedProxyAddress(remoteAddress: string): boolean {
  const ip = remoteAddress.replace(/^::ffff:/, '');
  if (ip === '127.0.0.1' || ip === '::1') return true;
  if (ip.startsWith('10.') || ip.startsWith('192.168.') || ip.startsWith('fc') || ip.startsWith('fd')) {
    return true;
  }
  const m172 = ip.match(/^172\.(\d+)\./);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function getClientIp(req: IncomingMessage, trustProxy: boolean): string {
  const remoteAddress = req.socket.remoteAddress ?? 'unknown';
  const realIp = req.headers['x-real-ip'];
  if (
    (trustProxy || isTrustedProxyAddress(remoteAddress)) &&
    typeof realIp === 'string' &&
    realIp.trim()
  ) {
    return realIp.split(',')[0].trim();
  }
  return remoteAddress;
}

async function readRawBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > 2 * 1024 * 1024) {
      throw new RequestValidationError('PAYLOAD_TOO_LARGE', 413, 'PAYLOAD_TOO_LARGE');
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function readJsonBody<T>(req: IncomingMessage): Promise<T> {
  const raw = await readRawBody(req);
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new RequestValidationError('Invalid JSON body', 400, 'INVALID_JSON');
  }
}

function timingSafeHexEqual(expectedHex: string, actualHex: string): boolean {
  if (!/^[0-9a-f]+$/i.test(expectedHex) || !/^[0-9a-f]+$/i.test(actualHex)) {
    return false;
  }
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), 'utf8');
  const actualBuf = Buffer.from(actualHex.toLowerCase(), 'utf8');
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function verifyStripeSignature(
  header: string | string[] | undefined,
  rawBody: string,
  secret: string,
): boolean {
  if (!secret) return false;
  const rawHeader = Array.isArray(header) ? header[0] : header;
  if (!rawHeader) return false;
  let timestampStr = '';
  const signatures: string[] = [];
  for (const part of rawHeader.split(',')) {
    const [k, v] = part.trim().split('=');
    if (k === 't' && v) timestampStr = v;
    if (k === 'v1' && v) signatures.push(v);
  }
  const ts = Number(timestampStr);
  if (!Number.isFinite(ts) || signatures.length === 0) return false;
  if (Math.abs(Math.floor(Date.now() / 1000) - ts) > 300) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${timestampStr}.${rawBody}`)
    .digest('hex');
  return signatures.some((sig) => timingSafeHexEqual(expected, sig));
}

interface StripeWebhookPayload {
  type?: string;
  userId?: string;
  priceTier?: 'yearly' | 'lifetime';
  periodEndMs?: number | null;
}

interface RevenueCatWebhookPayload {
  type?: string;
  appUserId?: string;
  productId?: string;
  expirationAtMs?: number | null;
}

function normalizeWebhookPayload(
  provider: 'stripe' | 'revenuecat',
  raw: StripeWebhookPayload | RevenueCatWebhookPayload,
): EntitlementRecord {
  if (provider === 'stripe') {
    const event = raw as StripeWebhookPayload;
    const userId = event.userId?.trim();
    if (!userId) {
      throw new Error('Missing userId in Stripe webhook');
    }
    if (event.type === 'customer.subscription.deleted') {
      return { userId, plan: 'free', expiresAtMs: null, source: 'stripe' };
    }
    if (event.type === 'checkout.session.completed') {
      if (event.priceTier === 'lifetime') {
        return { userId, plan: 'pro_lifetime', expiresAtMs: null, source: 'stripe' };
      }
      return {
        userId,
        plan: 'pro_yearly',
        expiresAtMs: event.periodEndMs ?? null,
        source: 'stripe',
      };
    }
    throw new Error(`Unsupported Stripe event type: ${event.type ?? 'unknown'}`);
  }

  const event = raw as RevenueCatWebhookPayload;
  const userId = event.appUserId?.trim();
  if (!userId) {
    throw new Error('Missing appUserId in RevenueCat webhook');
  }
  if (event.type === 'EXPIRATION') {
    return { userId, plan: 'free', expiresAtMs: null, source: 'revenuecat' };
  }
  if (event.type === 'INITIAL_PURCHASE' || event.type === 'RENEWAL') {
    const isLifetime = (event.productId ?? '').toLowerCase().includes('lifetime');
    return {
      userId,
      plan: isLifetime ? 'pro_lifetime' : 'pro_yearly',
      expiresAtMs: isLifetime ? null : (event.expirationAtMs ?? null),
      source: 'revenuecat',
    };
  }
  throw new Error(`Unsupported RevenueCat event type: ${event.type ?? 'unknown'}`);
}

interface SseClient {
  res: ServerResponse;
  topics: string[];
  clientId?: string;
  ip: string;
}

class RealtimeEventHub {
  private readonly clients = new Set<SseClient>();
  private readonly clientsByTopic = new Map<string, Set<SseClient>>();
  private readonly streamsByIp = new Map<string, number>();
  private readonly maxStreamsPerIp: number;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  constructor(maxStreamsPerIp = 24) {
    this.maxStreamsPerIp = maxStreamsPerIp;
  }

  canAccept(ip: string): boolean {
    return (this.streamsByIp.get(ip) ?? 0) < this.maxStreamsPerIp;
  }

  addClient(client: SseClient): () => void {
    this.clients.add(client);
    this.streamsByIp.set(client.ip, (this.streamsByIp.get(client.ip) ?? 0) + 1);
    for (const topic of client.topics) {
      let set = this.clientsByTopic.get(topic);
      if (!set) {
        set = new Set<SseClient>();
        this.clientsByTopic.set(topic, set);
      }
      set.add(client);
    }
    this.ensureHeartbeat();

    let removed = false;
    return () => {
      if (removed) return;
      removed = true;
      this.clients.delete(client);
      const count = (this.streamsByIp.get(client.ip) ?? 1) - 1;
      if (count <= 0) {
        this.streamsByIp.delete(client.ip);
      } else {
        this.streamsByIp.set(client.ip, count);
      }
      for (const topic of client.topics) {
        const set = this.clientsByTopic.get(topic);
        if (!set) continue;
        set.delete(client);
        if (set.size === 0) {
          this.clientsByTopic.delete(topic);
        }
      }
      if (this.clients.size === 0 && this.heartbeatTimer) {
        clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = null;
      }
    };
  }

  publish(topics: string[], originClientId?: string): void {
    if (topics.length === 0 || this.clients.size === 0) return;
    const targets = new Set<SseClient>();
    for (const topic of topics) {
      const subs = this.clientsByTopic.get(topic);
      if (!subs) continue;
      for (const client of subs) {
        if (originClientId && client.clientId === originClientId) continue;
        targets.add(client);
      }
    }
    if (targets.size === 0) return;
    const frame = `event: sync\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`;
    for (const client of targets) {
      if (client.res.writableEnded || client.res.destroyed) continue;
      try {
        client.res.write(frame);
      } catch {
        // Closed socket cleanup is handled by the stream close/error listeners
      }
    }
  }

  closeAll(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const client of Array.from(this.clients)) {
      if (!client.res.writableEnded && !client.res.destroyed) {
        client.res.end();
      }
    }
    this.clients.clear();
    this.clientsByTopic.clear();
    this.streamsByIp.clear();
  }

  private ensureHeartbeat(): void {
    if (this.heartbeatTimer || this.clients.size === 0) return;
    this.heartbeatTimer = setInterval(() => {
      for (const client of this.clients) {
        if (client.res.writableEnded || client.res.destroyed) continue;
        try {
          client.res.write(': ping\n\n');
        } catch {
          // Ignore broken pipe; close listener removes client
        }
      }
    }, 25_000);
    this.heartbeatTimer.unref();
  }
}

export function createServerApp(
  config: ServerConfig = loadServerConfig(),
  repo: SyncRepository = new InMemorySyncRepository(),
  distDir = path.resolve(import.meta.dirname, '..', '..', 'app', 'dist'),
): http.Server {
  const syncRateLimiter = createFixedWindowRateLimiter(60_000, 240);
  const inviteRateLimiter = createFixedWindowRateLimiter(60_000, 60);
  const eventHub = new RealtimeEventHub(24);
  repo.setChangeListener?.(({ topics, originClientId }) => {
    eventHub.publish(topics, originClientId);
  });

  const server = http.createServer(async (req, res) => {
    try {
    const method = req.method ?? 'GET';
    const requestUrl = new URL(req.url ?? '/', 'http://localhost');
    const pathname = requestUrl.pathname;
    const clientIp = getClientIp(req, config.trustProxy);

    if (method === 'OPTIONS' && pathname.startsWith('/api/')) {
      res.writeHead(204, { ...SECURITY_HEADERS, ...API_CORS_HEADERS });
      res.end();
      return;
    }

    if (method === 'GET' && pathname === '/api/health') {
      sendJson(res, 200, {
        status: 'ok',
        service: 'plinglist-app',
        cloudExtensionEnabled: config.cloudExtensionEnabled,
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/v1/events') {
      if (!syncRateLimiter(clientIp) || !eventHub.canAccept(clientIp)) {
        sendJson(res, 429, { error: 'RATE_LIMIT_EXCEEDED' });
        return;
      }
      const rawTopics = requestUrl.searchParams.get('topics')?.trim() ?? '';
      const topics = Array.from(
        new Set(
          rawTopics
            .split(',')
            .map((topic) => topic.trim().toLowerCase())
            .filter(Boolean),
        ),
      );
      if (
        topics.length === 0 ||
        topics.length > 64 ||
        topics.some((topic) => !isValidSyncTopic(topic))
      ) {
        sendJson(res, 400, { error: 'INVALID_EVENTS_REQUEST' });
        return;
      }
      const rawClientId = requestUrl.searchParams.get('client')?.trim() ?? '';
      if (rawClientId.length > 128) {
        sendJson(res, 400, { error: 'INVALID_EVENTS_REQUEST' });
        return;
      }

      const headers: Record<string, string> = {
        ...SECURITY_HEADERS,
        ...API_CORS_HEADERS,
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, no-transform',
        'X-Accel-Buffering': 'no',
      };
      if (req.httpVersionMajor < 2) {
        headers.Connection = 'keep-alive';
      }
      res.writeHead(200, headers);
      res.write('retry: 3000\n: connected\n\n');

      const detach = eventHub.addClient({
        res,
        topics,
        clientId: rawClientId || undefined,
        ip: clientIp,
      });
      req.on('close', detach);
      res.on('close', detach);
      res.on('error', detach);
      return;
    }

    if (method === 'POST' && pathname === '/api/v1/sync') {
      if (!syncRateLimiter(clientIp)) {
        sendJson(res, 429, { error: 'RATE_LIMIT_EXCEEDED' });
        return;
      }
      try {
        const rawBody = await readJsonBody<unknown>(req);
        const body = validateSyncRequest(rawBody);
        const result = await repo.applyAndPullDeltas(body);
        sendJson(res, 200, result);
      } catch (err) {
        if (err instanceof EntitlementRequiredError) {
          sendJson(res, 403, { error: err.code, message: err.message });
          return;
        }
        if (err instanceof DeviceLimitReachedError) {
          sendJson(res, 403, {
            error: err.code,
            message: err.message,
            maxDevices: err.maxDevices,
          });
          return;
        }
        if (err instanceof SharedListLimitError) {
          sendJson(res, 403, {
            error: err.code,
            message: err.message,
            maxOwnedSharedLists: err.maxOwnedSharedLists,
          });
          return;
        }
        if (err instanceof RequestValidationError) {
          sendJson(res, err.statusCode, {
            error: err.code,
            message: err.message,
          });
          return;
        }
        sendJson(res, 500, {
          error: 'INTERNAL_SERVER_ERROR',
          message: err instanceof Error ? err.message : 'Internal server error',
        });
      }
      return;
    }

    if (method === 'DELETE' && pathname === '/api/v1/sync') {
      if (!syncRateLimiter(clientIp)) {
        sendJson(res, 429, { error: 'RATE_LIMIT_EXCEEDED' });
        return;
      }
      try {
        const body = await readJsonBody<unknown>(req);
        if (
          !isPlainObject(body) ||
          (body.userId !== undefined && typeof body.userId !== 'string') ||
          (body.syncKey !== undefined && typeof body.syncKey !== 'string')
        ) {
          sendJson(res, 400, { error: 'INVALID_DELETE_REQUEST' });
          return;
        }
        const callerUserId = typeof body.userId === 'string' ? body.userId.trim() : '';
        const callerKey =
          (typeof body.syncKey === 'string' ? body.syncKey.trim() : '') || callerUserId;
        if (!callerKey) {
          sendJson(res, 400, { error: 'MISSING_WORKSPACE_KEY' });
          return;
        }
        const deletedLists = (await repo.deleteWorkspace?.(callerKey, callerUserId)) ?? 0;
        sendJson(res, 200, { ok: true, deletedLists });
      } catch (err) {
        if (err instanceof RequestValidationError) {
          sendJson(res, err.statusCode, {
            error: err.code,
            message: err.message,
          });
          return;
        }
        sendJson(res, 500, {
          error: 'INTERNAL_SERVER_ERROR',
          message: err instanceof Error ? err.message : 'Internal server error',
        });
      }
      return;
    }

    const webhookMatch = pathname.match(/^\/api\/v1\/cloud\/webhooks\/(stripe|revenuecat)$/);
    if (config.cloudExtensionEnabled && method === 'POST' && webhookMatch) {
      const provider = webhookMatch[1] as 'stripe' | 'revenuecat';
      const rawBody = await readRawBody(req);
      let authorized = isValidBearerSecret(req.headers.authorization, config.cloudWebhookSecret);
      if (provider === 'stripe' && config.stripeWebhookSecret) {
        authorized = verifyStripeSignature(
          req.headers['stripe-signature'],
          rawBody,
          config.stripeWebhookSecret,
        );
      } else if (provider === 'revenuecat' && config.revenuecatWebhookSecret) {
        const rcSigHeader = req.headers['x-revenuecat-signature'];
        const rcSig = Array.isArray(rcSigHeader) ? rcSigHeader[0] : (rcSigHeader ?? '');
        const expectedRc = crypto
          .createHmac('sha256', config.revenuecatWebhookSecret)
          .update(rawBody)
          .digest('hex');
        authorized =
          timingSafeHexEqual(expectedRc, rcSig) ||
          isValidBearerSecret(req.headers.authorization, config.revenuecatWebhookSecret);
      }
      if (!authorized) {
        sendJson(res, 401, { error: 'UNAUTHORIZED_WEBHOOK' });
        return;
      }
      try {
        const body = JSON.parse(rawBody) as StripeWebhookPayload | RevenueCatWebhookPayload;
        const entitlement = normalizeWebhookPayload(provider, body);
        repo.upsertEntitlement?.(entitlement);
        sendJson(res, 200, { ok: true, entitlement });
      } catch (err) {
        sendJson(res, 400, {
          error: 'INVALID_WEBHOOK_PAYLOAD',
          message: err instanceof Error ? err.message : 'Invalid webhook payload',
        });
      }
      return;
    }

    const inviteApiMatch = pathname.match(/^\/api\/v1\/invites\/([^/]+?)(?:\/join)?$/);
    if (inviteApiMatch && (method === 'POST' || method === 'GET')) {
      if (!inviteRateLimiter(clientIp)) {
        sendJson(res, 429, { error: 'RATE_LIMIT_EXCEEDED' });
        return;
      }
      const token = safeDecodeUriComponent(inviteApiMatch[1]);
      if (token === null) {
        sendJson(res, 400, { error: 'INVALID_URI_ENCODING' });
        return;
      }
      const list = await repo.resolveInviteToken?.(token);
      if (!list) {
        sendJson(res, 404, { error: 'INVITE_NOT_FOUND' });
        return;
      }
      sendJson(res, 200, { list, accessRole: list.accessRole ?? 'editor' });
      return;
    }

    if ((method === 'GET' || method === 'POST') && pathname === '/api/v1/snapshots') {
      if (!syncRateLimiter(clientIp)) {
        sendJson(res, 429, { error: 'RATE_LIMIT_EXCEEDED' });
        return;
      }
      const authHeader = req.headers.authorization;
      const bearerKey =
        typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
          ? authHeader.slice(7).trim()
          : '';
      let bodyKey = '';
      if (method === 'POST') {
        const body = await readJsonBody<{ syncKey?: string }>(req);
        bodyKey = typeof body.syncKey === 'string' ? body.syncKey.trim() : '';
      }
      const syncKey =
        bearerKey || bodyKey || requestUrl.searchParams.get('syncKey')?.trim() || '';
      if (!syncKey) {
        sendJson(res, 400, { error: 'MISSING_WORKSPACE_KEY' });
        return;
      }
      if (config.cloudEnforceEntitlements && !repo.hasActiveEntitlement?.(syncKey)) {
        sendJson(res, 403, { error: 'PRO_ENTITLEMENT_REQUIRED' });
        return;
      }
      const snapshots = (await repo.listSnapshots?.(syncKey)) ?? [];
      sendJson(res, 200, { snapshots });
      return;
    }

    const snapshotRestoreMatch = pathname.match(/^\/api\/v1\/snapshots\/([^/]+)\/restore$/);
    if (snapshotRestoreMatch && method === 'POST') {
      if (!syncRateLimiter(clientIp)) {
        sendJson(res, 429, { error: 'RATE_LIMIT_EXCEEDED' });
        return;
      }
      const snapshotId = safeDecodeUriComponent(snapshotRestoreMatch[1]);
      if (snapshotId === null) {
        sendJson(res, 400, { error: 'INVALID_URI_ENCODING' });
        return;
      }
      try {
        const body = await readJsonBody<unknown>(req);
        if (!isPlainObject(body) || typeof body.syncKey !== 'string' || !body.syncKey.trim()) {
          sendJson(res, 400, { error: 'MISSING_WORKSPACE_KEY' });
          return;
        }
        const syncKey = body.syncKey.trim();
        if (config.cloudEnforceEntitlements && !repo.hasActiveEntitlement?.(syncKey)) {
          sendJson(res, 403, { error: 'PRO_ENTITLEMENT_REQUIRED' });
          return;
        }
        const listId = typeof body.listId === 'string' && body.listId.trim() ? body.listId.trim() : undefined;
        const result = await repo.restoreSnapshot?.(syncKey, snapshotId, listId);
        if (!result) {
          sendJson(res, 404, { error: 'SNAPSHOT_NOT_FOUND' });
          return;
        }
        sendJson(res, 200, { ok: true, ...result });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Snapshot restore failed';
        const isNotFound = message.startsWith('Snapshot not found:');
        sendJson(res, isNotFound ? 404 : 500, {
          error: isNotFound ? 'SNAPSHOT_RESTORE_FAILED' : 'INTERNAL_SERVER_ERROR',
          message,
        });
      }
      return;
    }

    const joinPageMatch = pathname.match(/^\/join\/([^/]+)$/);
    if (joinPageMatch && method === 'GET') {
      const token = safeDecodeUriComponent(joinPageMatch[1]);
      if (token === null) {
        sendJson(res, 400, { error: 'INVALID_URI_ENCODING' });
        return;
      }
      res.writeHead(302, {
        ...SECURITY_HEADERS,
        Location: `${config.publicBaseUrl}/?join=${encodeURIComponent(token)}`,
      });
      res.end();
      return;
    }

    if (method === 'GET' && pathname === '/robots.txt') {
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      });
      res.end('User-agent: *\nAllow: /\n');
      return;
    }

    if (method === 'GET' && pathname === '/.well-known/apple-app-site-association') {
      sendJson(res, 200, {
        applinks: {
          details: [
            {
              appIDs: [`${config.appleTeamId}.${config.appBundleId}`],
              components: [
                { '/': '/join/*' },
                { '/': '/', '?': { join: '?*' } },
                { '/': '/', '?': { pair: '?*' } },
              ],
            },
          ],
        },
      });
      return;
    }

    if (method === 'GET' && pathname === '/.well-known/assetlinks.json') {
      sendJson(res, 200, [
        {
          relation: ['delegate_permission/common.handle_all_urls'],
          target: {
            namespace: 'android_app',
            package_name: config.appBundleId,
            sha256_cert_fingerprints: config.androidCertSha256Fingerprints,
          },
        },
      ]);
      return;
    }

    if (method === 'GET' || method === 'HEAD') {
      const normalizedPath = pathname === '/' || pathname === '/index.html' ? '/index.html' : pathname;
      const safeRelPath = path.posix.normalize(normalizedPath).replace(/^\/+/, '');
      const targetFile = path.resolve(distDir, safeRelPath);
      const isInsideDist =
        targetFile === distDir || targetFile.startsWith(`${distDir}${path.sep}`);

      if (
        isInsideDist &&
        fs.existsSync(targetFile) &&
        fs.statSync(targetFile).isFile()
      ) {
        const ext = path.extname(targetFile);
        const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
        if (normalizedPath === '/index.html' && method === 'GET') {
          const rawHtml = fs.readFileSync(targetFile, 'utf8');
          const { html, hasSensitiveQuery } = await renderDynamicIndexHtml(
            rawHtml,
            requestUrl,
            config,
            repo,
            req.headers['accept-language'],
          );
          res.writeHead(200, {
            ...SECURITY_HEADERS,
            'Content-Type': contentType,
            'Cache-Control': hasSensitiveQuery ? 'no-store' : 'no-cache',
            'X-Robots-Tag': hasSensitiveQuery ? 'noindex, nofollow' : 'noindex, follow',
          });
          res.end(html);
          return;
        }
        const isMutableEntry =
          ext === '.html' ||
          ext === '.js' ||
          ext === '.css' ||
          path.basename(targetFile) === 'sw.js' ||
          ext === '.webmanifest';
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'Content-Type': contentType,
          'Cache-Control': isMutableEntry ? 'no-cache' : 'public, max-age=3600',
        });
        if (method === 'HEAD') {
          res.end();
        } else {
          fs.createReadStream(targetFile)
            .on('error', () => {
              if (!res.headersSent) {
                sendJson(res, 500, { error: 'INTERNAL_SERVER_ERROR' });
              } else {
                res.destroy();
              }
            })
            .pipe(res);
        }
        return;
      }

      if (path.extname(pathname) !== '') {
        sendJson(res, 404, { error: 'NOT_FOUND' });
        return;
      }

      const notFoundHtml = [
        '<!doctype html>',
        '<html lang="de">',
        '<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />',
        '<title>404 · Plinglist</title><link rel="icon" type="image/svg+xml" href="/favicon.svg" />',
        '<link rel="stylesheet" href="/styles.css" /></head>',
        '<body><main class="main-view">',
        '<h1>404 · Seite nicht gefunden</h1>',
        '<p class="empty-state">Dieser Pfad existiert auf Plinglist nicht.</p>',
        '<p><a href="/" class="btn-primary btn-compact">Zurück zu Plinglist</a></p>',
        '</main></body></html>',
      ].join('');
      res.writeHead(404, {
        ...SECURITY_HEADERS,
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      if (method === 'HEAD') {
        res.end();
      } else {
        res.end(notFoundHtml);
      }
      return;
    }

    sendJson(res, 404, { error: 'NOT_FOUND' });
    } catch (err) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (err instanceof RequestValidationError) {
        sendJson(res, err.statusCode, { error: err.code, message: err.message });
        return;
      }
      sendJson(res, 500, {
        error: 'INTERNAL_SERVER_ERROR',
        message: err instanceof Error ? err.message : 'Internal server error',
      });
    }
  });

  server.on('close', () => {
    eventHub.closeAll();
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadServerConfig();
  let repo!: SqliteSyncRepository;
  repo = new SqliteSyncRepository(
    config.sqlitePath,
    config.cloudExtensionEnabled && config.cloudEnforceEntitlements
      ? (callerKey) => repo.hasActiveEntitlement(callerKey)
      : undefined,
  );
  const server = createServerApp(config, repo);
  repo.cleanupExpiredData();
  const cleanupTimer = setInterval(() => {
    try {
      repo.cleanupExpiredData();
    } catch (err) {
      console.error('Periodic cleanup failed:', err);
    }
  }, 86_400_000);
  cleanupTimer.unref();

  server.listen(config.port, '0.0.0.0', () => {
    console.log(
      `plinglist-app listening on http://0.0.0.0:${config.port} (sqlite=${config.sqlitePath})`,
    );
  });
  const shutdown = () => {
    clearInterval(cleanupTimer);
    server.close(() => {
      repo.close();
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
