import { getSessionUserId } from './offline-session';
import { fetchWithTimeout } from './request';
const QUEUE_KEY = 'sowa_offline_queue';
const OFFLINE_STUDENTS_KEY = 'sowa_offline_students';

export interface QueuedOperation {
  id: string;
  url: string;
  method: string;
  body: unknown;
  timestamp: number;
  retryCount: number;
  periodLocked?: boolean;
  ownerId?: string | null;
  type: string;
}

export interface OfflineStudent {
  offlineId: string;
  firstName: string;
  lastName: string;
  middleName?: string;
  email?: string;
  classId: string;
  schoolId?: string;
  dateOfBirth?: string;
  parentWhatsapp?: string;
  address?: string;
  createdAt: number;
  queueOperationId: string;
  ownerId?: string | null;
}

export interface OpResult {
  clientRequestId?: string;
  type: string;
  url: string;
  queueOperationId?: string;
  body?: unknown;
}

export interface SyncStatus {
  syncing: boolean;
  pendingCount: number;
  justSynced: boolean;
  studentsChanged?: boolean;
  succeededCount?: number;
  failedCount?: number;
  droppedCount?: number;
  stillPendingFailures?: number;
  networkFailures?: number;
  authenticationRequired?: boolean;
  periodLockedCount?: number;
  // Per-operation outcomes so UIs can correlate optimistic rows by clientRequestId
  succeededOps?: OpResult[];
  droppedOps?: OpResult[];   // permanently failed (retry budget exhausted)
  retryingOps?: OpResult[];  // server-failure but will retry
}

function extractClientRequestId(body: unknown): string | undefined {
  if (body && typeof body === 'object' && 'clientRequestId' in (body as any)) {
    const v = (body as any).clientRequestId;
    return typeof v === 'string' ? v : undefined;
  }
  return undefined;
}

function opToResult(op: QueuedOperation, includeBody = false): OpResult {
  return {
    clientRequestId: extractClientRequestId(op.body),
    type: op.type,
    url: op.url,
    queueOperationId: op.id,
    ...(includeBody ? { body: op.body } : {}),
  };
}

type SyncListener = (status: SyncStatus) => void;

const listeners: SyncListener[] = [];
let isSyncing = false;

export function addSyncListener(fn: SyncListener) {
  listeners.push(fn);
  return () => {
    const idx = listeners.indexOf(fn);
    if (idx > -1) listeners.splice(idx, 1);
  };
}

function notify(status: SyncStatus) {
  listeners.forEach(fn => { try { fn(status); } catch (error) { console.warn("Sync listener failed", error); } });
}

function getQueue(): QueuedOperation[] {
  try {
    const stored = localStorage.getItem(QUEUE_KEY);
    return stored ? JSON.parse(stored) : [];
  } catch {
    return [];
  }
}

function saveQueue(queue: QueuedOperation[]) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {
    throw new Error('Could not save offline work. Device storage may be full; keep this page open and retry.');
  }
}

