'use strict';
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const root = path.resolve(__dirname, '..');
const PUBLIC_VERSION = '1.0.11';
const runtimeFiles = [
    'diagnostics-trace-background.js', 'diagnostics-trace-controls.js', 'diagnostics-trace-export.js', 'diagnostics-trace-hooks.js', 'diagnostics-trace-producer.js', 'diagnostics-trace-schema.js', 'diagnostics-trace-store.js', 'diagnostics-trace-view.js', 'falamermo-animation-adapter.js', 'falamermo-animations.js',
    'diagnostics-runtime.js', 'diagnostics-background.js', 'diagnostics.html', 'diagnostics.css', 'diagnostics.js',
    'manifest.json', 'background.js', 'content.js', 'content.css',
    'agent-icons.js', 'popup.html', 'popup.css', 'popup-controls.js', 'popup-shortcuts.js', 'popup.js', 'options.html', 'options.js', 'options-glass.css', 'options-lab.js', 'options-activity.js', 'task.html', 'task.js',
    'offscreen.html', 'offscreen.js', 'lens-permission.html', 'lens-permission.js',
    'tts-config.js', 'tts-adaptive.js', 'live-config.js', 'live-session-manager.js', 'lens-live.js', 'selection-interpretation.js', 'page-interpretation.js', 'page-snapshot.js',
    'live-tts-diagnostics.js', 'live-stt-diagnostics.js', 'mic-capture-worklet.js', 'pcm-player-worklet.js',
    'global-jobs.js', 'global-hud.js', 'task-archive.js', 'dictation-runtime.js', 'stt-realtime.js', 'stt-scheduler.js',
    'stt-vad-client.js', 'stt-vad-host.js', 'stt-vad-worker.js',
    'vad-assets/dual.js', 'vad-assets/ten/ten_vad.js', 'vad-assets/ten/ten_vad.wasm', 'vad-assets/ten/LICENSE', 'vad-assets/ten/NOTICES', 'vad-assets/ten/SOURCE.txt', 'vad-assets/hybrid.js', 'vad-assets/rescue.js', 'vad-assets/model.onnx', 'vad-assets/LICENSES.txt',
    'vad-assets/ort.wasm.min.js', 'vad-assets/ort-wasm-simd-threaded.mjs', 'vad-assets/ort-wasm-simd-threaded.wasm',
    'icons/icon16.png', 'icons/icon48.png', 'icons/icon128.png',
];
function publicFiles() {
    return [...runtimeFiles, 'README.md', 'DIAGNOSTICS.md', '.gitignore', 'docs/RELEASE-v1.0.0.md', 'docs/RELEASE-v1.0.1.md', 'docs/RELEASE-v1.0.2.md', 'docs/RELEASE-v1.0.3.md', 'docs/RELEASE-v1.0.4.md', 'docs/RELEASE-v1.0.5.md', 'docs/RELEASE-v1.0.6.md', 'docs/RELEASE-v1.0.7.md', 'docs/RELEASE-v1.0.8.md', 'docs/RELEASE-v1.0.11.md',
        'tools/verify-publication.cjs', 'tools/package-release.cjs',
        ...fs.readdirSync(path.join(root, 'tests')).filter(name =>
            name.endsWith('.test.cjs') || ['options-glass-chrome.cjs', 'options-controls-inventory.json', 'hud-border-states-chrome.cjs', 'hud-conflict-chrome.cjs', 'hud-interactions-chrome.cjs', 'hud-refinements-chrome.cjs', 'hud-rail-border-chrome.cjs', 'hud-adjustments-chrome.cjs', 'hud-transparency-chrome.cjs', 'hud-windows-chrome.cjs', 'hud-homologation-chrome.cjs', 'hud-glass-chrome.cjs', 'task-float-chrome.cjs', 'task-float-stt-chrome.cjs', 'task-float-drag-chrome.cjs', 'hud-audio-chrome-cases.cjs', 'diagnostics-chrome.cjs', 'pwa-hud-chrome.cjs', 'runtime-audit-chrome.cjs', 'stt-persistence-performance.cjs', 'translation-hud-chrome.cjs', 'selection-chrome.cjs', 'interpretation-chrome-cases.cjs', 'stt-editors-chrome.cjs', 'stt-react-fixture.cjs', 'stt-editors-browser.html', 'stt-continuous-browser.html', 'load-background.cjs', 'stt-audio-fixture.cjs', 'controls-chrome.cjs', 'funcional-08-chrome.cjs', 'global-pause-chrome.cjs', 'glass-stability-chrome.cjs', 'stt-recovery-storage-chrome.cjs', 'stt-ghost-chrome-cases.cjs', 'stt-websocket-transport-chrome.cjs', 'stt-finalization-chrome.cjs', 'stt-integrity-chrome.cjs', 'stt-queue-integrity-chrome.cjs', 'stt-audio-ack-chrome.cjs', 'stt-pcm-notice-chrome.cjs', 'hud-quick-chrome.cjs', 'popup-glass-chrome-cases.cjs', 'stt-vad-chrome-cases.cjs', 'stt-latency-chrome-cases.cjs', 'vad-go-sintetico.pcm', 'vad-oh-sintetico.pcm', 'audio-controls-browser.html', 'audio-controls-browser.js', 'stt-native-browser.html', 'AUDIO-CONTROLS.md'].includes(name)).map(name => 'tests/' + name)].sort();
}
const secretRules = [
    ['Google API key', /AIza[0-9A-Za-z_-]{35}/g],
    ['GitHub token', /(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})/g],
    ['Private key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g],
    ['AWS access key', /(?:AKIA|ASIA)[A-Z0-9]{16}/g],
    ['OpenAI token', /sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}/g],
    ['Credential in URL', /https?:\/\/[^\s/'"<>:]+:[^\s/'"<>@]+@/g],
    ['Bearer token literal', /Bearer\s+[A-Za-z0-9_.-]{32,}/g],
];
function verify(directory = root, files = publicFiles(), {syntax = true} = {}) {
    const selected = new Set(files);
    const findings = [];
    for (const file of files) {
        if (file.startsWith('/') || file.split('/').includes('..') || /(?:^|\/)(?:\.git|\.env[^/]*|\.aws|\.codex|\.agents|node_modules)(?:\/|$)|\.(?:env|log|pem|key|zip)$/i.test(file))
            throw Error('Arquivo proibido na publicação: ' + file);
        const absolute = path.join(directory, file), stat = fs.lstatSync(absolute);
        if (!stat.isFile() || stat.isSymbolicLink()) throw Error('Não é arquivo regular: ' + file);
        if (/\.(?:js|cjs|mjs|html|css|json|md|txt)$/.test(file) || file==='.gitignore') {
            const text = fs.readFileSync(absolute, 'utf8');
            for (const [rule, pattern] of secretRules) {
                pattern.lastIndex = 0;
                for (const match of text.matchAll(pattern)) findings.push({file, line: text.slice(0, match.index).split('\n').length, rule});
            }
        }
        if (syntax && /\.(?:js|cjs|mjs)$/.test(file)) {
            const checked = cp.spawnSync(process.execPath, ['--check', absolute], {encoding: 'utf8'});
            if (checked.status !== 0) throw Error('Sintaxe JavaScript inválida: ' + file);
        }
    }
    if (findings.length) {
        // Nunca inclui os valores encontrados. Suspende a publicação até revisão.
        throw Error('Possíveis segredos: ' + JSON.stringify(findings));
    }
    const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'manifest.json'), 'utf8'));
    if (manifest.manifest_version !== 3 || !/^\d+(\.\d+){0,3}$/.test(manifest.version)) throw Error('Manifest inválido');
    if (manifest.version !== PUBLIC_VERSION) throw Error('Versão do manifest deve corresponder à versão pública ' + PUBLIC_VERSION);
    for (const file of runtimeFiles.filter(name => name.startsWith('vad-assets/'))) {
        if (!selected.has(file) || fs.statSync(path.join(directory,file)).size === 0) throw Error('Dependência VAD ausente ou vazia: '+file);
    }
    const wasm=fs.readFileSync(path.join(directory,'vad-assets/ort-wasm-simd-threaded.wasm'));
    if (!wasm.subarray(0,8).equals(Buffer.from([0,97,115,109,1,0,0,0]))) throw Error('Cabeçalho WASM inválido');
    if (manifest.background?.type !== 'module') throw Error('Background deve permanecer módulo');
    const resources = [manifest.background.service_worker, manifest.action.default_popup, manifest.options_page,
        ...Object.values(manifest.icons || {}), ...Object.values(manifest.action.default_icon || {}),
        ...manifest.content_scripts.flatMap(item => [...item.js, ...(item.css || [])]),
        ...manifest.web_accessible_resources.flatMap(item => item.resources)];
    for (const file of files) {
        if (file.endsWith('.html')) {
            const html = fs.readFileSync(path.join(directory, file), 'utf8');
            for (const match of html.matchAll(/(?:src|href)=["']([^"']+)["']/g)) {
                if (!/^(?:https?:|#|data:)/.test(match[1])) resources.push(match[1].startsWith('/') ? match[1].slice(1) : path.posix.join(path.posix.dirname(file), match[1]));
            }
        }
        if (file.endsWith('.js')) {
            const code = fs.readFileSync(path.join(directory, file), 'utf8');
            for (const match of code.matchAll(/getURL\(['"]([^'"]+)['"]\)/g)) resources.push(match[1]);
            for (const match of code.matchAll(/^import\s+['"]\.\/([^'"]+)['"]/gm)) resources.push(match[1]);
        }
    }
    for (const resource of resources) if (!selected.has(resource)) throw Error('Recurso ausente: ' + resource);
    return {files: files.length, javascript: files.filter(file => /\.(?:js|cjs|mjs)$/.test(file)).length,
        manifestVersion: manifest.version, manifestName: manifest.name, secretFindings: 0, referencesChecked: resources.length};
}
module.exports = {root, PUBLIC_VERSION, runtimeFiles, publicFiles, verify};
if (require.main === module) {
    try { console.log(JSON.stringify(verify(), null, 2)); }
    catch (error) { console.error(error.message); process.exitCode = 1; }
}
