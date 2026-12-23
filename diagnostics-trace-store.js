import './diagnostics-trace-schema.js';

const { TRACE_SCHEMA, gap, addGap, validId } = globalThis.DiagnosticsTraceSchema;
const DB_NAME = 'falamermo-development-trace-v1';
const VERSION = 1;
const STORES = ['meta', 'scopes', 'tasks', 'sources', 'segments', 'events', 'blobs', 'receipts', 'gaps', 'pins'];
const TASK_ROWS = ['sources', 'segments', 'events', 'blobs', 'receipts', 'gaps', 'pins'];
const REF_INDEXES = ['block', 'replica', 'session', 'revision'];
const CONTROL_BYTES = 1024 * 1024;
const SOURCE_COST = 8192;
const encoder = new TextEncoder();

const request = req => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
const failure = code => Object.assign(new Error(code), { code });
const bytes = value => encoder.encode(typeof value === 'string' ? value : JSON.stringify(value)).byteLength;

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

async function digest(data) {
  const raw = typeof data === 'string' ? encoder.encode(data) : data;
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', raw)),
    byte => byte.toString(16).padStart(2, '0')).join('');
}

function recordRange(ranges, start, through = start) {
  const range = [start, through];
  const index = ranges.findIndex(([, end]) => end + 1 >= start);
  if (index < 0) {
    ranges.push(range);
    return;
  }
  let end = index;
  while (end < ranges.length && ranges[end][0] <= range[1] + 1) {
    range[0] = Math.min(range[0], ranges[end][0]);
    range[1] = Math.max(range[1], ranges[end++][1]);
  }
  ranges.splice(index, end - index, range);
}

function addCoverage(source, ranges, from, through = from) {
  recordRange(ranges, from, through);
  if (ranges.length <= 256) return;
  ranges.splice(0, ranges.length - 256);
  source.coverageTruncated = true;
}

const initialState = () => ({ id: 'state', epoch: 0, commitSeq: 0, lastSegment: null, used: 0,
  controls: 0, lastCommitAt: null, gaps: 0, expiredTasks: 0 });

function createStores(db) {
  for (const name of STORES) {
    const store = db.createObjectStore(name, { keyPath: name === 'segments' ? 'commitSeq' : 'id' });
    if (TASK_ROWS.includes(name)) store.createIndex('task', 'taskId');
    if (name === 'tasks' || name === 'scopes') store.createIndex('closedAt', 'closedAt');
    if (name === 'tasks') store.createIndex('scope', 'authorizationId');
    if (name === 'sources') store.createIndex('open', 'open');
    if (name === 'gaps') store.createIndex('source', 'sourceId');
    if (name === 'events') {
      store.createIndex('taskCommit', ['taskId', 'commitSeq']);
      store.createIndex('sourceSequence', ['sourceId', 'sourceSeq']);
      for (const ref of REF_INDEXES) store.createIndex(ref, ['taskId', `refs.${ref}`, 'commitSeq']);
      store.createIndex('cause', 'causes', { multiEntry: true });
    }
  }
}

async function transact(db, stores, mode, work, signal) {
  if (signal?.aborted) throw failure('REVOKED');
  let tx;
  // Retry only the transaction constructor, before any request or callback ran.
  try {
    tx = mode === 'readwrite' ? db.transaction(stores, mode, { durability: 'strict' }) : db.transaction(stores, mode);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    tx = db.transaction(stores, mode);
  }
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || failure('ABORTED'));
  });
  void done.catch(() => {});
  const table = name => tx.objectStore(name);
  const cancel = () => { try { tx.abort(); } catch { /* Already committed or aborted. */ } };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    const value = await work(table);
    await done;
    return value;
  } catch (error) {
    try { tx.abort(); } catch { /* Transaction already ended. */ }
    await done.catch(() => {});
    if (signal?.aborted) throw failure('REVOKED');
    throw error;
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
}

function each(cursorRequest, visit) {
  return new Promise((resolve, reject) => {
    cursorRequest.onerror = () => reject(cursorRequest.error);
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (!cursor) return resolve();
      Promise.resolve().then(() => visit(cursor)).then(advance => {
        if (advance === false) resolve();
        else cursor.continue();
      }).catch(reject);
    };
  });
}

