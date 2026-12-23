(() => {
    'use strict';

    const labels = {
        readSelection: 'Narrar seleção',
        interpretSelection: 'Interpretar seleção',
        startDictation: 'Iniciar/parar ditado',
        togglePause: 'Play/Pause',
        lensSelection: 'Seleção Gemini Lens',
        toggleHud: 'Mostrar/ocultar HUD',
    };

    // The page shortcut matcher treats Ctrl and the platform Meta key alike.
    function signature(binding, native = false) {
        if (typeof binding !== 'string' || !binding) return '';
        const parts = binding.toLowerCase().split('+').map(part => part.trim());
        let key = parts.pop().replace(/^(?:key(?=[a-z]$)|digit(?=\d$))/, '');
        if (!key) return '';
        if (key === 'espaço') key = 'space';
        if (key === 'break') key = 'pause';
        const modifiers = [
            parts.some(part => ['ctrl', 'control'].includes(part) ||
                (native && ['command', 'cmd', 'meta', 'macctrl'].includes(part))),
            parts.includes('alt') || (native && parts.includes('option')),
            parts.includes('shift'),
        ].map(Number).join('');
        return modifiers + ':' + key;
    }

    function fromKeyEvent(event) {
        const {key, code} = event;
        if (event.isComposing || !key ||
            ['Control', 'Alt', 'AltGraph', 'Meta', 'Shift', 'CapsLock', 'NumLock', 'ScrollLock',
                'Dead', 'Process', 'Unidentified'].includes(key)) return '';

        let name = key;
        if (key === ' ') name = 'Space';
        else if (/^Key[A-Z]$/.test(code)) name = code.slice(3);
        else if (key === '+') name = code;
        else if (key.length === 1) name = key.toUpperCase();
        if (!name || name.includes('+')) return '';
        return [(event.ctrlKey || event.metaKey) && 'Ctrl', event.altKey && 'Alt',
            event.shiftKey && 'Shift', name].filter(Boolean).join('+');
    }

    function mount(panel) {
        const list = panel.querySelector('#shortcutList');
        const reset = panel.querySelector('#resetShortcuts');
        const status = panel.querySelector('#shortcutStatus');
        const buttons = new Map();
        let shortcuts;
        let capturing;
        let saving = false;
        let revision = 0;

        function render() {
            reset.disabled = !shortcuts;
            for (const [key, {button, value}] of buttons) {
                const active = capturing === key;
                button.disabled = !shortcuts;
                button.toggleAttribute('data-capturing', active);
                value.textContent = active ? 'Pressione as teclas…' : shortcuts?.[key] || 'Gravar';
            }
        }

        async function request(type, payload) {
            const reply = await chrome.runtime.sendMessage({type, payload});
            if (!reply?.success) throw Error(reply?.error || 'Não foi possível acessar os atalhos.');
            return reply;
        }

        function showError(error) {
            status.textContent = error.message;
        }

        async function reload() {
            const current = ++revision;
            const reply = await request('POPUP_SHORTCUTS_GET');
            if (current !== revision) return;
            shortcuts = reply.shortcuts;
            render();
        }

        async function save(payload) {
            capturing = undefined;
            saving = true;
            render();
            try {
                await request('POPUP_SHORTCUT_WRITE', payload);
                await reload();
                status.textContent = payload.reset ? 'Padrões restaurados.' : 'Atalho salvo.';
            } catch (error) {
                showError(error);
            } finally {
                saving = false;
            }
        }

        for (const [key, title] of Object.entries(labels)) {
            const button = document.createElement('button');
            const label = document.createElement('span');
            const value = document.createElement('span');
            button.type = 'button';
            button.className = 'popup-shortcut';
            button.dataset.shortcut = key;
            label.className = 'popup-shortcut-label';
            label.textContent = title;
            value.className = 'popup-shortcut-value';
            button.append(label, value);
            buttons.set(key, {button, value});
            list.append(button);

            button.onclick = () => {
                if (saving) return;
                capturing = key;
                status.textContent = '';
                button.focus();
                render();
            };
            button.onblur = () => {
                if (capturing !== key) return;
                capturing = undefined;
                render();
            };
            button.onkeydown = event => {
                if (capturing !== key || event.key === 'Tab') return;
                event.preventDefault();
                if (event.repeat) return;
                if (event.key === 'Escape') {
                    capturing = undefined;
                    render();
                    return;
                }
                const binding = fromKeyEvent(event);
                if (binding) void save({key, value: binding});
            };
        }

        reset.onclick = () => {
            if (saving) return;
            status.textContent = '';
            void save({reset: true});
        };
        const changed = (changes, area) => {
            if (area === 'local' && changes.ui) void reload().catch(showError);
        };
        chrome.storage.onChanged.addListener(changed);
        render();
        void reload().catch(showError);
        return () => chrome.storage.onChanged.removeListener(changed);
    }

    globalThis.PopupShortcuts = {labels, signature, mount};
})();
