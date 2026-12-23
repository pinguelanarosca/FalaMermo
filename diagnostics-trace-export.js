/* Export uses only the privileged read lease. Files are stored in bounded ZIP volumes. */
(() => {
'use strict';
const encoder = new TextEncoder();
const MiB = 1024 * 1024;
const CRC = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  return crc >>> 0;
});
const bytes = value => encoder.encode(JSON.stringify(value) + '\n');
const jsonl = rows => encoder.encode(rows.map(row => JSON.stringify(row)).join('\n') + '\n');
const hex = digest => Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
const binary = value => Uint8Array.from(atob(value), char => char.charCodeAt(0));

function recipe(event) {
  const data = event.data || {};
  if (event.type === 'session.setup') return { kind: 'setup-projection', raw: 'omitted' };
  if (event.phase !== 'sent') return { kind: 'observed-projection', raw: 'omitted' };
  if (data.policy === 'pcm-reference' && event.refs?.packet) {
    return { kind: 'pcm-base64-substitution', packetId: event.refs.packet, blockId: event.refs.block,
      requiredKind: 'segmented-pcm', expectedBytes: data.pcmBytes,
      prefix: '{"realtimeInput":{"audio":{"data":"', suffix: '","mimeType":"audio/pcm;rate=16000"}}}' };
  }
  const realtimeInput = { 'activity-start': {activityStart:{}}, 'activity-end': {activityEnd:{}}, 'stream-end': {audioStreamEnd:true} };
  return data.policy === 'known-envelope' && Object.hasOwn(realtimeInput,data.kind)
    ? {kind:'literal',json:JSON.stringify({realtimeInput:realtimeInput[data.kind]})}
    : {kind:'sanitized-projection',raw:'omitted'};
}

function crc32(data) {
  let checksum = 0xffffffff;
  for (const byte of data) checksum = (checksum >>> 8) ^ CRC[(checksum ^ byte) & 255];
  return (checksum ^ 0xffffffff) >>> 0;
}

function header(length) {
  const data = new Uint8Array(length), view = new DataView(data.buffer);
  return { data, u16: (offset, value) => view.setUint16(offset, value, true),
    u32: (offset, value) => view.setUint32(offset, value, true) };
}

class ZipVolume {
  constructor(sink, maximum, signal) {
    this.sink = sink;
    this.maximum = maximum;
    this.signal = signal;
    this.entries = new Map();
    this.offset = 0;
  }

  fits(group) {
    const length = group.reduce((total, entry) => total + entry.data.byteLength + 210, 0);
    return this.offset + length < this.maximum - MiB && this.entries.size + group.length < 768;
  }

  async write(data) {
    this.signal.throwIfAborted();
    await this.sink.write(data);
    this.offset += data.byteLength;
  }

  async add({ path, data, missing, meta }) {
    if (this.entries.has(path)) return;
    const name = encoder.encode(path), checksum = crc32(data), size = data.byteLength;
    const sha256 = hex(await crypto.subtle.digest('SHA-256', data));
    const local = header(30);
    local.u32(0, 0x04034b50);
    local.u16(4, 20);
    local.u16(6, 0x0800);
    local.u16(12, 33);
    local.u32(14, checksum);
    local.u32(18, size);
    local.u32(22, size);
    local.u16(26, name.byteLength);
    this.entries.set(path, { name, size, checksum, offset: this.offset, sha256, ...(missing ? { missing } : {}), ...(meta ? { meta } : {}) });
    await this.write(local.data);
    await this.write(name);
    await this.write(data);
  }

