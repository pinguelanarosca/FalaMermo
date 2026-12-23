(function () {
    'use strict';

    function mount(container, tools, send) {
        let state;
        const view = GlobalHud.mount(container, {
            panel: true,
            surface: 'popup',
            send,
            onState(next) {
                state = next;
                renderVisibility();
                renderPlayer();
            },
        });

        const root = container.querySelector('.fm-global-hud');
        const header = root.querySelector('.fm-global-head');
        const visibility = header.querySelector('.fm-global-toolbar button:nth-child(2)');
        const player = root.querySelector('.fm-global-player');
        const buttons = player.querySelector('.fm-global-player-buttons');
        const panic = header.querySelector('[data-action="panic"]');
        const toggle = buttons.querySelector('[data-action="toggle"]');
        const currentState = player.querySelector('.fm-global-player-state');
        const caption = container.ownerDocument.createElement('div');
        caption.className = currentState.className;
        currentState.replaceWith(caption);
        const seekNote = container.ownerDocument.createElement('div');
        seekNote.className = 'fm-global-seek-note';
        seekNote.textContent = 'Saltos de 5 s, até 60 s atrás. Sem busca por palavra.';
        player.querySelector('.fm-global-seek-note').replaceWith(seekNote);

        root.removeAttribute('aria-label');
        root.prepend(player);
        tools.prepend(visibility);
        buttons.append(panic);
        header.remove();
        root.querySelector('.fm-global-jobs').remove();
        root.querySelector('.fm-global-empty').remove();
        buttons.querySelector('[data-action="create"]').remove();
        panic.textContent = '■ Parar tudo';
        panic.setAttribute('aria-label', 'Parar tudo');

        const seek = [
            {button: buttons.querySelector('[data-action="previous"]'), icon: '◀◀ 5 s', label: 'Retroceder 5 segundos'},
            {button: buttons.querySelector('[data-action="next"]'), icon: '5 s ▶▶', label: 'Avançar 5 segundos'},
        ];
        for (const {button, icon} of seek) button.textContent = icon;

        const sliders = ['volume', 'playbackRate'].map(name => {
            const input = player.querySelector('[data-control="' + name + '"]');
            const output = container.ownerDocument.createElement('output');
            input.after(output);
            input.onblur = () => {
                // Atualiza o valor global que o renderizador mantém enquanto o slider tem foco.
                if (state) view.update({...state, revision: undefined});
            };
            return {name, input, output};
        });

        function renderVisibility() {
            const visible = Boolean(state?.visible);
            visibility.textContent = 'HUD';
            visibility.title = visible ? 'Ocultar HUD' : 'Mostrar HUD';
            visibility.setAttribute('aria-pressed', String(visible));
        }

        function renderPlayer() {
            const status = currentState.textContent.split(' · ').at(-1);
            const idle = status === 'Nenhuma tarefa ativa' || status === 'Selecione uma narração';
            const paused=state?.playback?.paused===true;
            const audio=(state?.jobs||[]).filter(job=>job.type==='TTS'||job.narration).map(job=>job.type==='STT'?job.narration:job);
            const playing=audio.some(job=>job.status==='playing'||job.status==='connecting'&&job.progress?.outputActive);
            caption.textContent = paused ? 'Pausa Global ativa' : idle ? 'Sem narração ativa' : status;
            player.dataset.playback = paused ? 'paused' : playing ? 'playing' : idle ? 'idle' : audio.some(job=>job.status==='paused') ? 'paused' : 'connecting';
            for (const {button, label} of seek) {
                button.setAttribute('aria-label', label);
                button.setAttribute('aria-description', button.disabled ? button.title : '');
            }
            for (const {name, input, output} of sliders) {
                const value = Number(input.value);
                const label = name === 'volume' ? Math.round(value * 100) + '%' : value.toLocaleString('pt-BR') + '×';
                output.textContent = label;
                input.setAttribute('aria-valuetext', label);
            }
        }

        // Adapta a apresentação do Popup sem mudar os controles ou o estado do HUD.
        const observer = new MutationObserver(renderPlayer);
        for (const node of [currentState, toggle]) observer.observe(node, {childList: true});
        for (const {button} of seek) observer.observe(button, {attributeFilter: ['title', 'disabled']});
        for (const {input} of sliders) observer.observe(input, {attributeFilter: ['title']});
        renderVisibility();
        renderPlayer();
        return {
            destroy() {
                observer.disconnect();
                visibility.remove();
                view.destroy();
            },
        };
    }

    globalThis.PopupControls = {mount};
})();