export function createTraceStore({ onBlocked = () => {} } = {}) {
  let connection = null;
  let opening = null;
  let epoch = null;
  let deleting = null;
  let receiveSeq = 0;
  let validatedEpoch = null;

  function disconnect(db) {
    db.close();
    if (connection === db) {
      connection = null;
      epoch = null;
      validatedEpoch = null;
    }
  }

  function open() {
    if (deleting) return Promise.reject(failure('DELETING'));
    if (connection) return Promise.resolve(connection);
    if (opening) return opening;
    const operation = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, VERSION);
      let blocked = false;
      req.onupgradeneeded = event => {
        if (event.oldVersion === 0) createStores(req.result);
      };
      req.onblocked = () => { blocked = true; onBlocked(true); reject(failure('BLOCKED')); };
      req.onerror = () => { if (blocked) opening = null; onBlocked(false); reject(req.error); };
      req.onsuccess = () => {
        const db = req.result;
        onBlocked(false);
        if (blocked || deleting) {
          if (blocked) opening = null;
          db.close();
          if (deleting) reject(failure('DELETING'));
          return;
        }
        db.onversionchange = () => disconnect(db);
        db.onclose = () => disconnect(db);
        connection = db;
        resolve(db);
      };
    });
    opening = operation;
    const clear = error => {
      if (opening === operation && error?.code !== 'BLOCKED') opening = null;
    };
    void operation.then(() => clear(), clear);
    return operation;
  }

  async function writer() {
    const db = await open();
    if (epoch !== null) return { db, epoch };
    const acquired = await transact(db, ['meta'], 'readwrite', async table => {
      const store = table('meta');
      const state = await request(store.get('state')) || initialState();
      if (state.epoch >= Number.MAX_SAFE_INTEGER) throw failure('FENCED');
      state.epoch++;
      await request(store.put(state));
      return state.epoch;
    });
    if (db !== connection) throw failure('FENCED');
    epoch = acquired;
    receiveSeq = 0;
    return { db, epoch: acquired };
  }

  async function write(work, signal) {
    const owner = await writer();
    return transact(owner.db, STORES, 'readwrite', async table => {
      const state = await request(table('meta').get('state'));
      if (state?.epoch !== owner.epoch) {
        if (connection === owner.db) disconnect(owner.db);
        throw failure('FENCED');
      }
      const value = await work(table, state);
      await request(table('meta').put(state));
      return value;
    }, signal);
  }

  async function append(batch, identity, limits, permitted, signal) {
    const owner = await writer();
    const receivedWallMs = batch.receivedWallMs;
    const order = ++receiveSeq;
    const hashes = await Promise.all(batch.events.map(event => digest(canonical(event))));
    const preparedBlobs = await Promise.all(batch.blobs.map(async blob => ({
      ...blob, hash: await digest(blob.data), key: [identity.taskId, blob.id]
    })));
    const batchHash = await digest(canonical({
      identity, hashes, receivedIndices: batch.receivedIndices, rejected: batch.rejected,
      blobs: preparedBlobs.map(({ id, hash }) => ({ id, hash }))
    }));
    return write(async (table, state) => {
      if (state.epoch !== owner.epoch || !permitted()) throw failure('REVOKED');
      const key = [identity.sourceId, batch.id];
      const old = await request(table('receipts').get(key));
      if (old?.digest === batchHash) return { receipt: old.receipt, replayed: true };
      const authorization = await request(table('scopes').get(identity.authorizationId));
      if (!authorization || authorization.closedAt) throw failure('REVOKED');
      const task = await request(table('tasks').get(identity.taskId));
      const source = await request(table('sources').get(identity.sourceId));
      if (!task || task.closedAt || !source || source.closed || source.authorizationId !== identity.authorizationId
        || source.taskId !== identity.taskId || source.contextId !== identity.contextId) throw failure('REVOKED');
      if (old) {
        for (const item of batch.events) await putGap(table, state, source, gap('conflict', item.sourceSeq));
        await request(table('sources').put(source));
        state.commitSeq++;
        return { receipt: { error: 'CONFLICT', commitSeq: state.commitSeq }, replayed: false };
      }
      const accepted = [], duplicate = [], rejected = [...batch.rejected], records = [];
      const needed = new Map();
      let eventBytes = 0;
      const commitSeq = state.commitSeq + 1;
      for (const [index, event] of batch.events.entries()) {
        const prior = await request(table('events').get(event.eventId));
        if (prior) {
          if (prior.hash === hashes[index]) recordRange(duplicate, event.sourceSeq);
          else addGap(rejected, gap('conflict', event.sourceSeq));
          continue;
        }
        if (event.blob) {
          const candidate = preparedBlobs.find(blob => blob.id === event.blob.id);
          const stored = await request(table('blobs').get([task.id, event.blob.id]));
          if (candidate && stored && candidate.hash !== stored.hash) {
            addGap(rejected, gap('conflict', event.sourceSeq));
            continue;
          }
          const length = stored?.size ?? candidate?.data.byteLength ?? 0;
          if (!length || event.blob.offset + event.blob.length > length) {
            addGap(rejected, gap('blob-unavailable', event.sourceSeq));
            continue;
          }
          if (!needed.has(event.blob.id)) needed.set(event.blob.id, { stored, candidate, format: event.data });
        }
        const record = { ...event, writerEpoch: owner.epoch, receiveSeq: order, receiveIndex: batch.receivedIndices[index], receivedWallMs, commitSeq };
        const pointer = { id: event.eventId, taskId: task.id, sourceId: event.sourceId, sourceSeq: event.sourceSeq, commitSeq, position: records.length, type: event.type,
          refs: event.refs, causes: event.causedBy?.map(cause => [task.id, cause.eventId, commitSeq]), hash: hashes[index] };
        await request(table('events').add(pointer));
        records.push(record);
        eventBytes += bytes(record) + bytes(pointer) + 160;
        recordRange(accepted, event.sourceSeq);
        addCoverage(source, source.confirmed, event.sourceSeq);
      }
      const receipt = { batchId: batch.id, batchDigest: batchHash, commitSeq, writerEpoch: owner.epoch,
        committedAt: Date.now(), accepted, duplicate, rejected, segmentDigest: null };
      let volume = eventBytes + bytes(receipt) + 512;
      const blobRefs = [];
      for (const { stored, candidate, format } of needed.values()) {
        const hash = stored?.hash ?? candidate.hash;
        const id = stored?.id[1] ?? candidate.id;
        blobRefs.push({ id, hash });
        if (!stored) {
          volume += candidate.data.byteLength + 256;
          await request(table('blobs').add({ id: candidate.key, taskId: task.id, hash,
            size: candidate.data.byteLength, encoding: format?.sampleFormat === 'f32le' ? 'pcm_f32le' : 'pcm_s16le',
            channels: format?.channels ?? 1, rateHz: format?.rateHz ?? 16000, commitSeq, data: new Blob([candidate.data]) }));
        }
      }
      if (volume > limits.task - task.bytes) throw failure('TASK_CAPACITY');
      if (volume > Math.min(limits.total - state.used, limits.available)) throw failure('CAPACITY');
      if (!permitted()) throw failure('REVOKED');
      if (records.length) {
        // During the transaction, keep execution in IDB requests and microtasks.
        const serialized = canonical({ schema: TRACE_SCHEMA, taskId: task.id, records, blobRefs, receiptId: key });
        receipt.segmentDigest = await hashInTransaction(table('meta'), serialized);
        if (!permitted()) throw failure('REVOKED');
        await request(table('segments').add({ commitSeq, taskId: task.id, schema: TRACE_SCHEMA,
          records, blobRefs, receiptId: key, hash: receipt.segmentDigest }));
        state.lastSegment = commitSeq;
      }
      for (const missing of rejected) await putGap(table, state, source, missing);
      source.lastCommit = commitSeq;
      source.lastReserved = Math.max(source.lastReserved, ...batch.events.map(event => event.sourceSeq),
        ...rejected.map(item => item.through || 0));
      await request(table('sources').put(source));
      await request(table('receipts').add({ id: key, taskId: task.id, digest: batchHash, receipt }));
      task.bytes += volume;
      await request(table('tasks').put(task));
      state.used += volume;
      state.commitSeq = commitSeq;
      state.lastCommitAt = receipt.committedAt;
      if (!permitted()) throw failure('REVOKED');
      return { receipt, replayed: false };
    }, signal);
  }

  async function putGap(table, state, source, item) {
    if (!item) return;
    const id = [source.id, item.reason, item.from ?? 0, item.through ?? 0];
    if (item.from !== null && item.through !== null && source.reported) {
      addCoverage(source, source.reported, item.from, item.through);
    }
    if (await request(table('gaps').get(id))) return;
    const cost = 384;
    if (state.controls + cost > CONTROL_BYTES) {
      state.unrecordedGaps = true;
      return;
    }
    await request(table('gaps').add({ id, taskId: source.taskId, sourceId: source.id,
      commitSeq: state.commitSeq + 1, ...item, ...(item.reason === 'schema-rejected' ? { code: 'SCHEMA_REJECTED' } : {}) }));
    state.controls += cost;
    state.gaps++;
  }

  async function sourceControl(sourceId, update) {
    return write(async (table, state) => {
      const source = await request(table('sources').get(sourceId));
      if (!source || source.closed) return false;
      const last = update.lastReserved ?? source.lastReserved;
      source.lastReserved = Math.max(source.lastReserved, last);
      source.heartbeatAt = Date.now();
      source.pending = update.pending ?? 0;
      for (const item of update.gaps || []) await putGap(table, state, source, item);
      if (update.close) {
        const sealed = update.clean === true && last >= source.lastReserved;
        let from = 1;
        const covered = source.confirmed.map(range => [...range]);
        for (const [start, end] of source.reported) recordRange(covered, start, end);
        if (source.coverageTruncated) await putGap(table, state, source, gap(update.close, null, null));
        else for (const [start, end] of covered) {
          if (from < start) await putGap(table, state, source, gap(update.close, from, start - 1));
          from = end + 1;
        }
        if (from <= source.lastReserved && !source.coverageTruncated) {
          await putGap(table, state, source, gap(update.close, from, source.lastReserved));
        }
        if (!sealed) await putGap(table, state, source,
          gap(update.close, source.lastReserved + 1, null) || gap(update.close, null, null));
        source.closeProof = { sealed, through: source.lastReserved, at: source.heartbeatAt };
        source.closed = true;
        source.open = 0;
      }
      await request(table('sources').put(source));
      state.commitSeq++;
      return update.close ? source.closeProof : true;
    });
  }

  async function recover(liveSourceIds, liveTaskIds, liveScopeId = null) {
    const owner = await writer();
    if (validatedEpoch === owner.epoch) return;
    const snapshot = await transact(owner.db, ['meta', 'segments', 'blobs', 'receipts', 'events'], 'readonly', async table => {
      const state = await request(table('meta').get('state'));
      if (state.lastSegment === null) return null;
      const segment = await request(table('segments').get(state.lastSegment));
      if (!segment) return { missing: state.lastSegment };
      const [refs, receipt, pointers] = await Promise.all([
        Promise.all(segment.blobRefs.map(ref => request(table('blobs').get([segment.taskId, ref.id])))),
        request(table('receipts').get(segment.receiptId)),
        Promise.all(segment.records.map(event => request(table('events').get(event.eventId))))
      ]);
      return { segment, refs, receipt, pointers };
    });
    let corrupt = Boolean(snapshot?.missing);
    if (snapshot?.segment) {
      const { schema, taskId, records, blobRefs, hash, receiptId, commitSeq } = snapshot.segment;
      const actual = await digest(canonical({ schema, taskId, records, blobRefs, receiptId }));
      corrupt = actual !== hash || snapshot.receipt?.receipt?.segmentDigest !== hash
        || snapshot.receipt?.receipt?.commitSeq !== commitSeq || snapshot.pointers.some((pointer, position) =>
          pointer?.commitSeq !== commitSeq || pointer?.position !== position || pointer?.taskId !== taskId);
      for (const [i, blob] of snapshot.refs.entries()) {
        if (!blob || blob.hash !== blobRefs[i].hash || await digest(await blob.data.arrayBuffer()) !== blob.hash) corrupt = true;
      }
    }
    await write(async (table, state) => {
      if (corrupt) {
        state.corrupt = true;
        if (snapshot.segment) {
          await request(table('segments').put({ ...snapshot.segment, quarantined: true }));
          for (const event of snapshot.segment.records) await putGap(table, state,
            { id: event.sourceId, taskId: event.taskId }, gap('corrupt', event.sourceSeq));
        }
        state.commitSeq++;
      }
    });
    const sources = await transact(owner.db, ['sources'], 'readonly', table => request(table('sources').index('open').getAll(1)));
    for (const source of sources) {
      if (!source.closed && !liveSourceIds.has(source.id)) await sourceControl(source.id, { close: 'context-lost' });
    }
    await write(async table => {
      await each(table('scopes').openCursor(), async cursor => {
        if (!cursor.value.closedAt && cursor.primaryKey !== liveScopeId) {
          await request(cursor.update({ ...cursor.value, closedAt: Date.now() }));
        }
      });
      await each(table('tasks').openCursor(), async cursor => {
        if (!cursor.value.closedAt && !liveTaskIds.has(cursor.primaryKey)) {
          await request(cursor.update({ ...cursor.value, closedAt: Date.now() }));
        }
      });
    });
    validatedEpoch = owner.epoch;
  }

  async function register(identity, partial, limits) {
    return write(async (table, state) => {
      const old = await request(table('sources').get(identity.sourceId));
      if (old) {
        if (old.closed || Object.keys(identity).some(key => identity[key] !== old[key])) throw failure('REVOKED');
        return old;
      }
      const authorization = await request(table('scopes').get(identity.authorizationId));
      if (!authorization || authorization.closedAt) throw failure('REVOKED');
      const task = await request(table('tasks').get(identity.taskId)) ||
        { id: identity.taskId, authorizationId: identity.authorizationId, kind: identity.kind, bytes: 0, openedAt: Date.now() };
      if (task.closedAt || task.authorizationId !== identity.authorizationId) throw failure('REVOKED');
      if (SOURCE_COST > Math.min(limits.available, limits.total - state.used, limits.task - task.bytes)) throw failure('CAPACITY');
      task.bytes += SOURCE_COST;
      state.used += SOURCE_COST;
      await request(table('tasks').put(task));
      const source = { id: identity.sourceId, ...identity, open: 1, confirmed: [], reported: [], firstObservableSeq: 1,
        lastReserved: 0, heartbeatAt: Date.now(), partial };
      await request(table('sources').add(source));
      if (partial) await putGap(table, state, source, gap('outside-scope', null, null));
      state.commitSeq++;
      return source;
    });
  }

  async function expire(cutoff) {
    return write(async (table, state) => {
      await each(table('tasks').index('closedAt').openCursor(IDBKeyRange.upperBound(cutoff)), async cursor => {
        const task = cursor.value;
        const pins = await request(table('pins').index('task').getAll(task.id));
        if (pins.some(pin => pin.expires > Date.now())) return;
        for (const name of TASK_ROWS) {
          await each(table(name).index('task').openCursor(task.id), async row => {
            if (name === 'gaps') state.controls = Math.max(0, state.controls - 384);
            if (name === 'segments' && row.primaryKey === state.lastSegment) state.lastSegment = null;
            await request(row.delete());
          });
        }
        await request(cursor.delete());
        state.expiredTasks++;
        state.used = Math.max(0, state.used - task.bytes);
      });
      await each(table('scopes').index('closedAt').openCursor(IDBKeyRange.upperBound(cutoff)), async cursor => {
        if (!await request(table('tasks').index('scope').count(cursor.primaryKey))) await request(cursor.delete());
      });
      if (state.lastSegment === null) {
        const latest = await request(table('segments').openKeyCursor(null, 'prev'));
        state.lastSegment = latest?.primaryKey ?? null;
      }
      return state;
    });
  }

  async function query({ taskId, index = 'task', value = taskId, fence, after = 0, limit = 64 } = {}) {
    if (!validId(taskId) || !['task', 'cause', ...REF_INDEXES].includes(index)
      || !Number.isSafeInteger(after) || after < 0) throw failure('BAD_QUERY');
    const db = await open();
    return transact(db, ['meta', 'events', 'segments'], 'readonly', async table => {
      const state = await request(table('meta').get('state')) || initialState();
      const commitFence = Number.isSafeInteger(fence) && fence >= 0 ? Math.min(state.commitSeq, fence) : state.commitSeq;
      if (after >= commitFence) return { commitFence, nextAfter: commitFence, events: [] };
      const rows = [];
      const max = Math.min(128, Math.max(1, Number.isSafeInteger(limit) ? limit : 64));
      const prefix = index === 'task' ? [taskId] : [taskId, value];
      if (index !== 'task' && typeof value !== 'string') throw failure('BAD_QUERY');
      const range = IDBKeyRange.bound([...prefix, after + 1], [...prefix, commitFence]);
      let segment, lastCommit, stopped = false;
      await each(table('events').index(index === 'task' ? 'taskCommit' : index).openCursor(range), async cursor => {
        const pointer = cursor.value;
        if (rows.length >= max && pointer.commitSeq !== lastCommit) {
          stopped = true;
          return false;
        }
        if (pointer.commitSeq !== lastCommit) {
          segment = await request(table('segments').get(pointer.commitSeq));
          lastCommit = pointer.commitSeq;
        }
        if (!segment?.quarantined && segment?.records[pointer.position]) rows.push(segment.records[pointer.position]);
      });
      rows.sort((a, b) => a.commitSeq - b.commitSeq || a.receiveIndex - b.receiveIndex);
      return { commitFence, nextAfter: stopped ? lastCommit : commitFence, events: rows };
    });
  }

  async function readIndex(name, taskId, after, max, fence) {
    if (!validId(taskId)) throw failure('BAD_QUERY');
    const db = await open();
    const stores = name === 'gaps' ? [name, 'meta', 'events', 'segments'] : [name, 'meta'];
    return transact(db, stores, 'readonly', async table => {
      const state = await request(table('meta').get('state')) || initialState();
      const commitFence = Number.isSafeInteger(fence) && fence >= 0 ? Math.min(state.commitSeq, fence) : state.commitSeq;
      const results = [];
      let nextAfter = null;
      await each(table(name).index('task').openCursor(taskId), async cursor => {
        if (after !== undefined && after !== null && indexedDB.cmp(cursor.primaryKey, after) <= 0) return;
        if ((cursor.value.commitSeq ?? cursor.value.receipt?.commitSeq ?? 0) > commitFence) return;
        const row = cursor.value;
        if (name === 'gaps' && row.from !== null && row.reason !== 'corrupt') {
          const confirmed = [];
          let scanned = 0;
          const range = IDBKeyRange.bound([row.sourceId, row.from], [row.sourceId, row.through ?? Number.MAX_SAFE_INTEGER]);
          await each(table('events').index('sourceSequence').openCursor(range), async hit => {
            if (++scanned > 128) return false;
            if (hit.value.commitSeq > commitFence) return;
            const segment = await request(table('segments').get(hit.value.commitSeq));
            if (segment && !segment.quarantined) recordRange(confirmed, hit.value.sourceSeq);
          });
          results.push({ ...row, confirmedThroughFence: confirmed, reconciliationPartial: scanned > 128 });
        } else results.push(row);
        if (results.length >= Math.min(128, Math.max(1, Number.isSafeInteger(max) ? max : 64))) {
          nextAfter = cursor.primaryKey;
          return false;
        }
      });
      return { commitFence, nextAfter, rows: results };
    });
  }

  function erase() {
    if (deleting) return deleting;
    if (connection) disconnect(connection);
    deleting = new Promise((resolve, reject) => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onblocked = () => onBlocked(true);
      req.onsuccess = () => { onBlocked(false); resolve(); };
      req.onerror = () => { onBlocked(false); reject(req.error); };
    }).finally(() => { deleting = null; });
    return deleting;
  }

  return Object.freeze({
    append, register, sourceControl, recover, expire, query, erase,
    async exists() {
      if (connection || opening) return true;
      if (typeof indexedDB.databases !== 'function') return false;
      return (await indexedDB.databases()).some(db => db.name === DB_NAME);
    },
    async openScope({ id, mode, types, started, expires }) {
      return write(table => request(table('scopes').add({ id, mode, types, started, expires })));
    },
    async closeScope(id) {
      return write(async table => {
        const value = await request(table('scopes').get(id));
        if (value && !value.closedAt) await request(table('scopes').put({ ...value, closedAt: Date.now() }));
      });
    },
    async listTasks(after,scopeId) {
      const db=await open();
      return transact(db,['tasks','scopes'],'readonly',async table=>{
        const entries=[];
        const filtered=validId(scopeId);
        const range=filtered?IDBKeyRange.only(scopeId):validId(after)?IDBKeyRange.lowerBound(after,true):null;
        const index=filtered?table('tasks').index('scope'):table('tasks');
        await each(index.openCursor(range),async cursor=>{
          if(filtered&&validId(after)&&indexedDB.cmp(cursor.primaryKey,after)<=0)return;
          const {id,authorizationId,kind,openedAt,closedAt,bytes}=cursor.value;
          const scope=await request(table('scopes').get(authorizationId));
          entries.push({id,authorizationId,kind,openedAt,closedAt,bytes,scopeMode:scope?.mode});
          if(entries.length>=64)return false;
        });
        return {entries,after:entries.length===64?entries.at(-1).id:null};
      });
    },
    async readContext(taskId,index,value,fence) {
      if(!validId(taskId)||!validId(value)||!['block','session'].includes(index)||fence<1)return [];
      const wanted=index==='block'?new Set(['replica.decision','merge.state']):new Set(['session.setup']);
      const db=await open();
      return transact(db,['events','segments'],'readonly',async table=>{
        const rows=[],range=IDBKeyRange.bound([taskId,value,1],[taskId,value,fence]);
        await each(table('events').index(index).openCursor(range,index==='block'?'prev':'next'),async cursor=>{
          const pointer=cursor.value;
          if(!wanted.has(pointer.type))return;
          const segment=await request(table('segments').get(pointer.commitSeq));
          if(segment&&!segment.quarantined&&segment.records[pointer.position])rows.push(segment.records[pointer.position]);
          if(rows.length>=8)return false;
        });
        return rows;
      });
    },
    async readEvent(taskId,eventId,fence) {
      if(!validId(taskId)||typeof eventId!=='string'||!/^[0-9a-f]{32}:[0-9]{1,16}$/.test(eventId))return null;
      const db=await open();
      return transact(db,['events','segments'],'readonly',async table=>{
        const hit=await request(table('events').get(eventId));
        if(!hit||hit.taskId!==taskId||hit.commitSeq>fence)return null;
        const segment=await request(table('segments').get(hit.commitSeq));
        return segment&&!segment.quarantined?segment.records[hit.position]??null:null;
      });
    },
    readGaps: (task, after, limit, fence) => readIndex('gaps', task, after, limit, fence),
    readReceipts: (task, after, limit, fence) => readIndex('receipts', task, after, limit, fence),
    async readSources(taskId, maximum) {
      if (!validId(taskId)) throw failure('BAD_QUERY');
      const db = await open();
      return transact(db, ['sources'], 'readonly', table => request(table('sources').index('task').getAll(taskId,maximum)));
    },
    async readBlob(taskId, id, fence = Number.MAX_SAFE_INTEGER) {
      if (!validId(taskId) || !validId(id)) throw failure('BAD_QUERY');
      const db = await open();
      const blob = await transact(db, ['blobs'], 'readonly', table => request(table('blobs').get([taskId, id])));
      if (!blob || (blob.commitSeq ?? 0) > fence) return null;
      if (blob.size !== blob.data.size || await digest(await blob.data.arrayBuffer()) !== blob.hash) throw failure('INTEGRITY');
      return blob;
    },
    async closeTask(taskId) {
      return write(async table => {
        const task = await request(table('tasks').get(taskId));
        if (task && !task.closedAt) await request(table('tasks').put({ ...task, closedAt: Date.now() }));
      });
    },
    async status() {
      const db = await open();
      return transact(db, ['meta'], 'readonly', async table => await request(table('meta').get('state')) || initialState());
    },
    async pin(taskId, id, expires) {
      if (!validId(taskId) || !validId(id) || !Number.isSafeInteger(expires)
        || expires <= Date.now() || expires > Date.now() + 30 * 60_000) throw failure('BAD_PIN');
      return write(async table => {
        if (!await request(table('tasks').get(taskId))) throw failure('BAD_PIN');
        await request(table('pins').put({ id: [taskId, id], taskId, expires }));
      });
    },
    async unpin(taskId, id) {
      return write(table => request(table('pins').delete([taskId, id])));
    }
  });
}

// The digest depends on writer-assigned fields. Keep only this transaction alive
// until the bounded digest settles, using requests in its own store.
function hashInTransaction(store, serialized) {
  return new Promise((resolve, reject) => {
    let result, error, done = false;
    void digest(serialized).then(hash => { result = hash; done = true; }, reason => { error = reason; done = true; });
    function step() {
      const ping = store.get('state');
      ping.onerror = () => reject(ping.error);
      ping.onsuccess = () => {
        if (!done) step();
        else if (error) reject(error);
        else resolve(result);
      };
    }
    step();
  });
}
