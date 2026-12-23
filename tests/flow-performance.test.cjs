const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const bundleRoot = process.env.FLOW_SCRIPT_ROOT || path.join(__dirname, '..');

function createBundle(file = 'background.js', raw = {}, failures = 0) {
    const source = file === 'background.js' ? require('./load-background.cjs')(path.join(bundleRoot,file)) : fs.readFileSync(path.join(bundleRoot,file),'utf8');
    const entry = file === 'background.js' ? '__require("extension/src/background/index.ts");' : '__require("extension/src/content/entrypoint.ts");';
    const stored = structuredClone(raw);
    const trace = { reads: [], writes: [], requests: [], live: [], captures: 0, serializations: 0, failRead: false };
    class WebSocket {
        readyState = 0;
        constructor(url) {
            this.connection = {key: new URL(url).searchParams.get('key')};
            trace.live.push(this.connection);
            queueMicrotask(() => { this.readyState = 1; this.onopen?.(); });
        }
        send(raw) {
            const packet = JSON.parse(raw);
            Object.assign(this.connection, packet);
            const reply = packet.setup ? {setupComplete: {}} : {serverContent: {
                outputTranscription: {text: 'Recibo simulado.'}, turnComplete: true, interactionStatus: 'IDLE',
            }};
            queueMicrotask(() => this.onmessage?.({data: JSON.stringify(reply)}));
        }
        close() { this.readyState = 3; }
    }
    const session={};
    const chrome = { runtime: {getURL:file=>'chrome-extension://test/'+file,sendMessage:async()=>({success:true})},offscreen:{hasDocument:async()=>false}, tabs: { async get(id) { return { id, active: true, windowId: 7 }; }, async captureVisibleTab(windowId) { assert.equal(windowId, 7); trace.captures++; return 'data:image/jpeg;base64,aW1hZ2Vt'; } }, storage: {session:{get:async key=>({[key]:session[key]}),set:async values=>Object.assign(session,values)}, local: {
        get(keys, callback) {
            trace.reads.push(keys === null ? null : Array.from(Array.isArray(keys) ? keys : [keys]));
            const selected = keys === null ? stored : Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter(key => key in stored).map(key => [key, stored[key]]));
            const snapshot = structuredClone(selected);
            const fail = trace.failRead;
            trace.failRead = false;
            if (!callback) return fail ? Promise.reject(new Error('Falha simulada de storage')) : Promise.resolve(snapshot);
            queueMicrotask(() => {
                if (fail) chrome.runtime.lastError = { message: 'Falha simulada de storage' };
                callback(snapshot);
                delete chrome.runtime.lastError;
            });
        },
        set(value, callback) {
            trace.writes.push(structuredClone(value));
            if (!callback) { Object.assign(stored, structuredClone(value)); return Promise.resolve(); }
            queueMicrotask(() => { Object.assign(stored, structuredClone(value)); callback(); });
        },
    } } };
    const context = vm.createContext({
        Buffer, AbortController, TextDecoder, WebSocket, structuredClone, setTimeout, clearTimeout, chrome,
        console: { log() {}, warn() {}, error() {} },
        JSON: { parse: JSON.parse, stringify(value) { if (value?.contents) trace.serializations++; return JSON.stringify(value); } },
        async fetch(url, options) {
            const status = trace.requests.length < failures ? 429 : 200;
            const modelId = url.match(/models\/([^:]+):/)[1];
            trace.requests.push({ modelId, key: options.headers['x-goog-api-key'] || new URL(url).searchParams.get('key'), body: JSON.parse(options.body), readsAtStart: trace.reads.length });
            return { ok: status === 200, status, headers: { get: () => 'application/json' }, async text() {
                return JSON.stringify(status === 200
                    ? { candidates: [{ content: { parts: modelId.endsWith('-tts') || modelId.endsWith('-tts-preview')
                        ? [{ inlineData: { data: Buffer.alloc(120).toString('base64') } }]
                        : [{ text: JSON.parse(options.body).generationConfig?.responseMimeType==='application/json'?JSON.stringify({text:'Resultado simulado.'}):'Resultado simulado.' }] } }] }
                    : { error: { message: 'Quota exceeded' } });
            } };
        },
    });
    vm.runInContext(source.replace(entry, 'globalThis.factories = __modules;'), context);
    const cache = {}, overrides = {};
    function load(id) {
        if (overrides[id]) return overrides[id];
        if (cache[id]) return cache[id].exports;
        const module = cache[id] = { exports: {} };
        assert.ok(context.factories[id], `Módulo ausente: ${id}`);
        context.factories[id](module, module.exports, load);
        return module.exports;
    }
    return { load, stored, trace, overrides };
}

