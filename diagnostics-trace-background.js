import './diagnostics-trace-schema.js';
import './diagnostics-trace-producer.js';
import './diagnostics-trace-hooks.js';
import { createTraceStore } from './diagnostics-trace-store.js';

const schema = globalThis.DiagnosticsTraceSchema;
const MiB = 1024 * 1024;
const SOURCE_KEY = 'falamermo.development-trace.session.v1';
const SETTINGS_KEY = 'falamermo.development-trace.settings.v1';
const DELETE_KEY = 'falamermo.development-trace.delete-pending.v1';
const PORT_NAME = 'falamermo-development-trace';
const PREFIX = 'TRACE_DEVELOPMENT_';
const DEFAULTS = { originMiB: 2, originEvents: 1024, writerMiB: 8, writerEvents: 4096,
  totalMiB: 1024, warningMiB: 768, taskMiB: 768, ttlHours: 72 };
const MAX = { originMiB: 2, originEvents: 1024, writerMiB: 8, writerEvents: 4096,
  totalMiB: 16384, warningMiB: 16384, taskMiB: 16384, ttlHours: 720 };
const CONTROL_BYTES = 256 * 1024;
const CONTROL_POSITIONS = 256;
const MAX_BATCH = 256 * 1024;
const CHUNK = 24 * 1024;
const TERMINAL_GRACE = 900;
const DRAIN_LIMIT = 3000;
const MAX_SCOPE = 8 * 60 * 60 * 1000;
const TYPES = new Set(['STT', 'TTS']);
const MODES = new Set(['next', 'active', 'window']);
const encoder = new TextEncoder();
const sizeOf = value => encoder.encode(JSON.stringify(value)).byteLength;
const safeCount = value => Number.isSafeInteger(value) && value >= 0;
const only = (value, keys) => value && Object.getPrototypeOf(value) === Object.prototype
  && Object.keys(value).every(key => keys.includes(key));
