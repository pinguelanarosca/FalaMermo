(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./live-config.js'));
    else root.LensLive = factory(root.LiveConfig);
})(globalThis, function (config) {
    'use strict';

    const ENDPOINT = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
    function providerError({code, status, message = '', details} = {}, interpretation = false) {
        const info = Array.isArray(details) ? details : [];
        const text = [status, message, ...info.map(detail => detail?.reason)].join(' ');
        let httpStatus = Number.isInteger(code) && code >= 400 && code <= 599 ? code : undefined;
        if (/API_KEY_INVALID|invalid api key|api key (?:not valid|expired)|unauthenticated/i.test(text)) httpStatus = 401;
        else if (/resource_exhausted|quota|rate[ _-]?limit|too many requests/i.test(text)) httpStatus = 429;
        else if (/not_found|not found|not supported|not (?:enabled|available)/i.test(text)) httpStatus = 404;
        else if (/permission_denied|permission denied|not authorized|not allowed/i.test(text)) httpStatus = 403;
        else if (/invalid_argument|invalid argument/i.test(text)) httpStatus = 400;

        const description = {
            400: interpretation ? 'O Gemini rejeitou a solicitação de interpretação.' : 'O Gemini rejeitou a solicitação visual.',
            401: 'O Gemini rejeitou a chave.',
            403: interpretation ? 'A chave não tem permissão para usar o interpretador Live.' : 'A chave não tem permissão para usar o Lens Live.',
            404: interpretation ? 'O Extended Thinking está indisponível para esta chave.' : 'O modelo obrigatório do Lens Live está indisponível para esta chave.',
            429: 'Limite ou cota do Gemini atingido.',
        }[httpStatus] || 'A conexão Gemini Live terminou antes de concluir a análise.';
        const retryAfter = info.find(detail => detail?.['@type'] === 'type.googleapis.com/google.rpc.RetryInfo')?.retryDelay;
        const seconds = /^\d+(?:\.\d+)?s$/.test(retryAfter)
            ? parseFloat(retryAfter)
            : Number(text.match(/\bretry (?:in|after)\s+(\d+(?:\.\d+)?)\s*s\b/i)?.[1]);
        const retryAfterMs = Number.isFinite(seconds) ? Math.ceil(seconds * 1000) : null;
        return Object.assign(new Error(description), {httpStatus, retryAfterMs});
    }

    async function analyze({key, imageBase64, mimeType = 'image/jpeg', instruction, selectionMode, outputLanguage, literalDirections, signal}) {
        const literal = selectionMode !== 'interpret';
        const text = config.buildLensInstruction({selectionMode, outputLanguage, instruction, literalDirections});
        const setup = {
            model: 'models/' + config.eligibleModels('lens')[0],
            generationConfig: {responseModalities: ['AUDIO'], thinkingConfig: {thinkingLevel: 'LOW'}},
            outputAudioTranscription: {},
        };
        const clientContent = {
            turns: [{role: 'user', parts: [{inlineData: {mimeType, data: imageBase64}}, {text}]}],
            turnComplete: true,
        };
        const result = await request({key, setup, clientContent, signal});
        return literal && normalizeNoText(result) === normalizeNoText(config.LENS_NO_TEXT) ? '' : result;
    }

    function interpretText({key, text, instruction, signal}) {
        const setup = config.buildLiveSessionConfig({
            modelId: config.DEFAULTS.lensModelId,
            systemInstruction: instruction,
            outputTranscription: true,
        }).setup;
        const clientContent = {turns: [{role: 'user', parts: [{text}]}], turnComplete: true};
        return request({key, setup, clientContent, signal, interpretation: true});
    }

    function request({key, setup, clientContent, signal, interpretation = false}) {
        signal?.throwIfAborted();
        const subject = interpretation ? 'O Gemini Live' : 'O Gemini Lens Live';
        return new Promise((resolve, reject) => {
            let socket;
            try {
                socket = new WebSocket(ENDPOINT + '?key=' + encodeURIComponent(key));
                socket.binaryType = 'arraybuffer';
            } catch {
                reject(providerError(undefined, interpretation));
                return;
            }

            let settled = false;
            let sent = false;
            let receiving = Promise.resolve(), progressTimer;
            const modelText = [];
            const spokenText = [];
            const decoder = new TextDecoder();
            function finish(error, result) {
                if (settled) return;
                settled = true;
                clearTimeout(progressTimer);
                signal?.removeEventListener('abort', abort);
                socket.onopen = socket.onmessage = socket.onclose = null;
                if (socket.readyState < 2) socket.close();
                if (error) reject(error);
                else resolve(result);
            }
            function watchProgress(phase) {
                clearTimeout(progressTimer);
                progressTimer=setTimeout(()=>finish(Object.assign(
                    Error('Timeout Lens Live na fase '+phase+'.'),{code:'LENS_'+phase+'_TIMEOUT'})),10_000);
            }
            const abort = () => finish(signal.reason);
            function send(message) {
                try { socket.send(JSON.stringify(message)); } catch { finish(providerError(undefined, interpretation)); }
            }
            function receive(data) {
                if (settled) return;
                const packet = JSON.parse(typeof data === 'string' ? data : decoder.decode(data));
                if (packet.error) {
                    finish(providerError(packet.error, interpretation));
                    return;
                }
                if (packet.setupComplete && !sent) {
                    sent = true;
                    watchProgress('FIRST_RESULT');
                    send({clientContent});
                }
                const content = packet.serverContent;
                if (!sent || !content) return;
                if (content.outputTranscription?.text || content.modelTurn?.parts?.some(part=>part.text&&!part.thought))watchProgress('PROGRESS');
                if (content.interrupted || (content.turnComplete && content.interactionStatus === 'IN_PROGRESS')) {
                    modelText.length = spokenText.length = 0;
                    if (content.interactionStatus !== 'IDLE') return;
                } else {
                    for (const part of content.modelTurn?.parts || []) {
                        if (!part.thought && typeof part.text === 'string') modelText.push(part.text);
                    }
                    if (typeof content.outputTranscription?.text === 'string') spokenText.push(content.outputTranscription.text);
                }
                if (content.interactionStatus !== 'IDLE') return;
                // Texto explícito mantém a formatação. As modalidades podem representar a mesma resposta.
                const explicit = modelText.join('');
                const result = explicit.trim() ? explicit : spokenText.join('');
                if (!result.trim()) finish(new Error(subject + ' encerrou a interação sem retornar texto.'));
                else finish(null, interpretation ? result : result.trim());
            }
            function enqueue(work) {
                receiving = receiving.then(work).catch(() => {
                    finish(new Error(subject + ' enviou uma resposta inválida.'));
                });
            }
            signal?.addEventListener('abort', abort, {once: true});
            watchProgress('CONNECT');
            socket.onopen = () => {watchProgress('SETUP');send({setup});};
            socket.onmessage = ({data}) => enqueue(async () => {
                if (settled) return;
                receive(typeof Blob !== 'undefined' && data instanceof Blob ? await data.arrayBuffer() : data);
            });
            socket.onclose = ({reason}) => enqueue(() => finish(providerError({message: reason}, interpretation)));
        });
    }

    function normalizeNoText(value) {
        return value.toLocaleLowerCase('pt-BR').replace(/[^\p{L}\p{N}]/gu, '');
    }

    return {analyze, interpretText};
});