for (const file of ['background.js', 'content.js']) {
    test(`${file}: leitura seletiva preserva todos os aliases legados sem carregar logs/histórico`, async () => {
        const raw = {
            apiKey: 'fake-key', activeAgentId: 'translator', customAgents: [{ metadata: { id: 'custom-original' } }],
            audioSettings: { volume: .7, preferredVoice: 'Kore' }, modelSettings: { ttsModelId: 'gemini-3.8-flash-tts' },
            uiPreferences: { shortcuts: { readSelection: 'Alt+R' } },
            logs: { items: [{ message: 'x'.repeat(100000) }] }, history: { recentItems: [{ previewText: 'y'.repeat(100000) }] },
        };
        const env = createBundle(file, raw);
        const storage = env.load('extension/src/services/storage/chromeStorageAdapter.ts').chromeStorage;
        const settings = env.load('shared/constants/defaultSettings.ts');
        const expected = settings.migrateLegacyStorage(raw);
        const namespaces = ['api', 'agents', 'audio', 'models', 'ui'];
        const actual = await storage.getMany(namespaces);
        for (const namespace of namespaces)
            assert.equal(JSON.stringify(actual[namespace]), JSON.stringify(expected[namespace]));
        assert.equal(env.trace.reads.length, 1);
        assert.ok(!env.trace.reads[0].some(key => ['logs', 'history'].includes(key)));
        env.stored.api = { apiKey: 'new-fake-key' };
        assert.equal((await storage.get('api')).apiKey, 'new-fake-key');
    });

    test(`${file}: logs simultâneos preservam ordem, limite e todos os eventos recentes`, async () => {
        const env = createBundle(file, { logs: { maxEntries: 5, enabled: true, items: [] } });
        const logger = env.load('extension/src/services/diagnosticLogger.ts');
        await Promise.all(Array.from({ length: 10 }, (_, i) => logger.logDiagnostic({ level: 'info', source: 'TTS', operation: 'EVENT_' + i, message: 'Evento ' + i })));
        assert.deepEqual(Array.from(env.stored.logs.items, item => item.operation), ['EVENT_9', 'EVENT_8', 'EVENT_7', 'EVENT_6', 'EVENT_5']);
        assert.equal(env.stored.logs.maxEntries, 5);
        assert.equal(env.trace.reads.length, 10);
        assert.equal(env.trace.writes.length, 10);
        await Promise.all([
            logger.logDiagnostic({ level: 'info', source: 'TTS', operation: 'BEFORE_CLEAR', message: 'Antes' }),
            logger.clearDiagnosticLogs(),
            logger.logDiagnostic({ level: 'info', source: 'TTS', operation: 'AFTER_CLEAR', message: 'Depois' }),
        ]);
        assert.deepEqual(Array.from(env.stored.logs.items, item => item.operation), ['AFTER_CLEAR']);
        env.stored.logs.enabled = false;
        const writes = env.trace.writes.length;
        await logger.logDiagnostic({ level: 'info', source: 'TTS', operation: 'DISABLED', message: 'Desativado' });
        assert.equal(env.trace.writes.length, writes);
    });

    test(`${file}: falha de storage não prende atualizações seguintes nem perde a configuração`, async () => {
        const env = createBundle(file, { api: { apiKey: 'fake-key', apiKeys: ['fake-a', 'fake-b'], timeoutMs: 30000 } });
        const storage = env.load('extension/src/services/storage/chromeStorageAdapter.ts').chromeStorage;
        env.trace.failRead = true;
        const first = storage.setPartial('api', { timeoutMs: 40000 });
        const second = storage.setPartial('api', { timeoutMs: 45000 });
        await assert.rejects(first, error => /Falha simulada/.test(error.message));
        await second;
        assert.equal(env.stored.api.timeoutMs, 45000);
        assert.deepEqual(Array.from(env.stored.api.apiKeys), ['fake-a', 'fake-b']);
        assert.equal(env.stored.api.apiKey, 'fake-key');
    });
}

test('TTS Live encaminha uma vez texto e chaves, sem requisição unary', async () => {
    const keys = Array.from({ length: 9 }, (_, i) => 'fake-key-' + i);
    const env = createBundle('background.js', { api: { apiKeys: keys }, logs: { enabled: true, items: [] } });
    const calls = [];
    const playback = env.load('extension/src/services/backgroundPlayback.ts');
    playback.handlePlaybackCommand = async payload => { calls.push(payload); return { success: true, blocks: 3 }; };
    const text = 'Texto inteiro com ação 😀.\n'.repeat(500);
    const router = env.load('extension/src/background/messageRouter.ts');
    const result = await router.handleExtensionMessage({ type: 'TTS_REQUEST', payload: { text, agentId: 'narrator' } }, {});
    assert.equal(result.success, true);
    assert.equal(result.data.live, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].operation, 'TTS_LIVE_START');
    assert.equal(calls[0].text, text);
    assert.deepEqual(Array.from(calls[0].apiKeys), keys);
    assert.equal(calls[0].modelId, 'gemini-3.8-live');
    assert.equal(env.trace.requests.length, 0);
    assert.equal(env.trace.reads.filter(keys=>keys.includes('api')).length, 1);
});