  async finish(manifest) {
    const files = [...this.entries].map(([path, entry]) => ({
      path, bytes: entry.size, sha256: entry.sha256, ...(entry.missing ? { missing: entry.missing } : {}),
      ...(entry.meta ? { pcm: entry.meta } : {})
    }));
    await this.add({ path: 'manifest.json', data: bytes({ ...manifest, files }) });
    const directoryStart = this.offset;
    for (const { name, size, checksum, offset } of this.entries.values()) {
      const central = header(46);
      central.u32(0, 0x02014b50);
      central.u16(4, 20);
      central.u16(6, 20);
      central.u16(8, 0x0800);
      central.u16(14, 33);
      central.u32(16, checksum);
      central.u32(20, size);
      central.u32(24, size);
      central.u16(28, name.byteLength);
      central.u32(42, offset);
      await this.write(central.data);
      await this.write(name);
    }
    const directorySize = this.offset - directoryStart, end = header(22);
    end.u32(0, 0x06054b50);
    end.u16(8, this.entries.size);
    end.u16(10, this.entries.size);
    end.u32(12, directorySize);
    end.u32(16, directoryStart);
    await this.write(end.data);
    await this.sink.close();
  }
}

async function* eventPages(request, lease) {
  let after = 0, page = 0;
  const parents = new Set(), settings = new Set();
  do {
    const reply = await request('LOG_PAGE', { id: lease.id, after });
    if (!Number.isSafeInteger(reply.nextAfter) || reply.nextAfter <= after && after < lease.fence) throw Error('Corte inválido');
    const selected = reply.events, causal = [];
    let clipped = false;
    const queue = selected.flatMap(event => (event.causedBy || []).map(cause => cause.eventId));
    for (let next = 0; next < queue.length && next < 32; next++) {
      const id = queue[next];
      if (parents.has(id) || selected.some(event => event.eventId === id)) continue;
      if (parents.size >= 2048) { clipped = true; break; }
      const response = await request('LOG_DEPENDENCY', { id: lease.id, eventId: id });
      parents.add(id);
      if (response.event) {
        causal.push(response.event);
        queue.push(...(response.event.causedBy || []).map(cause => cause.eventId));
      } else clipped = true;
    }
    if (queue.length > 32) clipped = true;
    const contextual = [];
    if (lease.selection.index !== 'task') {
      const refs = new Map();
      for (const event of selected) {
        if (event.refs?.session) refs.set(event.refs.session, 'session');
        if (event.refs?.block) refs.set(event.refs.block, 'block');
      }
      for (const [value, index] of refs) {
        if (settings.has(value)) continue;
        if (settings.size >= 512 || contextual.length >= 64) { clipped = true; break; }
        settings.add(value);
        const result = await request('LOG_CONTEXT', { id: lease.id, index, value });
        contextual.push(...result.events.slice(0,64-contextual.length));
        if (!result.events.length) clipped = true;
      }
    }
    if (selected.length || causal.length || contextual.length) {
      const byId = new Map([...selected, ...causal, ...contextual].map(event => [event.eventId, event]));
      // Entry buffers remain bounded even when a block pulls in several join points.
      const rows = [...byId.values()];
      for (let i = 0; i < rows.length; i += 16) {
        const chunk = rows.slice(i, i + 16), id = String(++page).padStart(7, '0');
        const index = chunk.map(row => ({ eventId: row.eventId, taskId: row.taskId, sourceId: row.sourceId,
          seq: row.sourceSeq, wallMs: row.wallMs, commitSeq: row.commitSeq,
          events: 'events/' + id + '.jsonl', refs: row.refs, ...(row.blob ? { blob: row.blob, sampleRange: row.offset, pcmKind: row.data?.kind } : {}) }));
        const wire = chunk.filter(row => row.type === 'wire.frame' || row.type === 'session.setup').map(row => ({
          eventId: row.eventId, phase: row.phase, ordinal: row.directionSeq, refs: row.refs,
          format: row.type === 'session.setup' ? 'setup-projection-v1' : 'wire-projection-v1',
          data: row.data, recipe: recipe(row)
        }));
        const blobs = new Set(chunk.flatMap(row => row.blob ? [row.blob.id] : []));
        yield { rows: index, group: [
          { path: 'events/' + id + '.jsonl', data: jsonl(chunk) },
          { path: page===1?'index.jsonl':'index/' + id + '.jsonl', data: jsonl(index) },
          ...(wire.length ? [{ path: 'wire/' + id + '.jsonl', data: jsonl(wire) }] : [])
        ], blobs, incomplete: clipped || chunk.some(row => row.availability !== 'available') };
      }
    }
    after = reply.nextAfter;
  } while (after < lease.fence);
}