function generateId(): string {
  return `${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

// UUIDv4-style idempotency key sent to the server with every mutating
// student/payment request. Server uses this to dedupe replays caused by
// slow-network timeouts that triggered the offline queue.
export function generateClientRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof (crypto as any).randomUUID === 'function') {
    return (crypto as any).randomUUID();
  }
  // Fallback: RFC4122 v4 layout, sufficient for idempotency
  const rand = () => Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
  return `${rand()}-${rand().slice(0, 4)}-4${rand().slice(0, 3)}-a${rand().slice(0, 3)}-${rand()}${rand().slice(0, 4)}`;
}

export function getPendingCount(): number {
  return ownedQueue().length;
}

// Set of clientRequestIds currently sitting in the offline queue. Used by the
// payment UI to detect optimistic rows whose submission was interrupted before
// the queue entry was even created (e.g. user reloaded mid 30s timeout).
export function getQueuedClientRequestIds(): Set<string> {
  const ids = new Set<string>();
  for (const op of ownedQueue()) {
    const id = extractClientRequestId(op.body);
    if (id) ids.add(id);
  }
  return ids;
}

export function enqueueOperation(url: string, method: string, body: unknown, type = 'generic'): QueuedOperation {
  return enqueue(url, method, body, type);
}

function enqueue(url: string, method: string, body: unknown, type = 'generic'): QueuedOperation {
  const op: QueuedOperation = {
    id: generateId(),
    url,
    method,
    body,
    timestamp: Date.now(),
    retryCount: 0,
    ownerId: getSessionUserId(),
    type,
  };
  const queue = getQueue();
  const requestId = extractClientRequestId(body);
  const duplicate = requestId && queue.find(row => !row.periodLocked && row.ownerId === op.ownerId && row.url === url && row.method === method && extractClientRequestId(row.body) === requestId);
  if (duplicate) return duplicate;
  queue.push(op);
  saveQueue(queue);
  notify({ syncing: false, pendingCount: ownedQueue().length, justSynced: false });
  return op;
}

// Attribute pre-update work only to the session that was present at startup.
// Unattributable legacy work is retained, never replayed as a different user.
const startupOwner = getSessionUserId();
if (startupOwner) {
  try {
    saveQueue(getQueue().map(op => op.ownerId === undefined ? { ...op, ownerId: startupOwner } : op));
    const students: OfflineStudent[] = JSON.parse(localStorage.getItem(OFFLINE_STUDENTS_KEY) || '[]');
    localStorage.setItem(OFFLINE_STUDENTS_KEY, JSON.stringify(students.map(student => student.ownerId === undefined ? {...student,ownerId:startupOwner} : student)));
  } catch { /* Preserve original local work if storage is full/unavailable. */ }
}
function ownedQueue() {
  const owner = getSessionUserId();
  return owner ? getQueue().filter(op => op.ownerId === owner && !op.periodLocked) : [];
}

type ReplayResult = 'success' | 'period-locked' | 'server-failure' | 'network-failure' | 'authentication-required';
async function replayOperation(op: QueuedOperation, token: string): Promise<ReplayResult> {
  try {
    const res = await fetchWithTimeout(op.url, {
      method: op.method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: op.body ? JSON.stringify(op.body) : undefined, credentials: 'include',
    });
    if (res.status === 403) {
      const reason = await res.json().catch(() => null);
      if (reason?.code === "ACADEMIC_PERIOD_LOCKED") return "period-locked";
    }
    if (res.status === 401 || res.status === 403) return 'authentication-required';
    if (res.status === 503) {
      try { const body = await res.clone().json(); if (body.offline || body.error === 'offline') return 'network-failure'; } catch { /* retry */ }
    }
    // A missing POST endpoint is not proof that the work was saved.
    if (!res.ok && !(res.status === 404 && op.method === 'DELETE')) return 'server-failure';
    if (res.status === 207) {
      const body = await res.json();
      if (body.errors?.length) return 'server-failure';
    }
    return 'success';
  } catch { return 'network-failure'; }
}

const isScore = (op: QueuedOperation) => op.method === 'POST' && op.url === '/api/admin/scores/bulk-update' && Array.isArray((op.body as any)?.scores);
const priority = (op: QueuedOperation) => isScore(op) || /\/api\/payments\//.test(op.url) || op.type.includes('payment') ? 0 : 1;
const scoreKey = (score: any) => JSON.stringify([score.studentId, score.subjectId, score.term, score.session]);

export async function processOfflineQueue(opts: { force?: boolean } = {}): Promise<void> {
  if (isSyncing || (!opts.force && !navigator.onLine) || !getSessionUserId()) return;
  isSyncing = true;
  try {
    // Web Locks serialize replay across tabs. The server also deduplicates
    // payment clientRequestIds and locks score upserts across devices.
    if (navigator.locks) await navigator.locks.request('sowa-offline-replay', { ifAvailable: true }, async lock => { if (lock) await replayOwnedQueue(); });
    else await replayOwnedQueue();
  } finally { isSyncing = false; }
}

async function replayOwnedQueue() {
  const owner = getSessionUserId();
  const token = localStorage.getItem('auth_token');
  if (!owner || !token) return;
  const queue = ownedQueue().sort((a,b) => priority(a)-priority(b) || a.timestamp-b.timestamp);
  if (!queue.length) return;
  notify({ syncing: true, pendingCount: queue.length, justSynced: false });
  const succeededOps: OpResult[] = [], retryingOps: OpResult[] = [];
  let networkFailures = 0, periodLockedCount = 0, authenticationRequired = false, studentsChanged = false;
  try {
    for (let index = 0; index < queue.length; index++) {
      if (getSessionUserId() !== owner || localStorage.getItem('auth_token') !== token) break;
      const group = [queue[index]];
      if (isScore(group[0])) {
        const scores = [...(group[0].body as any).scores];
        const seen = new Set(scores.map(scoreKey));
        while (index+1 < queue.length && isScore(queue[index+1]) && scores.length + (queue[index+1].body as any).scores.length <= 100) {
          const next = queue[index+1];
          // Merge only compatible scopes and disjoint score rows. Repeated
          // edits to one student stay sequential so their order is preserved.
          const scope = (op: QueuedOperation) => JSON.stringify(Array.from(new Set((op.body as any).scores.map((s:any) => JSON.stringify([s.classId,s.subjectId,s.term,s.session])))).sort());
          if (scope(next) !== scope(group[0]) || (next.body as any).scores.some((s:any) => seen.has(scoreKey(s)))) break;
          group.push(next); index++;
          for (const score of (next.body as any).scores) { scores.push(score); seen.add(scoreKey(score)); }
        }
      }
      const request = group.length === 1 ? group[0] : { ...group[0], body: { ...(group[0].body as any), scores: group.flatMap(op => (op.body as any).scores) } };
      const result = await replayOperation(request, token);
      const ids = new Set(group.map(op=>op.id));
      if (result === "period-locked") {
        // Retain the original draft locally, without retrying it under a new period
        // or blocking other classes and payments behind a permanently closed term.
        saveQueue(getQueue().map(op => ids.has(op.id) ? { ...op, periodLocked: true } : op));
        periodLockedCount += group.length;
        continue;
      }
      if (result === 'success') {
        // Merge with the CURRENT queue, preserving work entered during sync.
        saveQueue(getQueue().filter(op=>!ids.has(op.id)));
        for (const op of group) {
          succeededOps.push(opToResult(op));
          if (op.type === 'create-student') { removeOfflineStudentByQueueId(op.id); studentsChanged = true; }
        }
      } else {
        if (result === 'server-failure') {
          saveQueue(getQueue().map(op=>ids.has(op.id) ? {...op,retryCount:op.retryCount+1} : op));
          retryingOps.push(...group.map(op=>opToResult(op)));
          // Never overtake a failed payment, lifecycle operation or repeated
          // score edit. Keep all failed operations for later retry.
          break;
        }
        if (result === 'authentication-required') { authenticationRequired = true; break; }
        networkFailures++; break;
      }
      await new Promise(resolve=>setTimeout(resolve,0)); // yield to typing/rendering
    }
  } finally {
    notify({ syncing:false,pendingCount:ownedQueue().length,justSynced:true,studentsChanged,
      periodLockedCount, succeededCount:succeededOps.length,failedCount:periodLockedCount+retryingOps.length+networkFailures+(authenticationRequired?1:0),
      droppedCount:0,stillPendingFailures:retryingOps.length,networkFailures,authenticationRequired,succeededOps,retryingOps,droppedOps:[] });
  }
}

export async function queuedApiRequest(
  url: string,
  options?: { method?: string; body?: unknown },
  operationType = 'generic'
): Promise<any> {
  const method = options?.method || 'GET';
  const token = localStorage.getItem('auth_token');

  // A payment entered while older payments are retrying joins that same queue;
  // regaining connectivity must not let it overtake the earlier submissions.
  const paymentWrite = method !== 'GET' && (/\/api\/payments\//.test(url) || operationType.includes('payment'));
  if (paymentWrite && ownedQueue().some(op => /\/api\/payments\//.test(op.url) || op.type.includes('payment'))) {
    const op = enqueue(url, method, options?.body, operationType);
    return {queued:true,offline:!navigator.onLine,offlineId:op.id,message:'Saved locally. Payments will sync in order.'};
  }

  const headers: Record<string, string> = {};
  if (options?.body && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) headers['Authorization'] = `Bearer ${token}`;

  // If definitely offline, queue immediately (non-GET only)
  if (!navigator.onLine) {
    if (method !== 'GET') {
      const op = enqueue(url, method, options?.body, operationType);
      return { queued: true, offline: true, offlineId: op.id, message: 'Saved offline. Will sync when connected.' };
    }
    throw new Error('Offline: no cached data available');
  }

  // navigator.onLine can lie (e.g. WiFi with no internet) — add a hard 30-second timeout.
  // Server-side idempotency keys (clientRequestId) prevent duplicates if the request
  // actually completed during the wait, since the queued replay is deduped.
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 30000);

  try {
    const res = await fetchWithTimeout(url, {
      method,
      headers,
      body: options?.body instanceof FormData
        ? options.body
        : options?.body ? JSON.stringify(options.body) : undefined,
      credentials: 'include',
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (res.status === 503 && (await res.clone().json().catch(() => ({}))).offline && method !== 'GET') {
      const op = enqueue(url, method, options?.body, operationType);
      return { queued:true,offline:true,offlineId:op.id };
    }
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`${res.status}: ${text}`);
    }

    return res.json();
  } catch (err: any) {
    clearTimeout(timeoutId);

    // Network error or timeout — treat as offline for mutations
    const isNetworkError = err?.name === 'AbortError' || err?.name === 'TypeError';
    if (isNetworkError && method !== 'GET') {
      const op = enqueue(url, method, options?.body, operationType);
      return { queued: true, offline: false, offlineId: op.id, message: 'Saved offline. Will sync when connected.' };
    }

    throw err;
  }
}

export function getOfflineStudents(): OfflineStudent[] {
  try {
    const stored = localStorage.getItem(OFFLINE_STUDENTS_KEY);
    return stored ? JSON.parse(stored).filter((student: OfflineStudent) => student.ownerId === getSessionUserId()) : [];
  } catch {
    return [];
  }
}

export function saveOfflineStudent(studentData: Record<string, any>, queueOperationId: string): OfflineStudent {
  const student: OfflineStudent = {
    offlineId: `PENDING-${Date.now()}`,
    firstName: studentData.firstName || '',
    lastName: studentData.lastName || '',
    middleName: studentData.middleName,
    email: studentData.email,
    classId: studentData.classId || '',
    schoolId: studentData.schoolId,
    dateOfBirth: studentData.dateOfBirth,
    parentWhatsapp: studentData.parentWhatsapp || studentData.parentWhatsApp,
    address: studentData.address,
    createdAt: Date.now(),
    queueOperationId,
    ownerId: getSessionUserId(),
  };
  const students: OfflineStudent[] = JSON.parse(localStorage.getItem(OFFLINE_STUDENTS_KEY) || "[]");
  students.push(student);
  localStorage.setItem(OFFLINE_STUDENTS_KEY, JSON.stringify(students));
  return student;
}

function removeOfflineStudentByQueueId(queueOperationId: string): void {
  const students = (JSON.parse(localStorage.getItem(OFFLINE_STUDENTS_KEY) || "[]") as OfflineStudent[]).filter(s => s.queueOperationId !== queueOperationId);
  localStorage.setItem(OFFLINE_STUDENTS_KEY, JSON.stringify(students));
}