test('popup monta painel compartilhado sem injetar scripts nem iniciar ações na página', async () => {
    const elements = Object.fromEntries(['status', 'read', 'dictate', 'popup-tools', 'globalTasks', 'settings', 'hud-transparency', 'hud-transparency-value', 'hud-content-transparency', 'hud-content-transparency-value'].map(id => [id, { value: 'narrator', append() {}, replaceChildren() {}, setAttribute() {} }]));
    const trace = { waits: 0, sends: 0, reads: [] };
    const track={children:[],addEventListener(){}};
    elements['popup-agents']={querySelector:()=>track,querySelectorAll:()=>[]};
    elements.status.textContent='';
    const context = vm.createContext({
        document: { documentElement: { style: { setProperty() {} } }, querySelector: selector => elements[selector.slice(1)], createElement: () => ({ append() {} }) },
        Option: function() {},PopupShortcuts:{mount:()=>()=>{}},
        GlobalHud:{AGENTS:[['narrator','Narrador Fluido']]},PopupControls:{mount:()=>({destroy(){}})},window:{addEventListener(){}},
        setTimeout(callback) { trace.waits++; callback(); },
        chrome: {
            storage: { local: { async get(keys) { trace.reads.push(Array.from(keys)); return { api: { apiKey: 'fake-key' }, agents: { customAgents: [], activeAgentId: 'narrator' } }; } }, onChanged: { addListener() {} } },
            tabs: { async query() { return [{ id: 1, url: 'https://example.test' }]; }, async sendMessage() { if (++trace.sends === 1) throw new Error('Script ausente'); } },
            scripting: { async insertCSS() {}, async executeScript() {} }, runtime: {async sendMessage(message){assert.equal(message.type,'AGENT_SELECTION_GET');return{success:true,agents:[]};},onMessage:{addListener(){},removeListener(){}},openOptionsPage() {} },
        },
    });
    vm.runInContext(fs.readFileSync(path.join(bundleRoot, 'popup.js'), 'utf8'), context);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(elements.read.onclick, undefined);
    assert.equal(elements.dictate.onclick, undefined);
    assert.equal(trace.sends, 0);
    assert.equal(trace.waits, 0);
    assert.equal(elements.status.textContent, '');
    assert.deepEqual(trace.reads, [['hudTransparency', 'hudContentTransparency']]);
});

test('STT unary legado fica desativado por padrão', async () => {
    const env = createBundle('background.js', { api: { apiKey: 'fake-primary' } });
    const router = env.load('extension/src/background/messageRouter.ts');
    const response = await router.handleExtensionMessage({ type: 'STT_TRANSCRIBE_REQUEST', payload: { agentId: 'narrator', audioBase64: 'YXVkaW8=' } }, {});
    assert.equal(response.success, false);
    assert.equal(env.trace.requests.length, 0);
});
    test('Lens captura uma vez, envia o recorte via Live e retorna texto sem narração quando desativada', async () => {
        const env = createBundle('background.js', {
            api: { apiKey: 'fake-primary', apiKeys: ['fake-configured'] },
            agents: { customAgents: [{
                metadata: { id: 'custom-original' },
                instructions: { sttFormattingInstruction: 'Mantenha meus termos.', lensInspectionInstruction: 'Descreva as legendas.' },
                modelPreferences: { sttModelId: 'gemini-3.1-flash-lite', visionModelId: 'gemini-3.1-flash-lite' },
            }] },
        });
        env.overrides['extension/src/services/backgroundPlayback.ts']={hasDocument:async()=>false,handlePlaybackCommand:async()=>({success:true})};
        const router = env.load('extension/src/background/messageRouter.ts');
        const response = await router.handleExtensionMessage({ type: 'LENS_ANALYZE_REQUEST', payload: {
            agentId: 'custom-original', mode: 'interpret', narrate: false,
        } }, { tab: { id: 1 } });
        assert.equal(response.success, true);
        assert.equal(response.data, 'Recibo simulado.');
        assert.equal(env.trace.requests.length, 0);
        assert.equal(env.trace.captures, 1);
        assert.equal(env.trace.live.length, 1);
        const [connection] = env.trace.live;
        assert.equal(connection.key, 'fake-configured');
        assert.equal(connection.setup.model, 'models/gemini-3.8-live-extended-thinking');
        const [image, instruction] = connection.clientContent.turns[0].parts;
        assert.deepEqual(image.inlineData, {mimeType: 'image/jpeg', data: 'aW1hZ2Vt'});
        assert.match(instruction.text, /Descreva as legendas\./);
        assert.equal(env.trace.reads.filter(keys => keys.includes('api') && keys.includes('audio')).length, 1);
    });