async function* ancillary(request, lease) {
  for (const [command, prefix] of [['LOG_GAPS', 'gaps'], ['LOG_RECEIPTS', 'receipts']]) {
    let after, page = 0;
    do {
      const reply = await request(command, { id: lease.id, after });
      if (reply.rows.length) {
        const id = String(++page).padStart(7, '0');
        yield { group: [{ path: page===1?prefix+'.jsonl':prefix + '/' + id + '.jsonl', data: jsonl(reply.rows) }],
          blobs: [], incomplete: prefix === 'gaps' };
      }
      after = reply.nextAfter;
    } while (after !== null);
  }
}

async function exportTrace({ request, lease, openVolume, streaming, signal, onProgress }) {
  const maximum = (streaming ? 64 : 24) * MiB;
  let volume = null, part = 0, incomplete = false;
  const name = number => 'falamermo-trilha-' + lease.id.slice(0, 12) + '-' + String(number).padStart(3, '0') + '.zip';
  const open = async () => {
    signal.throwIfAborted();
    volume = new ZipVolume(await openVolume(name(++part)), maximum, signal);
  };
  const finish = async more => {
    const manifest = {
      schema: 1, packageFormat: 'falamermo-trace-zip-volumes-v1', bundleId: lease.id, part, more,
      commitFence: lease.fence, selection: lease.selection, sources: lease.sources,
      sourceListTruncated: lease.sourcesTruncated === true, ranges: [...ranges.values()],
      privacy: 'local-sensitive', wire: 'projected-envelope-pcm-ref', coverage: incomplete ? 'partial' : 'see-coverage',
      extensionVersion: chrome.runtime.getManifest().version,
      generatedAt: new Date().toISOString()
    };
    await volume.finish(manifest);
    onProgress(part, more);
    volume = null;
    ranges.clear();
  };
  const ranges=new Map();
  const groups = async function* () { yield* eventPages(request, lease); yield* ancillary(request, lease); };
  try {
    await open();
    for await (const { group, blobs, rows = [], incomplete: partial } of groups()) {
      signal.throwIfAborted();
      incomplete ||= partial;
      if (!volume.fits(group)) { await finish(true); await open(); }
      for (const row of rows) {
        const found=ranges.get(row.sourceId);
        if(!found) ranges.set(row.sourceId,{sourceId:row.sourceId,minSequence:row.seq,maxSequence:row.seq,
          minWallMs:row.wallMs,maxWallMs:row.wallMs,minCommitSeq:row.commitSeq,maxCommitSeq:row.commitSeq,count:1});
        else{
          found.minSequence=Math.min(found.minSequence,row.seq);found.maxSequence=Math.max(found.maxSequence,row.seq);
          found.minWallMs=Math.min(found.minWallMs,row.wallMs);found.maxWallMs=Math.max(found.maxWallMs,row.wallMs);
          found.minCommitSeq=Math.min(found.minCommitSeq,row.commitSeq);found.maxCommitSeq=Math.max(found.maxCommitSeq,row.commitSeq);
          found.count++;
        }
      }
      for (const entry of group) await volume.add(entry);
      for (const id of blobs) {
        const path = 'audio/' + id + '.pcm';
        if (volume.entries.has(path)) continue;
        const response = await request('LOG_BLOB', { id: lease.id, blobId: id });
        const entry = response.missing
          ? { path: 'audio/' + id + '.missing.json', data: bytes({ blobId: id, reason: response.reason || 'unavailable' }), missing: true }
          : { path, data: binary(response.data), meta: {
            encoding: response.record.encoding, channels: response.record.channels, rateHz: response.record.rateHz } };
        incomplete ||= Boolean(entry.missing);
        if (!volume.fits([entry])) { await finish(true); await open(); }
        await volume.add(entry);
      }
    }
    await finish(false);
  } catch (error) {
    try { await volume?.sink.abort(); } catch { /* Prior finished volumes are labelled. */ }
    throw error;
  }
}

globalThis.DiagnosticsTraceExport = Object.freeze({ exportTrace });
})();
