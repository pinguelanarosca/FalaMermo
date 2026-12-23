'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {analyze} = require('../lens-live.js');

const NativeWebSocket = globalThis.WebSocket;
const sockets = [];
const tick = () => new Promise(resolve => setImmediate(resolve));

class Socket {
    readyState = 0;
    sent = [];
    constructor(url) {
        this.url = new URL(url);
        sockets.push(this);
        queueMicrotask(() => { this.readyState = 1; this.onopen?.(); });
    }
    send(raw) { this.sent.push(JSON.parse(raw)); }
    message(packet) { this.onmessage?.({data: JSON.stringify(packet)}); }
    content(content) { this.message({serverContent: content}); }
    close() { this.readyState = 3; }
}

test.beforeEach(() => {
    sockets.length = 0;
    globalThis.WebSocket = Socket;
});
test.afterEach(() => { globalThis.WebSocket = NativeWebSocket; });

async function round(options = {}) {
    const pending = analyze({key: 'fixture-key', imageBase64: '/9j/2Q==', selectionMode: 'literal', ...options});
    const [socket] = sockets;
    await tick();
    assert.equal(socket.sent.length, 1, 'o recorte aguarda confirmação de setup');
    socket.message({setupComplete: {}});
    socket.message({setupComplete: {}});
    await tick();
    assert.equal(socket.sent.length, 2, 'o recorte é enviado uma vez por chave');
    return {socket, pending};
}

test('envia JPEG e instrução literal sem schema e ignora falas intermediárias', async () => {
    const {socket, pending} = await round();
    const [{setup}, {clientContent}] = socket.sent;
    assert.equal(socket.url.hostname, 'generativelanguage.googleapis.com');
    assert.equal(socket.url.searchParams.get('key'), 'fixture-key');
    assert.deepEqual(setup, {
        model: 'models/gemini-3.8-live-extended-thinking',
        generationConfig: {responseModalities: ['AUDIO'], thinkingConfig: {thinkingLevel: 'LOW'}},
        outputAudioTranscription: {},
    });
    assert.equal(clientContent.turnComplete, true);
    const [{inlineData}, {text}] = clientContent.turns[0].parts;
    assert.deepEqual(inlineData, {mimeType: 'image/jpeg', data: '/9j/2Q=='});
    assert.match(text, /quebras de linha/);
    let completed = false;
    void pending.then(() => { completed = true; });
    socket.content({outputTranscription: {text: 'Vou analisar a imagem.'}});
    socket.content({turnComplete: true, interactionStatus: 'IN_PROGRESS'});
    socket.content({modelTurn: {parts: [{thought: true, text: 'Raciocínio interno'}, {inlineData: {data: 'AA=='}}]}});
    socket.content({inputTranscription: {text: 'Entrada irrelevante'}, outputTranscription: {text: 'RECIBO\n'}});
    socket.content({generationComplete: true, turnComplete: true});
    await tick();
    assert.equal(completed, false);
    socket.onmessage({data: new Blob([JSON.stringify({serverContent: {outputTranscription: {text: 'TOTAL R$ 42,50'}}})])});
    socket.content({turnComplete: true, interactionStatus: 'IDLE'});
    socket.onclose({reason: 'transporte encerrou'});
    assert.equal(await pending, 'RECIBO\nTOTAL R$ 42,50');
    assert.equal(socket.readyState, 3);
});

test('Interpretação usa a instrução da persona e prefere texto visível aos mesmos dados falados', async () => {
    const {socket, pending} = await round({selectionMode: 'interpret', instruction: 'Explique o recibo em duas linhas.'});
    assert.match(socket.sent[1].clientContent.turns[0].parts[1].text, /^Explique o recibo em duas linhas\./);
    socket.content({outputTranscription: {text: 'valor dez reais'}, modelTurn: {parts: [{text: 'Valor: '}, {thought: true, text: 'oculto'}]}});
    socket.onmessage({data: new TextEncoder().encode(JSON.stringify({serverContent: {
        modelTurn: {parts: [{text: 'R$ 10\nCódigo A-2'}]}, interactionStatus: 'IDLE',
    }})).buffer});
    assert.equal(await pending, 'Valor: R$ 10\nCódigo A-2');
});

test('ausência de texto explícita conclui OCR, mas um turno vazio é falha', async () => {
    const empty = await round();
    empty.socket.content({outputTranscription: {text: 'Fala Mermo, nenhum texto legível no recorte!'}, interactionStatus: 'IDLE'});
    assert.equal(await empty.pending, '');
    sockets.length = 0;
    const absent = await round();
    absent.socket.content({turnComplete: true, interactionStatus: 'IDLE'});
    await assert.rejects(absent.pending, /sem retornar texto/);
});

test('cota usa RetryInfo com erro sanitizado', async () => {
    const {socket, pending} = await round();
    socket.message({error: {code: 8, status: 'RESOURCE_EXHAUSTED', message: 'fixture-key e recorte', details: [
        {'@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '4.25s'},
    ]}});
    await assert.rejects(pending, error => error.httpStatus === 429 && error.retryAfterMs === 4250 && !error.message.includes('fixture-key'));
    assert.equal(socket.readyState, 3);
});

test('fechamento por quota aplica a espera informada sem expor o motivo bruto', async () => {
    const {socket, pending} = await round();
    socket.readyState = 3;
    socket.onclose({reason: 'Quota exceeded. Please retry in 14.5s. fixture-key'});
    await assert.rejects(pending, error => error.httpStatus === 429 && error.retryAfterMs === 14500 && !error.message.includes('fixture-key'));
});

test('cancelamento fecha o socket e ignora resposta em trânsito', async () => {
    const controller = new AbortController();
    const {socket, pending} = await round({signal: controller.signal});
    socket.content({outputTranscription: {text: 'Resposta atrasada.'}, interactionStatus: 'IDLE'});
    controller.abort();
    await assert.rejects(pending, {name: 'AbortError'});
    assert.equal(socket.readyState, 3);
    assert.equal(socket.onmessage, null);
    await assert.rejects(analyze({signal: controller.signal}), {name: 'AbortError'});
    assert.equal(sockets.length, 1);
});

test('Lens traduz no próprio turno Live de cada modo', async () => {
    for (const selectionMode of ['literal','interpret']) {
        sockets.length = 0;
        const {socket, pending}=await round({selectionMode,outputLanguage:'pt-BR',instruction:'Identify the receipt.'});
        const [{inlineData},{text}]=socket.sent[1].clientContent.turns[0].parts;
        assert.match(text,/português brasileiro/);
        assert.equal(inlineData.data,'/9j/2Q==');
        socket.content({outputTranscription:{text:'Recibo'},interactionStatus:'IDLE'});
        assert.equal(await pending,'Recibo');
    }
});
