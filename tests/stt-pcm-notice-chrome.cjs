'use strict';

const assert = require('node:assert/strict');

module.exports = async function ({content, evaluate, job, locate, attach, waitFor, base, page, call, press, target}) {
    const errorText = 'PCM aceito pelo WebSocket local sem transcrição conclusiva.';
    const send = (type, payload) => content(`chrome.runtime.sendMessage(${JSON.stringify({type, payload})})`);
    await content(`(() => {
        globalThis.fixturePcmNotices = [];
        const observer = new MutationObserver(changes => {
            for (const change of changes) {
                fixturePcmNotices.push(change.target.textContent, ...[...change.addedNodes].map(node => node.textContent));
            }
        });
        fixtureHud.querySelectorAll('.fm-global-message, #ext-preview').forEach(node =>
            observer.observe(node, {childList: true, characterData: true, subtree: true}));
    })()`);
    await evaluate(page.session, 'document.querySelector("textarea").focus()');
    await press();
    const jobId = await waitFor('STT gravando', () => content('fixtureStt.isRecording && fixtureStt.liveJobId'));
    const offscreen = await waitFor('documento offscreen', () => locate(base + 'offscreen.html'));
    const session = await attach(offscreen.targetId);
    await waitFor('PCM recebido pelo transporte do provedor simulado', () =>
        evaluate(session, 'fixtureSockets.some(socket => socket.fixtureSawPcm)'));
    await press();
    await waitFor('captura liberada', () => content('!fixtureStt.liveCapture'));
    const result = await waitFor('falha PCM na tarefa STT', async () => {
        const item = await job(jobId);
        return item?.status === 'error' && item;
    }, 120000);
    assert.equal(result.type, 'STT');
    assert.ok(result.error.includes(errorText), result.error);
    await waitFor('evento terminal processado na aba', () => content(`!fixtureStt.liveJobs.has(${JSON.stringify(jobId)})`));
    assert.equal(await evaluate(page.session, 'document.querySelector("textarea").value'), '');

    assert.equal((await send('HUD_GLOBAL_UI_SET', {visible: true, minimized: false})).success, true);
    assert.equal((await send('HUD_GLOBAL_COMMAND', {jobId, action: 'collapse', collapsed: true})).success, true);
    const card = `fixtureHud.querySelector(${JSON.stringify('[data-job-id="' + jobId + '"]')})`;
    const alert = `${card}.querySelector('[data-action=alert]')`;
    await waitFor('botão ! no cartão recolhido', () => content(
        `${card}?.dataset.collapsed === 'true' && !${alert}.hidden && ${alert}.title.includes(${JSON.stringify(errorText)})`));
    assert.equal(await content(`${alert}.textContent`), '!');
    const point = await content(`(() => {
        const rect = ${alert}.getBoundingClientRect();
        return {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2};
    })()`);
    for (const type of ['mousePressed', 'mouseReleased']) {
        await call('Input.dispatchMouseEvent', {type, ...point, button: 'left', clickCount: 1}, page.session);
    }
    await waitFor('detalhe PCM expandido', () => content(
        `${card}.dataset.collapsed === 'false' && ${card}.querySelector('.fm-global-note').textContent.includes(${JSON.stringify(errorText)})`));
    const notices = await content('fixturePcmNotices');
    assert.ok(notices.every(notice => !notice.includes(errorText) && !notice.includes('Erro STT')), JSON.stringify(notices));
    console.log('PASS PCM sem transcrição aparece no botão ! da tarefa sem aviso flutuante duplicado');

    const options = await target(base + 'options.html');
    const recovery = await waitFor('PCM retido na recuperação local', () => evaluate(options.session, `
        typeof SttRealtime !== 'undefined' && SttRealtime.recovery.list().then(items =>
            items.find(item => item.jobId === ${JSON.stringify(jobId)} && item.bytes > 0))
    `));
    assert.equal(recovery.state, 'incomplete');
    const wav = await evaluate(options.session, `SttRealtime.recovery.wave(${JSON.stringify(jobId)}).then(async ({blob}) => ({
        size: blob.size, header: await blob.slice(0, 4).text()
    }))`);
    assert.deepEqual(wav, {size: 44 + recovery.bytes, header: 'RIFF'});
    console.log('PASS PCM da mesma tarefa fica recuperável como WAV nas Opções');
};