const page = sender => sender?.url?.split(/[?#]/)[0];
const extension = name => chrome.runtime.getURL(name);
const isPrivileged = sender => sender?.id === chrome.runtime.id && [extension('diagnostics.html'), extension('options.html')].includes(page(sender));

function senderIdentity(sender) {
  if (sender?.id !== chrome.runtime.id || sender.documentLifecycle && sender.documentLifecycle !== 'active') return null;
  if (page(sender) === extension('offscreen.html') && !sender.tab) return { role: 'offscreen', documentId: sender.documentId ?? null };
  if (!sender.documentId) return null;
  if (page(sender) === extension('options.html')) {
    return { role: 'options', tabId: sender.tab?.id ?? 0, frameId: sender.frameId ?? 0, documentId: sender.documentId };
  }
  if (Number.isInteger(sender.tab?.id) && Number.isInteger(sender.frameId)
    && /^https?:$|^file:$/.test(sender.url?.match(/^[a-z-]+:/i)?.[0] || '')) {
    return { role: 'content', tabId: sender.tab.id, frameId: sender.frameId, documentId: sender.documentId };
  }
  return null;
}

function settingsFrom(raw) {
  const values = { ...DEFAULTS };
  for (const key of Object.keys(DEFAULTS)) {
    const minimum = key === 'writerEvents' ? CONTROL_POSITIONS + 128 : key === 'originEvents' ? 128 : 1;
    if (Number.isInteger(raw?.[key]) && raw[key] >= minimum) values[key] = Math.min(MAX[key], raw[key]);
  }
  values.warningMiB = Math.min(values.warningMiB, values.totalMiB);
  values.taskMiB = Math.min(values.taskMiB, values.totalMiB);
  return values;
}

function newSourceRecord(scope, identity, sender) {
  return { id: identity.sourceId, sender, identity, partial: Boolean(scope.tasks.find(task => task.id === identity.taskId)?.partial) };
}

export function startDevelopmentTrace(services) {
  let scope = null, settings = DEFAULTS, restored = false, deleting = false, blocked = false;
  let phase = 'disabled', reason = null, scopeTimer, drainTimer, quota = null, quotaAt = 0;
  let occupied = { used: 0, lastCommitAt: null, gaps: 0 }, lastMaintenance = 0;
  let stagedBytes = 0, stagedPositions = 0, controlPositions = 0, controlBytes = 0;
  let snapshotPending = false, operatorBusy = 0, deletingWork = null;
  let observedJobs = [], estimatedAtUsed = 0, badge = null, hardReason = null;
  let activeAppend = null, writerFailures = 0, installedData = false, resumedTrace = false;
  const taskSuspensions = new Set();
  const taskChoices = new Map();
  const inviteAt = new Map();
  let offscreenNotice = null;
  const readers = new Map();
  const readerBusy = new Set();
  let exportPause = null;
  let readerTimer;
  let pipeline = Promise.resolve();
  const peers = new Map(), sockets = new Set();
  let validator = schema.createTraceValidator();
  const store = createTraceStore({ onBlocked(value) { blocked = value; if (value) reason = 'database-blocked'; } });
  const run = work => {
    const next = pipeline.then(work);
    pipeline = next.catch(() => {});
    return next;
  };
  const send = (peer, message) => { try { peer.port.postMessage(message); } catch { /* Port can close. */ } };

  function setPhase(value, why = null) {
    phase = value;
    reason = why;
    const label = ['collecting', 'degraded'].includes(phase) ? 'REC' :
      phase === 'draining' ? '…' : phase === 'suspended' && scope ? '!' : '';
    if (label !== badge) {
      badge = label;
      void chrome.action?.setBadgeText({ text: label })?.catch(() => {});
    }
    for (const peer of peers.values()) {
      const suspended = taskSuspensions.has(peer.source.identity.taskId);
      if (!suspended && why === 'offscreen-unavailable' && canFinishWithoutAudio(peer)) continue;
      send(peer, { op: 'state', state: suspended ? 'suspended' : phase,
        active: !suspended && ['collecting', 'degraded'].includes(phase) });
    }
  }

  const save = () => scope ? chrome.storage.session.set({ [SOURCE_KEY]: scope }) : chrome.storage.session.remove(SOURCE_KEY);
  const activeJobs = () => observedJobs.filter(job => job.active);
  const isScopeOpen = () => scope?.state === 'open' && scope.expires > Date.now();
  const cancellable = flag => flag && !deleting && scope?.state === 'open' && scope.expires > Date.now();

  function minimalJobs(jobs) {
    const terminal = globalThis.GlobalJobs.TERMINAL;
    return jobs.filter(job => TYPES.has(job.type)).map(job => ({
      jobId: job.jobId, type: job.type, status: job.status, active: !terminal.has(job.status), createdAt: job.createdAt,
      pressure: job.capacityWarning === true, origin: {
        tabId: job.origin?.tabId, frameId: job.origin?.frameId ?? 0,
        documentId: job.origin?.documentId, page: job.origin?.page, available: job.originAvailable
      }
    }));
  }

  function contextMatches(who, job, ending = false) {
    if (!job || !job.active && !ending) return false;
    if (who.role === 'offscreen' || who.role === 'background') return true;
    if (!job.origin.available || job.origin.documentId !== who.documentId) return false;
    if (who.role === 'options') return who.tabId === job.origin.tabId && who.frameId === job.origin.frameId && job.origin.page === 'options.html';
    return who.tabId === job.origin.tabId && who.frameId === job.origin.frameId;
  }

  async function capacity(force = false) {
    if (force || Date.now() - quotaAt > 2000) {
      quotaAt = Date.now();
      estimatedAtUsed = occupied.used;
      try {
        const value = await navigator.storage.estimate();
        quota = Number.isFinite(value.quota) && Number.isFinite(value.usage) && value.quota > 0 && value.usage >= 0
          ? { quota: value.quota, usage: value.usage } : null;
      } catch { quota = null; }
    }
    const available = quota ? Math.floor(quota.quota * .9 - quota.usage - 768 * MiB - Math.max(0, occupied.used - estimatedAtUsed)) : null;
    const taskPressure = observedJobs.some(job => job.pressure);
    return { available, permitted: !taskPressure && available !== null && available > 0 && occupied.used < settings.totalMiB * MiB,
      why: taskPressure ? 'operational-pressure' : available === null ? 'estimate-unavailable' :
        available <= 0 ? 'quota-reserve' : occupied.used >= settings.totalMiB * MiB ? 'logical-limit' : null };
  }

  async function route() {
    try { return await services.hasOffscreen(); } catch { return false; }
  }

  async function updateCollection(force = false) {
    if (!isScopeOpen() || deleting) return false;
    if (exportPause) { setPhase('suspended','export-pause'); return false; }
    const disk = await capacity(force);
    if (!disk.permitted || occupied.corrupt || blocked || hardReason) {
      setPhase('suspended', disk.why || hardReason || (occupied.corrupt ? 'integrity' : 'database-blocked'));
      return false;
    }
    if (!scope.tasks.length) {
      setPhase('armed');
      return true;
    }
    if (scope.tasks.some(task => !task.closingAt && !task.offscreenFinished) && !await route()) {
      setPhase('suspended', 'offscreen-unavailable');
      return false;
    }
    if (!isScopeOpen() || deleting) return false;
    inviteSources();
    const memoryPressure = stagedBytes > (settings.writerMiB * MiB - CONTROL_BYTES) * .75;
    setPhase(!peers.size ? 'armed' : memoryPressure || taskSuspensions.size ? 'degraded' : 'collecting',
      memoryPressure ? 'writer-pressure' : taskSuspensions.size ? 'task-limit' :
        occupied.used >= settings.warningMiB * MiB ? 'near-storage-limit' : null);
    return true;
  }

  function inviteSources() {
    const now = Date.now();
    for (const task of scope.tasks) {
      if (task.closingAt || now - (inviteAt.get(task.jobId) || 0) < 750) continue;
      const job = observedJobs.find(row => row.jobId === task.jobId && row.active);
      if (!job) continue;
      inviteAt.set(task.jobId, now);
      const message = { type: 'TRACE_DEVELOPMENT_GRANT', jobId: task.jobId, rawPcm: scope.rawPcm === true, resumed: resumedTrace };
      const trace = globalThis.DiagnosticsTraceHooks;
      trace.attach(task.jobId, { connectPort: () => localPort(), resumed: resumedTrace });
      if (task.offscreenState !== 'bound') void inviteOffscreen(task, message);
      if (job.origin.available && job.origin.documentId) {
        if (job.origin.page === 'options.html') {
          void chrome.runtime.sendMessage({ ...message, targetRole: 'options' }).catch(() => {});
        } else if (job.origin.tabId > 0 && !job.origin.page) {
          void chrome.tabs.sendMessage(job.origin.tabId, { ...message, targetRole: 'content' },
            { documentId: job.origin.documentId }).catch(() => {});
        }
      }
    }
    for (const key of inviteAt.keys()) if (!scope.tasks.some(task => task.jobId === key)) inviteAt.delete(key);
  }

  async function offscreenDocument() {
    if (!chrome.runtime.getContexts) return null;
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [extension('offscreen.html')]
    });
    return contexts.length === 1 ? contexts[0].documentId ?? null : null;
  }

  function offscreenFailure(task, reason) {
    task.offscreenState = reason;
    if (offscreenNotice !== reason) offscreenNotice = reason;
  }

  async function inviteOffscreen(task, message) {
    const current = scope;
    try {
      const documentId = await offscreenDocument();
      if (!isScopeOpen() || scope !== current || !scope.tasks.includes(task) || task.closingAt
        || task.offscreenState === 'bound') return;
      if (!documentId) { offscreenFailure(task, 'offscreen-context-unverified'); return; }
      task.offscreenGrant = documentId;
      task.offscreenState = 'pending';
      await chrome.runtime.sendMessage({ ...message, targetRole: 'offscreen', offscreenDocumentId: documentId });
    } catch {
      if (scope === current && !task.closingAt && task.offscreenState !== 'bound') offscreenFailure(task, 'offscreen-grant-failed');
    }
  }

  function expiryTimer() {
    clearTimeout(scopeTimer);
    if (scope?.state === 'open') scopeTimer = setTimeout(() => {
      void run(() => beginDrain('expiry')).catch(flagError);
    }, Math.max(0, scope.expires - Date.now()));
  }

  function flagError(error) {
    const code = error?.name === 'QuotaExceededError' ? 'quota-write' :
      error?.code === 'BLOCKED' ? 'database-blocked' : error?.code === 'CAPACITY' ? 'logical-limit' : 'writer-unavailable';
    if (!deleting && scope) setPhase('suspended', code);
    else if (!deleting) reason = code;
  }

  async function refresh() {
    if (deleting || !installedData) return;
    occupied = await store.status();
    if (Date.now() - lastMaintenance >= 60_000) {
      lastMaintenance = Date.now();
      occupied = await store.expire(Date.now() - settings.ttlHours * 3_600_000);
    }
  }

  async function restore() {
    const [saved, local] = await Promise.all([chrome.storage.session.get(SOURCE_KEY), chrome.storage.local.get([SETTINGS_KEY, DELETE_KEY])]);
    settings = settingsFrom(local[SETTINGS_KEY]);
    const old = saved[SOURCE_KEY];
    if (old?.version === 1 && schema.validId(old.id) && Array.isArray(old.tasks) && Array.isArray(old.sources)) scope = old;
    restored = true;
    if (local[DELETE_KEY] === true) {
      erase();
      return;
    }
    installedData = Boolean(scope) || await store.exists();
    if (!scope) {
      setPhase('disabled');
      if (installedData) {
        await store.recover(new Set(), new Set());
        await refresh();
      }
      return;
    }
    observedJobs = minimalJobs((await services.getJobs()).jobs);
    const liveTasks = new Set(activeJobs().map(job => job.jobId));
    const valid = scope.state === 'open' && scope.expires > Date.now();
    const livingScopeTasks = valid ? scope.tasks.filter(task => liveTasks.has(task.jobId)
      || task.closingAt && Date.now() < task.closingAt + DRAIN_LIMIT) : [];
    const allowed = new Set(livingScopeTasks.map(task => task.id));
    // The previous worker's in-memory producer cannot reconnect.
    const oldSources = scope.sources.filter(source => {
      if (source.sender.role === 'background' || !allowed.has(source.identity.taskId)) return false;
      const task = livingScopeTasks.find(item => item.id === source.identity.taskId);
      return contextMatches(source.sender, observedJobs.find(job => job.jobId === task.jobId), Boolean(task.closingAt));
    });
    // Offscreen documents can be replaced while the service worker is suspended.
    const offscreenPresent = oldSources.some(source => source.sender.role === 'offscreen') ? await route() : false;
    const contexts = offscreenPresent && chrome.runtime.getContexts
      ? await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [extension('offscreen.html')] }) : [];
    const candidates = oldSources.filter(source => source.sender.role !== 'offscreen'
      || contexts.some(context => context.documentId === source.sender.documentId));
    await store.recover(new Set(candidates.map(source => source.id)), allowed, valid ? scope.id : null);
    if (!valid) {
      scope = null;
      await save();
      setPhase('closed');
      return;
    }
    resumedTrace=true;
    scope.tasks = livingScopeTasks;
    scope.sources = candidates;
    for (const task of livingScopeTasks) {
      if (!candidates.some(source => source.sender.role === 'offscreen' && source.identity.taskId === task.id)) {
        task.offscreenState = undefined;
        task.offscreenGrant = undefined;
      }
    }
    for (const source of candidates) checkReconnection(source);
    for (const task of livingScopeTasks) if (task.closingAt) scheduleTaskClose(task);
    if (scope.mode !== 'window' && !scope.tasks.length && scope.claimed) {
      await store.closeScope(scope.id);
      scope = null;
      await save();
      setPhase('closed');
      return;
    }
    await save();
    expiryTimer();
    await refresh();
    await updateCollection(true);
  }

  const ready = run(restore);
  void ready.catch(flagError);

  function addTask(job, partial) {
    if (scope.tasks.length >= 32) return;
    scope.tasks.push({ jobId: job.jobId, id: schema.newTraceId('task'), type: job.type, partial });
    scope.claimed = true;
  }

  function scheduleTaskClose(task) {
    for (const at of [task.closingAt, task.closingAt + DRAIN_LIMIT]) {
      setTimeout(() => { void run(() => reconcile(observedJobs)).catch(flagError); }, Math.max(0, at - Date.now()));
    }
  }

  function sourceTask(peer) {
    return scope?.tasks.find(item => item.id === peer.source?.identity.taskId);
  }

  function endingTask(peer) {
    const task = sourceTask(peer);
    return task?.closingAt ? task : null;
  }

  function canFinishWithoutAudio(peer) {
    const task = sourceTask(peer);
    return Boolean(task?.closingAt || task?.offscreenFinished);
  }

  function requestTaskFinish(peer, task) {
    if (peer.finishRequested) return;
    peer.finishRequested = true;
    send(peer, { op: 'finish-request', until: task.closingAt + DRAIN_LIMIT });
  }

  async function reconcile(jobs) {
    observedJobs = jobs;
    if (!isScopeOpen() || deleting) return;
    const active = activeJobs();
    const ids = new Set(active.map(job => job.jobId));
    let changed = false;
    for (const task of scope.tasks.slice()) {
      if (ids.has(task.jobId)) continue;
      if (!task.closingAt) {
        globalThis.DiagnosticsTraceHooks?.emit(task.jobId,'lifecycle.state',{kind:'task-terminal'});
        if (task.offscreenState !== 'bound') {
          const reason=task.offscreenState && task.offscreenState !== 'pending' ? task.offscreenState : 'offscreen-not-associated';
          offscreenNotice=reason;
          globalThis.DiagnosticsTraceHooks?.emit(task.jobId,'lifecycle.state',{kind:'offscreen-missing',reason},
            {availability:'unavailable'});
        }
        task.closingAt = Date.now() + TERMINAL_GRACE;
        scheduleTaskClose(task);
        changed = true;
        continue;
      }
      if (Date.now() < task.closingAt) continue;
      const bound = scope.sources.filter(source => source.identity.taskId === task.id);
      if (bound.length && Date.now() < task.closingAt + DRAIN_LIMIT) {
        for (const source of bound) {
          const peer = peers.get(source.id);
          if (peer) requestTaskFinish(peer, task);
        }
        continue;
      }
      for (const source of bound) await closeSource(source, 'context-lost', false);
      await store.closeTask(task.id);
      taskSuspensions.delete(task.id);
      scope.tasks = scope.tasks.filter(item => item !== task);
      changed = true;
    }
    if (scope.mode !== 'window' && scope.claimed && !scope.tasks.length) return beginDrain('context-lost');
    for (const job of active) {
      const bound=scope.tasks.find(task=>task.jobId===job.jobId);
      if(bound&&bound.lastStatus!==job.status){
       if(globalThis.DiagnosticsTraceHooks?.active(job.jobId)){
        globalThis.DiagnosticsTraceHooks.emit(job.jobId,'lifecycle.state',{kind:'task-state',status:job.status});
        bound.lastStatus=job.status;
       }
      }
      if (!scope.types.includes(job.type) || job.createdAt < scope.started || scope.tasks.some(task => task.jobId === job.jobId)) continue;
      if (scope.mode === 'active' || (scope.mode === 'next' && scope.claimed)) continue;
      addTask(job, false);
      changed = true;
    }
    if (changed) await save();
    if (changed || phase === 'suspended' || phase === 'armed' || jobs.some(job => job.pressure)) await updateCollection();
    else if (['collecting', 'degraded'].includes(phase)) inviteSources();
  }

  function observe(jobs) {
    if (deleting) return;
    if (restored && !scope) {
      if (installedData && !snapshotPending && Date.now() - lastMaintenance >= 60_000) {
        snapshotPending = true;
        void run(refresh).catch(flagError).finally(() => { snapshotPending = false; });
      }
      return;
    }
    observedJobs = minimalJobs(jobs);
    if (snapshotPending) return;
    snapshotPending = true;
    setTimeout(() => {
      void run(async () => {
        snapshotPending = false;
        await reconcile(observedJobs);
      }).catch(flagError);
    }, 0);
  }

  function releaseStage(peer, id) {
    const stage = peer.stage.get(id);
    if (!stage) return;
    stagedBytes -= stage.cost;
    stagedPositions -= stage.positions ?? 0;
    peer.stage.delete(id);
  }

  function releasePeer(peer) {
    peer.append?.abort();
    for (const [id, stage] of peer.stage) if (!stage.queued) releaseStage(peer, id);
    if (peers.get(peer.source?.id) === peer) peers.delete(peer.source.id);
    sockets.delete(peer);
  }

  async function closeSource(source, why, clean, lastReserved, gaps) {
    const peer = peers.get(source.id);
    const committed = await store.sourceControl(source.id, { close: why, clean, lastReserved, gaps });
    if (committed?.sealed && peer?.sender.role === 'offscreen') {
      const task = sourceTask(peer);
      if (task) task.offscreenFinished = true;
    }
    scope.sources = scope.sources.filter(item => item !== source);
    await save();
    if (peer) {
      releasePeer(peer);
      send(peer, { op: 'closed', confirmed: committed?.sealed === true });
      // The producer disconnects on receipt. Bound a peer that has disappeared or stopped responding.
      setTimeout(() => { try { peer.port.disconnect(); } catch { /* Remote closed first. */ } }, 500);
    }
  }

  async function bind(peer, message) {
    if (!sockets.has(peer) || peer.source || !isScopeOpen() || !schema.validId(message.sourceId) || message.role !== peer.sender.role
      || typeof message.jobId !== 'string' || message.jobId.length > 256) return false;
    await reconcile(minimalJobs((await services.getJobs()).jobs));
    if (!isScopeOpen()) return false;
    const task = scope.tasks.find(item => item.jobId === message.jobId);
    const old = scope.sources.find(item => item.id === message.sourceId);
    const ending = Boolean(old && task?.closingAt && Date.now() < task.closingAt + DRAIN_LIMIT);
    const job = observedJobs.find(item => item.jobId === message.jobId);
    if (!task || !contextMatches(peer.sender, job, ending) || task.closingAt && !ending) return false;
    if (!ending && !await route()) {
      setPhase('suspended', 'offscreen-unavailable');
      return false;
    }
    if (peer.sender.role === 'offscreen') {
      // Chrome may omit documentId on an offscreen Port. The exact extension
      // URL and absence of a tab are checked on the sender, then the grant and
      // live offscreen context must name the same browser-issued document.
      const documentId = await offscreenDocument();
      if (!documentId || task.offscreenGrant !== documentId || message.offscreenDocumentId !== documentId
        || peer.sender.documentId && peer.sender.documentId !== documentId) {
        offscreenFailure(task, 'offscreen-context-unverified');
        return false;
      }
      peer.sender.documentId = documentId;
    }
    if (old && (old.identity.taskId !== task.id || Object.keys(peer.sender).some(key => peer.sender[key] !== old.sender[key]))) return false;
    if (peers.has(message.sourceId) || (!old && scope.sources.length >= 4)) {
      if (peer.sender.role === 'offscreen') offscreenFailure(task, 'source-limit');
      setPhase('degraded', 'source-limit');
      return false;
    }
    const identity = old?.identity ?? { role: peer.sender.role, authorizationId: scope.id, taskId: task.id,
      sourceId: message.sourceId, contextId: schema.newTraceId('context'), kind: task.type };
    const source = old || newSourceRecord(scope, identity, peer.sender);
    if (!sockets.has(peer) || !isScopeOpen()) return false;
    const disk = await capacity();
    if (!disk.permitted || hardReason || occupied.corrupt) {
      setPhase('suspended', hardReason || disk.why || 'integrity');
      return false;
    }
    const checkpoint = await store.register(identity, source.partial,
      { available: disk.available, total: settings.totalMiB * MiB, task: settings.taskMiB * MiB });
    peer.frontier = checkpoint.lastReserved;
    occupied = await store.status();
    if (!old) scope.sources.push(source);
    await save();
    if (!sockets.has(peer) || !isScopeOpen()) {
      await closeSource(source, 'context-lost', false);
      return false;
    }
    peer.source = source;
    peers.set(source.id, peer);
    if (peer.sender.role === 'offscreen') {
      task.offscreenState = 'bound';
      if (!scope.tasks.some(item => item.offscreenState?.startsWith('offscreen-'))) offscreenNotice = null;
    }
    await updateCollection();
    send(peer, { op: 'bound', authorizationId: identity.authorizationId, taskId: identity.taskId, contextId: identity.contextId,
      bytes: settings.originMiB * MiB, events: settings.originEvents, state: phase,
      active: !ending && ['collecting', 'degraded'].includes(phase) && !taskSuspensions.has(identity.taskId) });
    if (ending) requestTaskFinish(peer, task);
    return true;
  }

  function permitted(peer) {
    if (!scope || deleting || exportPause || !sockets.has(peer) || !peer.source
      || taskSuspensions.has(peer.source.identity.taskId) || peer.source.identity.authorizationId !== scope.id) return false;
    if (scope.state === 'draining') return scope.drain.until > Date.now() && peer.drainFrontier !== undefined;
    if (!cancellable(scope.state === 'open')) return false;
    const ending = endingTask(peer);
    if (ending) return Date.now() < ending.closingAt + DRAIN_LIMIT;
    if (phase === 'suspended' && (reason !== 'offscreen-unavailable' || !canFinishWithoutAudio(peer))) return false;
    const task = sourceTask(peer);
    return task && contextMatches(peer.sender, observedJobs.find(job => job.jobId === task.jobId));
  }

  function newStage(peer, id) {
    if (peer.stage.has(id)) return peer.stage.get(id);
    if (peer.stage.size >= 2) return null;
    const stage = { blobs: new Map(), cost: 0, raw: 0, expires: Date.now() + 5000, queued: false };
    peer.stage.set(id, stage);
    return stage;
  }

  const room = (cost, positions = 0) => stagedBytes + cost <= settings.writerMiB * MiB - CONTROL_BYTES
    && stagedPositions + positions <= settings.writerEvents - CONTROL_POSITIONS;

  function chunk(peer, msg) {
    if (!permitted(peer) || !schema.validId(msg.batchId) || !schema.validId(msg.id)
      || !Number.isInteger(msg.size) || msg.size <= 0 || msg.size > MAX_BATCH || msg.size % 2
      || !safeCount(msg.offset) || msg.offset >= msg.size || msg.offset % CHUNK
      || typeof msg.data !== 'string' || msg.data.length > CHUNK * 4 / 3
      || !/^[A-Za-z0-9+/]+={0,2}$/.test(msg.data)) return;
    const stage = newStage(peer, msg.batchId);
    if (!stage || stage.queued) return;
    const length = Math.min(CHUNK, msg.size - msg.offset);
    const staging = stage.blobs.get(msg.id);
    if (!staging && (stage.raw + msg.size > MAX_BATCH || !room(msg.size * 3 + 512, 1))) {
      releaseStage(peer, msg.batchId);
      setPhase('degraded', 'writer-pressure');
      return;
    }
    if (staging && staging.size !== msg.size) {
      releaseStage(peer, msg.batchId);
      return;
    }
    let part;
    try { part = atob(msg.data); } catch { return; }
    if (part.length !== length || btoa(part) !== msg.data) return;
    const blob = staging || { size: msg.size, data: new Uint8Array(msg.size), seen: new Set() };
    if (!staging) {
      stage.blobs.set(msg.id, blob);
      stage.raw += msg.size;
      stage.cost += msg.size * 3 + 512;
      stage.positions = (stage.positions || 0) + 1;
      stagedBytes += msg.size * 3 + 512;
      stagedPositions++;
    }
    const repeated = blob.seen.has(msg.offset);
    for (let i = 0; i < length; i++) {
      const value = part.charCodeAt(i);
      if (repeated && blob.data[msg.offset + i] !== value) {
        releaseStage(peer, msg.batchId);
        return;
      }
      blob.data[msg.offset + i] = value;
    }
    blob.seen.add(msg.offset);
  }

  function batch(peer, msg) {
    if (!permitted(peer) || !schema.validId(msg.id) || !Array.isArray(msg.events)
      || !msg.events.length || msg.events.length > 128 || !Array.isArray(msg.blobIds) || msg.blobIds.length > 128
      || !msg.blobIds.every(schema.validId) || new Set(msg.blobIds).size !== msg.blobIds.length) return;
    const stage = newStage(peer, msg.id);
    if (!stage || stage.queued) return;
    if (msg.blobIds.some(id => {
      const blob = stage.blobs.get(id);
      return !blob || blob.seen.size !== Math.ceil(blob.size / CHUNK);
    })) return; // Keep the batch unacknowledged until its declared uploads are present.
    const events = [], receivedIndices = [], rejected = [], usedBlobs = new Set();
    const seen = new Set();
    const identity = peer.source.identity;
    let raw = 0;
    for (const [index, item] of msg.events.entries()) {
      const seq = schema.validSeq(item?.sourceSeq) ? item.sourceSeq : null;
      const draining = scope.state === 'draining';
      const checked = validator.validate(item, { ...identity, sourceSeq: seq ?? undefined });
      if (draining && checked.ok && seq <= peer.drainFrontier && checked.value.wallMs > scope.drain.cutoff) {
        schema.addGap(rejected, schema.gap('outside-scope', seq));
        continue;
      }
      const unauthorized = item?.blob && item.data?.kind === 'origin-pcm' && !scope.rawPcm ||
        identity.kind !== 'TTS' && (item?.type === 'tts.state' || item?.data?.kind === 'tts-pcm');
      if (!checked.ok || unauthorized || seen.has(seq) || (draining && (seq === null || seq > peer.drainFrontier))) {
        schema.addGap(rejected, checked.ok ? schema.gap('schema-rejected', seq) : checked.gap);
        continue;
      }
      seen.add(seq);
      events.push(checked.value);
      receivedIndices.push(index);
      raw += sizeOf(checked.value) + 8;
      if (checked.value.blob) usedBlobs.add(checked.value.blob.id);
    }
    if (!room(raw * 3 + 512, msg.events.length) || raw + stage.raw > MAX_BATCH) {
      releaseStage(peer, msg.id);
      setPhase('degraded', 'writer-pressure');
      return;
    }
    const blobs = [];
    for (const id of msg.blobIds) {
      if (usedBlobs.has(id)) blobs.push({ id, data: stage.blobs.get(id).data });
    }
    stage.queued = true;
    stage.cost += raw * 3 + 512;
    stage.positions = (stage.positions || 0) + msg.events.length;
    stagedBytes += raw * 3 + 512;
    stagedPositions += msg.events.length;
    const receivedWallMs = Date.now();
    void run(async () => {
      try {
        if (!permitted(peer)) return;
        // Finishing an admitted producer does not need an operational audio document.
        if (scope.state !== 'draining' && !canFinishWithoutAudio(peer) && !await route()) {
          setPhase('suspended', 'offscreen-unavailable');
          return;
        }
        const disk = await capacity();
        if (!disk.permitted) {
          setPhase('suspended', disk.why);
          send(peer, { op: 'receipt', id: msg.id, error: 'capacity' });
          return;
        }
        if (Date.now() - receivedWallMs > 500 && scope.state === 'open') setPhase('degraded', 'writer-pressure');
        activeAppend = new AbortController();
        peer.append = activeAppend;
        const { receipt, replayed } = await store.append({ id: msg.id, events, receivedIndices, blobs, rejected, receivedWallMs }, identity, {
          total: settings.totalMiB * MiB, task: settings.taskMiB * MiB, available: disk.available
        }, () => permitted(peer), activeAppend.signal);
        writerFailures = 0;
        occupied = await store.status();
        send(peer, { op: 'receipt', id: msg.id, ...receipt, replayed, error: receipt.error ? 'conflict' : undefined });
      } catch (error) {
        if (error?.code === 'REVOKED') return;
        if (error?.code === 'TASK_CAPACITY') {
          taskSuspensions.add(identity.taskId);
          if (scope?.state === 'open') setPhase('degraded', 'task-limit');
          send(peer, { op: 'receipt', id: msg.id, error: 'capacity' });
        } else if (error?.code === 'CAPACITY' || error?.name === 'QuotaExceededError') {
          if (error?.name === 'QuotaExceededError') hardReason = 'quota-write';
          flagError(error);
          send(peer, { op: 'receipt', id: msg.id, error: 'capacity' });
        } else if (++writerFailures >= 3 || error?.code === 'BLOCKED') {
          hardReason = error?.code === 'BLOCKED' ? 'database-blocked' : 'writer-unavailable';
          flagError(error);
        }
        // An abort can be transient. The producer retains the bounded retry.
      } finally {
        activeAppend = null;
        peer.append = null;
        releaseStage(peer, msg.id);
      }
    });
  }

  function heartbeat(peer, msg) {
    if (!peer.source || !schema.validId(msg.id) || !safeCount(msg.lastReserved) || !safeCount(msg.pending)
      || msg.pending > 1024 || !Array.isArray(msg.gaps) || msg.gaps.length > 64) return;
    const gaps = [];
    for (const item of msg.gaps) {
      if (!only(item, ['reason', 'from', 'through', 'count'])) continue;
      const gap = schema.gap(item.reason, item.from, item.through);
      if (gap && (gap.from === null || gap.from <= msg.lastReserved) && (gap.through === null || gap.through <= msg.lastReserved)) gaps.push(gap);
    }
    const charge = sizeOf(gaps) + 256;
    if (controlPositions >= CONTROL_POSITIONS || controlBytes + charge > CONTROL_BYTES || peer.control) return;
    peer.control = true;
    controlBytes += charge;
    controlPositions++;
    void run(async () => {
      try {
        if (!scope || deleting || peers.get(peer.source.id) !== peer) return;
        if (msg.sealed === true) {
          const ending = endingTask(peer);
          const validDrain = scope.state === 'draining' && Date.now() < scope.drain.until
            && peer.drainFrontier === msg.lastReserved;
          const validFinish = isScopeOpen() && (ending ? Date.now() < ending.closingAt + DRAIN_LIMIT : peer.sender.role === 'offscreen');
          if (msg.pending !== 0 || msg.lastReserved < (peer.frontier ?? 0) || !validFinish && !validDrain) return;
          await closeSource(peer.source, validDrain ? 'drain-uncertain' : 'context-lost', true, msg.lastReserved, gaps);
          if (validDrain && !scope.sources.length) await finishDrain();
          else if (ending && scope.state === 'open') await reconcile(observedJobs);
          return;
        }
        await store.sourceControl(peer.source.id, { lastReserved: msg.lastReserved, pending: msg.pending, gaps });
        peer.frontier = Math.max(peer.frontier ?? 0, msg.lastReserved);
        send(peer, { op: 'heartbeat-ack', id: msg.id });
        if (phase === 'suspended' || phase === 'degraded') await updateCollection();
      } finally {
        controlBytes -= charge;
        controlPositions--;
        peer.control = false;
      }
    }).catch(flagError);
  }

  async function finishDrain() {
    if (scope?.state !== 'draining') return;
    clearTimeout(drainTimer);
    const tasks = scope.tasks.slice();
    for (const source of scope.sources.slice()) {
      const peer = peers.get(source.id);
      await closeSource(source, 'drain-uncertain', false, peer?.drainFrontier ?? peer?.frontier);
    }
    for (const task of tasks) await store.closeTask(task.id);
    await store.closeScope(scope.id);
    scope = null;
    taskSuspensions.clear();
    await save();
    setPhase('closed');
  }

  async function beginDrain(why, initiatedAt = Date.now()) {
    if (!scope) return;
    if (scope.state === 'draining') {
      if (phase === 'suspended') return finishDrain();
      return;
    }
    clearTimeout(scopeTimer);
    scope.state = 'draining';
    activeAppend?.abort();
    scope.drain = { id: schema.newTraceId('request'), cutoff: Math.min(initiatedAt, scope.expires), until: initiatedAt + DRAIN_LIMIT };
    setPhase('draining', why);
    await save();
    for (const peer of peers.values()) {
      peer.drainFrontier = undefined;
      send(peer, { op: 'drain', ...scope.drain });
    }
    if (!peers.size || Date.now() >= scope.drain.until) return finishDrain();
    drainTimer = setTimeout(() => { void run(finishDrain).catch(flagError); }, Math.max(0, scope.drain.until - Date.now()));
  }

  function receive(peer, msg) {
    if (!msg || typeof msg !== 'object' || deleting) return;
    const now = Date.now();
    for (const [id, stage] of peer.stage) if (!stage.queued && now >= stage.expires) releaseStage(peer, id);
    if (msg.op === 'bind' && !peer.source && !peer.binding) {
      peer.binding = true;
      void run(() => bind(peer, msg)).then(ok => { if (!ok) peer.port.disconnect(); }, error => {
        flagError(error);
        peer.port.disconnect();
      });
      return;
    }
    if (!peer.source || !sockets.has(peer)) return;
    if (msg.op === 'chunk') chunk(peer, msg);
    if (msg.op === 'batch') batch(peer, msg);
    if (msg.op === 'heartbeat') heartbeat(peer, msg);
    if (msg.op === 'drain-ready' && scope?.state === 'draining' && msg.id === scope.drain.id
      && now < scope.drain.until && peer.drainFrontier === undefined && safeCount(msg.lastReserved)
      && msg.lastReserved >= (peer.frontier ?? 0)) {
      peer.drainFrontier = msg.lastReserved;
      send(peer, { op: 'drain-accepted', id: msg.id });
    }
  }

  function checkReconnection(source) {
    setTimeout(() => {
      void run(async () => {
        if (scope?.sources.includes(source) && !peers.has(source.id)) await closeSource(source, 'disconnected', false);
      }).catch(flagError);
    }, 6000);
  }

  chrome.runtime.onConnect.addListener(port => {
    if (port.name !== PORT_NAME) return;
    const sender = senderIdentity(port.sender);
    if (!sender || sockets.size >= 8 || deleting) { port.disconnect(); return; }
    acceptPort(port, sender);
  });

  function acceptPort(port, sender) {
    const peer = { sender, port, stage: new Map() };
    sockets.add(peer);
    port.onMessage.addListener(msg => receive(peer, msg));
    port.onDisconnect.addListener(() => {
      releasePeer(peer);
      if (peer.source && !deleting) void run(async () => {
        if (!scope?.sources.includes(peer.source) || peers.has(peer.source.id)) return;
        if (scope.state === 'draining') {
          await closeSource(peer.source, 'drain-uncertain', false, peer.drainFrontier ?? peer.frontier);
          if (!scope.sources.length) await finishDrain();
        } else {
          if (peer.source.sender.role === 'offscreen') {
            const task = scope.tasks.find(item => item.id === peer.source.identity.taskId);
            if (task && !task.closingAt) offscreenFailure(task, 'offscreen-disconnected');
          }
          // A live producer can reconnect after the SW was suspended. Record
          // uncertain coverage only when its lease expires or the scope closes.
          checkReconnection(peer.source);
          await updateCollection();
        }
      }).catch(flagError);
    });
  }

  function localPort() {
    const channel = () => {
      const listeners = new Set();
      return { addListener(fn) { listeners.add(fn); }, dispatch(value) {
        for (const fn of listeners) fn(value);
      } };
    };
    const toStore = channel(), toSource = channel(), closed = channel();
    let current = true;
    const disconnect = () => {
      if (!current) return;
      current = false;
      setTimeout(() => closed.dispatch(), 0);
    };
    const endpoint = (input, output) => ({ onMessage: input, onDisconnect: closed, disconnect,
      postMessage(message) { setTimeout(() => { if (current) output.dispatch(message); }, 0); }
    });
    acceptPort(endpoint(toStore, toSource), { role: 'background', documentId: 'service-worker' });
    return endpoint(toSource, toStore);
  }

  async function status() {
    if (!deleting && installedData) {
      try {
        // Reconcile old committed state on first explicit visit. Never read
        // operational storage directly from the trace.
        if (!scope) await store.recover(new Set(), new Set());
        await refresh();
      } catch (error) { flagError(error); }
    }
    const disk = await capacity();
    if (isScopeOpen() && !deleting && (phase === 'armed' || reason === 'offscreen-unavailable')) await updateCollection();
    const jobs = deleting ? [] : minimalJobs((await services.getJobs()).jobs).filter(job => job.active);
    const visible = new Set(jobs.map(job => job.jobId));
    for (const id of taskChoices.keys()) if (!visible.has(id)) taskChoices.delete(id);
    for (const id of visible) if (!taskChoices.has(id)) taskChoices.set(id, schema.newTraceId('task'));
    return { success: true, phase, reason, blocked, deleting, mode: scope?.mode, types: scope?.types,
      offscreenNotice, offscreenPending: scope?.tasks.filter(task => !task.closingAt && task.offscreenState !== 'bound').length ?? 0,
      expires: scope?.expires, rawPcm: scope?.rawPcm === true, jobs: jobs.map(job => ({ jobId: taskChoices.get(job.jobId), type: job.type })),
      queuedBytes: stagedBytes, queuedEvents: stagedPositions, sources: peers.size, settings,
      storedBytes: occupied.used, available: disk.available, physicalAvailable: null,
      lastCommitAt: occupied.lastCommitAt, gapCount: occupied.gaps, gapCountIncomplete: Boolean(occupied.unrecordedGaps),
      expiredTasks: occupied.expiredTasks, schemaRejected: validator.rejected };
  }

  async function arm(msg) {
    if (scope || deleting || !MODES.has(msg.mode) || msg.confirm !== true
      || !Number.isInteger(msg.minutes) || msg.minutes < 1 || msg.minutes > MAX_SCOPE / 60_000) return { success: false };
    const types = msg.mode === 'next' ? ['STT'] : Array.isArray(msg.types) && msg.types.length <= 2
      ? [...new Set(msg.types.filter(type => TYPES.has(type)))] : [];
    if (!types.length || (types.includes('TTS') && msg.tts !== true)) return { success: false };
    observedJobs = minimalJobs((await services.getJobs()).jobs);
    const selected = msg.mode === 'active' ? activeJobs().find(job => taskChoices.get(job.jobId) === msg.jobId && types.includes(job.type)) : null;
    if (msg.mode === 'active' && !selected) return { success: false };
    hardReason = null;
    writerFailures = 0;
    await store.recover(new Set(), new Set());
    installedData = true;
    await refresh();
    const now = Date.now();
    resumedTrace=false;
    offscreenNotice=null;
    scope = { version: 1, id: schema.newTraceId('authorization'), mode: msg.mode,
      types: selected ? [selected.type] : types, started: now, expires: now + msg.minutes * 60_000,
      state: 'open', rawPcm: msg.rawPcm === true, sources: [], tasks: [], claimed: false };
    if (selected) addTask(selected, true);
    try {
      await store.openScope(scope);
      await save();
    } catch (error) {
      scope = null;
      throw error;
    }
    expiryTimer();
    await updateCollection(true);
    return { success: true };
  }

  function erase() {
    if (deletingWork) return;
    deleting = true;
    activeAppend?.abort();
    setPhase('suspended', 'deleting');
    clearTimeout(scopeTimer);
    clearTimeout(drainTimer);
    scope = null;
    offscreenNotice=null;
    readers.clear();
    exportPause=null;
    clearTimeout(readerTimer);
    observedJobs = [];
    taskChoices.clear();
    for (const peer of sockets) {
      send(peer, { op: 'closed' });
      releasePeer(peer);
      try { peer.port.disconnect(); } catch { /* Remote closed first. */ }
    }
    // Report blocked immediately. Do not keep the serialized control queue
    // occupied by a deletion waiting for a browser-owned connection to close.
    deletingWork = (async () => {
      await chrome.storage.local.set({ [DELETE_KEY]: true });
      await save();
      await store.erase();
      await chrome.storage.local.remove(DELETE_KEY);
      installedData = false;
      hardReason = null;
      taskSuspensions.clear();
      validator = schema.createTraceValidator();
      occupied = { used: 0, lastCommitAt: null, gaps: 0, expiredTasks: 0 };
      lastMaintenance = 0;
      setPhase('disabled');
    })().catch(error => {
      setPhase('suspended', error?.code === 'BLOCKED' ? 'database-blocked' : 'delete-failed');
    }).finally(() => {
      deleting = false;
      deletingWork = null;
    });
  }

  const READER_TTL = 15 * 60_000;
  function scheduleReaders() {
    clearTimeout(readerTimer);
    const next=Math.min(...[...readers.values()].map(reader=>reader.expires));
    if(Number.isFinite(next))readerTimer=setTimeout(()=>{
      void run(async()=>{
        for(const [id,reader] of readers)if(reader.expires<=Date.now())await releaseReader(id,reader);
        scheduleReaders();
      }).catch(flagError);
    },Math.max(0,next-Date.now()));
  }

  async function releaseReader(id, reader) {
    readers.delete(id);
    try{await store.unpin(reader.taskId,id);}
    finally{
      if(exportPause===id){
        exportPause=null;
        if(isScopeOpen())await updateCollection();
        else if(phase==='suspended'&&reason==='export-pause')setPhase(reader.previousPhase??'disabled');
      }
    }
  }

  function selection(taskId, index, value) {
    if(!schema.validId(taskId)||!['task','block','replica','session','revision'].includes(index))return null;
    return index==='task'?{taskId,index,value:taskId}:schema.validId(value)?{taskId,index,value}:null;
  }

  async function logs(action,message,sender) {
    if(deleting||!installedData)return {success:false,code:'unavailable'};
    if(action==='LOG_LIST')return {success:true,...await store.listTasks(message.after,message.scopeId)};
    if(action==='LOG_QUERY'){
      const selected=selection(message.taskId,message.index,message.value);
      if(!selected||message.confirm!==true)return {success:false};
      const result=await store.query({...selected,after:message.after??0,fence:message.fence,limit:24});
      if(message.coverage===true){
        const {rows,nextAfter}=await store.readGaps(selected.taskId,undefined,16,result.commitFence);
        const sources=await store.readSources(selected.taskId,257);
        return {success:true,...result,coverage:{open:sources.some(source=>!source.closed),
          origins:sources.slice(0,256).map(({id,role,partial,closed})=>({id,role,partial,closed})),
          originsTruncated:sources.length>256,gaps:rows,additionalGaps:nextAfter!==null}};
      }
      return {success:true,...result};
    }
    if(action==='LOG_OPEN'){
      const selected=selection(message.taskId,message.index,message.value);
      if(!selected||message.confirm!==true||readers.size||!sender.documentId)return {success:false,code:'export-busy'};
      const disk=await capacity();
      if(observedJobs.some(job=>job.pressure))return {success:false,code:disk.why||'operational-pressure'};
      const id=schema.newTraceId('request'),expires=Date.now()+READER_TTL;
      const {commitSeq}=await store.status();
      const records=await store.readSources(selected.taskId,257);
      const sources=records.slice(0,256).map(({id,contextId,role,partial,closed,firstObservableSeq,confirmedTruncated,coverageTruncated})=>
        ({id,contextId,role,partial,closed,firstObservableSeq,coverageTruncated:!!(confirmedTruncated||coverageTruncated)}));
      await store.pin(selected.taskId,id,expires);
      readers.set(id,{...selected,fence:commitSeq,expires,documentId:sender.documentId,previousPhase:phase});
      if(message.fallback===true){
        exportPause=id;
        setPhase('suspended','export-pause');
      }
      scheduleReaders();
      return {success:true,id,fence:commitSeq,expires,sources,sourcesTruncated:records.length>256};
    }
    const reader=readers.get(message.id);
    if(!reader||reader.documentId!==sender.documentId||reader.expires<=Date.now())return {success:false,code:'lease-expired'};
    if(action==='LOG_CLOSE'){
      await releaseReader(message.id,reader);
      scheduleReaders();
      return {success:true};
    }
    if(observedJobs.some(job=>job.pressure))return {success:false,code:'operational-pressure'};
    const {taskId,fence,index,value}=reader;
    if(action==='LOG_PAGE')return {success:true,...await store.query({taskId,index,value,fence,after:message.after??0,limit:24})};
    if(action==='LOG_DEPENDENCY'){
      const event=await store.readEvent(taskId,message.eventId,fence);
      return {success:true,event};
    }
    if(action==='LOG_CONTEXT'&&schema.validId(message.value)&&['session','block'].includes(message.index)){
      return {success:true,events:await store.readContext(taskId,message.index,message.value,fence)};
    }
    if(action==='LOG_GAPS'||action==='LOG_RECEIPTS'){
      const method=action==='LOG_GAPS'?'readGaps':'readReceipts';
      return {success:true,...await store[method](taskId,message.after,16,fence)};
    }
    if(action==='LOG_BLOB'){
      let blob;
      try{blob=await store.readBlob(taskId,message.blobId,fence);}
      catch(error){if(error.code==='INTEGRITY')return {success:true,missing:true,reason:'integrity'};throw error;}
      if(!blob)return {success:true,missing:true,reason:'unavailable'};
      const {data, ...record}=blob,raw=new Uint8Array(await data.arrayBuffer());
      let binary='';
      for(let offset=0;offset<raw.length;offset+=8192)binary+=String.fromCharCode(...raw.subarray(offset,offset+8192));
      return {success:true,record,data:btoa(binary)};
    }
    return {success:false};
  }

  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (typeof msg?.type !== 'string' || !msg.type.startsWith(PREFIX)) return false;
    if (!isPrivileged(sender)) { reply({ success: false }); return false; }
    const action = msg.type.slice(PREFIX.length);
    if(action.startsWith('LOG_')){
      if(!sender.documentId||readerBusy.has(sender.documentId)||readerBusy.size>=2){reply({success:false,code:'busy'});return false;}
      readerBusy.add(sender.documentId);
      void run(()=>logs(action,msg,sender)).then(reply,()=>reply({success:false,code:'read-failed'}))
        .finally(()=>readerBusy.delete(sender.documentId));
      return true;
    }
    if (operatorBusy && action !== 'STOP' && !(action === 'DELETE' && msg.confirm === true && !deleting)) {
      reply({ success: false, busy: true });
      return false;
    }
    operatorBusy++;
    const requestedAt = Date.now();
    // Cut authorization before waiting behind a pending append or refresh.
    if (action === 'STOP' && scope?.state === 'open') {
      scope.expires = Math.min(scope.expires, requestedAt);
      activeAppend?.abort();
    }
    if (action === 'DELETE' && msg.confirm === true) {
      deleting = true;
      activeAppend?.abort();
    }
    void run(async () => {
      if (!restored) throw new Error('SESSION_UNAVAILABLE');
      if (action === 'STATUS') return status();
      if (action === 'ARM') return arm(msg);
      if (action === 'STOP') {
        await beginDrain('drain-uncertain', requestedAt);
        return { success: true };
      }
      if (action === 'DELETE' && msg.confirm === true) {
        erase();
        return { success: true, pending: true };
      }
      if (action === 'LIMITS' && !deleting) {
        // Do not reduce queue credits mid-generation. Disk settings take effect immediately.
        const queue = scope ? Object.fromEntries(['originMiB', 'originEvents', 'writerMiB', 'writerEvents'].map(key => [key, settings[key]])) : {};
        settings = settingsFrom({ ...settings, ...msg.settings, ...queue });
        await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
        hardReason = null;
        taskSuspensions.clear();
        await updateCollection(true);
        return { success: true };
      }
      return { success: false };
    }).then(reply, error => {
      if (action === 'DELETE' && !deletingWork) deleting = false;
      flagError(error);
      reply({ success: false });
    }).finally(() => { operatorBusy--; });
    return true;
  });

  const readable = work => run(() => {
    if (deleting || !installedData) return null;
    return work();
  });
  return Object.freeze({
    observe,
    query: input => readable(() => store.query(input)),
    readBlob: (...args) => readable(() => store.readBlob(...args)),
    readGaps: (...args) => readable(() => store.readGaps(...args)),
    readReceipts: (...args) => readable(() => store.readReceipts(...args)),
    readSources: (...args) => readable(() => store.readSources(...args)),
    pin: (...args) => readable(() => store.pin(...args)),
    unpin: (...args) => readable(() => store.unpin(...args))
  });
}
