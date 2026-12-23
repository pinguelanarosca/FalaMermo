const $ = selector => document.querySelector(selector);
const status = $('#status');

function bindTransparency(id, key) {
    const input = $('#' + id);
    const output = $('#' + id + '-value');
    const render = raw => {
        const level = Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : 50;
        input.value = String(level);
        output.textContent = input.value + '%';
        input.setAttribute('aria-valuetext', output.textContent);
    };
    input.oninput = async () => {
        const value = Number(input.value);
        render(value);
        status.textContent = '';
        try { await chrome.storage.local.set({[key]: value}); }
        catch {
            status.textContent = 'Não foi possível salvar a transparência.';
            await reloadPreference(key, render);
        }
    };
    return render;
}

async function reloadPreference(key, render) {
    try { render((await chrome.storage.local.get(key))[key]); } catch {}
}

function mountAgentCarousel(panel) {
    const track = panel.querySelector('.popup-agent-cards');
    const arrows = [...panel.querySelectorAll('[data-agent-step]')];
    const cards = [...track.children].map((button, index) => {
        const icon = document.createElement('span');
        const name = document.createElement('span');
        icon.className = 'popup-agent-icon';
        name.className = 'popup-agent-name';
        if (index === 1) name.setAttribute('aria-live', 'polite');
        button.append(icon, name);
        return {button, icon, name, step: index - 1};
    });
    let selection;
    let revision = 0;
    let saving = false;
    let destroyed = false;
    let gesture;
    let suppressClick = false;

    function agentAt(step) {
        if (!selection) return;
        const {agents, activeAgentId} = selection;
        const index = agents.findIndex(agent => agent.id === activeAgentId);
        if (index < 0) return;
        return agents[(index + step + agents.length) % agents.length];
    }

    function render() {
        for (const {button, icon, name, step} of cards) {
            const agent = agentAt(step);
            if (!agent) continue;
            button.dataset.agentId = agent.id;
            const label = agent.name || agent.id;
            if (name.textContent !== label) name.textContent = label;
            button.title = label;
            button.disabled = false;
            const color = agent.isBuiltIn ? '' : (/^#[0-9a-f]{6}$/i.test(agent.color || '') ? agent.color : '#7dd3fc');
            button.style.setProperty('--agent-color', color);
            renderAgentIcon(icon, agent.icon || 'Bot');
        }
        for (const arrow of arrows) arrow.disabled = selection.agents.length < 2;
    }

    async function refresh() {
        const request = ++revision;
        try {
            const reply = await chrome.runtime.sendMessage({type: 'AGENT_SELECTION_GET'});
            if (destroyed || request !== revision) return;
            if (!reply?.success) throw Error();
            selection = reply;
            render();
        } catch {
            if (!destroyed && request === revision) status.textContent = 'Não foi possível ler os agentes.';
        }
    }

    async function move(step) {
        const agent = agentAt(step);
        if (destroyed || saving || !agent || agent.id === selection.activeAgentId) return;
        saving = true;
        status.textContent = '';
        try {
            const reply = await chrome.runtime.sendMessage({type: 'AGENT_SELECTION_SET', payload: {id: agent.id}});
            if (!reply?.success) throw Error(reply?.error || 'Não foi possível alterar o agente.');
        } catch (error) {
            if (!destroyed) status.textContent = error.message || 'Não foi possível alterar o agente.';
        } finally {
            if (!destroyed) await refresh();
            saving = false;
        }
    }

    for (const arrow of arrows) arrow.onclick = () => void move(Number(arrow.dataset.agentStep));
    for (const {button, step} of cards) button.onclick = () => void move(step);
    panel.onkeydown = event => {
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        void move(event.key === 'ArrowLeft' ? -1 : 1);
    };
    track.onpointerdown = event => {
        if (!event.isPrimary || event.button !== 0) return;
        suppressClick = false;
        gesture = {id: event.pointerId, x: event.clientX, y: event.clientY};
    };
    track.onpointermove = event => {
        if (event.pointerId !== gesture?.id || track.hasPointerCapture(event.pointerId)) return;
        const dx = Math.abs(event.clientX - gesture.x);
        if (dx >= 8 && dx > Math.abs(event.clientY - gesture.y)) track.setPointerCapture(event.pointerId);
    };
    track.onpointerup = event => {
        if (event.pointerId !== gesture?.id) return;
        const dx = event.clientX - gesture.x;
        const dy = event.clientY - gesture.y;
        gesture = null;
        if (Math.abs(dx) < 24 || Math.abs(dx) <= Math.abs(dy)) return;
        suppressClick = true;
        void move(dx < 0 ? 1 : -1);
    };
    track.onpointercancel = track.onlostpointercapture = () => { gesture = null; };
    track.addEventListener('click', event => {
        if (suppressClick && event.detail !== 0) {
            suppressClick = false;
            event.stopPropagation();
        }
    }, true);

    function changed(changes, area) {
        if (area === 'local' && changes.agents) void refresh();
    }
    chrome.storage.onChanged.addListener(changed);
    void refresh();
    return () => {
        destroyed = true;
        chrome.storage.onChanged.removeListener(changed);
    };
}

const preferences = {};

const seen = new Set();
function updatePreferences(changes, area) {
    if (area !== 'local') return;
    for (const [key, render] of Object.entries(preferences)) {
        if (!changes[key]) continue;
        seen.add(key);
        render(changes[key].newValue);
    }
}
chrome.storage.onChanged.addListener(updatePreferences);

const globalControls = PopupControls.mount($('#globalTasks'), $('#popup-tools'), message => chrome.runtime.sendMessage(message));
const destroyAgentCarousel = mountAgentCarousel($('.popup-agents'));
const destroyShortcuts = PopupShortcuts.mount($('#popup-shortcuts'));

$('#settings').onclick = async () => {
    try { await chrome.runtime.openOptionsPage(); }
    catch { status.textContent = 'Não foi possível abrir as Opções.'; }
};

window.addEventListener('pagehide', () => {
    destroyAgentCarousel();
    destroyShortcuts();
    globalControls.destroy();
    chrome.storage.onChanged.removeListener(updatePreferences);
}, {once: true});

chrome.storage.local.get(Object.keys(preferences)).then(saved => {
    for (const [key, render] of Object.entries(preferences)) if (!seen.has(key)) render(saved[key]);
}).catch(() => { status.textContent = 'Não foi possível ler as preferências. Reabra o Popup.'; });
