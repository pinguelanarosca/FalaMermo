(() => {
    'use strict';

    const SVG = 'http://www.w3.org/2000/svg';
    const EXCLUDED = [
        'script', 'style', 'template', 'noscript', 'nav', 'aside', 'footer', 'form', 'input', 'textarea',
        'select', 'button', 'dialog', 'video', 'audio', 'object', 'embed', '[aria-hidden="true"]',
        '[role="navigation"]', '[role="menu"]', '[role="menubar"]', '[role="toolbar"]', '[role="dialog"]',
        '[role="button"]', '[role="textbox"]', '[role="search"]', '[role="complementary"]', '[hidden]',
        '[inert]', '[contenteditable]:not([contenteditable="false"])', '[data-private]', '[data-sensitive]',
        '.ad', '.ads', '.advertisement', '[data-ad-slot]', '#ext-tts-stt-host', '#ext-tts-stt-task-host',
    ].join(',');
    const MAX_IMAGE_EDGE = 1536;
    const MAX_IMAGE_DATA = 2 * 1024 * 1024;
    const MAX_SOURCE_BYTES = 24 * 1024 * 1024;
    // Deliberately below the REST inline request cap and Hydrogen's context window.
    const TEXT_PER_BATCH = 48_000;
    const IMAGE_DATA_PER_BATCH = 6 * 1024 * 1024;
    const IMAGES_PER_BATCH = 12;
    const IDLE_TIMEOUT = 270_000;
    const sessions = new Map();

    const tidy = value => (value || '').replace(/\s+/gu, ' ').trim();
    function safeLink(anchor) {
        try {
            const url = new URL(anchor.getAttribute('href'), anchor.baseURI);
            return ['http:', 'https:'].includes(url.protocol) ? url.origin + url.pathname : '';
        } catch {
            return '';
        }
    }
    function excluded(element) {
        if (element.matches(EXCLUDED)) return true;
        const style = element.ownerDocument.defaultView.getComputedStyle(element);
        return style.display === 'none' || ['hidden', 'collapse'].includes(style.visibility) ||
            style.opacity === '0' || style.contentVisibility === 'hidden' ||
            /^rect\(0px, 0px, 0px, 0px\)$/.test(style.clip) || style.clipPath === 'inset(50%)';
    }
    function* collect(document) {
        let imageId = 0;
        let frameId = 0;
        let tableId = 0;

        function* children(node, context) {
            const assigned = node.localName === 'slot' ? node.assignedNodes({flatten:true}) : [];
            const nodes = assigned.length ? assigned : (node.shadowRoot || node).childNodes;
            for (const child of nodes) yield* walk(child, context);
        }

        function* table(node, context) {
            const id = ++tableId;
            yield {tableStart: id};
            if (node.caption && !excluded(node.caption)) {
                yield {text: '\n\nLegenda da tabela ' + id + ': '};
                yield* children(node.caption, context);
            }
            yield {text: '\n\nTabela ' + id + ':\n'};
            let i = 0;
            const hiddenGroups = new Set();
            for (const group of node.children)
                if (['THEAD', 'TBODY', 'TFOOT'].includes(group.tagName) && excluded(group)) hiddenGroups.add(group);
            for (const row of node.rows) {
                if (hiddenGroups.has(row.parentElement) || excluded(row)) continue;
                if (row.parentElement.tagName !== 'THEAD' && (i || ![...row.cells].some(cell => cell.tagName === 'TH')))
                    yield {tableData: true};
                let column = 0;
                yield {text: '\nTabela ' + id + ', linha ' + ++i + ' (' + row.parentElement.tagName + '):\n'};
                for (const cell of row.cells) {
                    if (excluded(cell)) continue;
                    const attributes = {
                        célula: ++column, tipo: cell.tagName === 'TH' ? 'cabeçalho' : 'dado',
                        colspan: cell.colSpan, rowspan: cell.rowSpan,
                        ...(cell.id ? {id: cell.id} : {}),
                        ...(cell.headers ? {headers: cell.headers} : {}),
                        ...(cell.scope ? {scope: cell.scope} : {}),
                    };
                    yield {text: JSON.stringify(attributes) + ' '};
                    yield* children(cell, context);
                    yield {text: '\n'};
                }
            }
            yield {text: '\nFim da tabela ' + id + '.\n'};
            yield {tableEnd: true};
        }

        function* walk(node, context) {
            if (node.nodeType === 3) {
                const text = context.pre ? node.data : node.data.replace(/\s+/gu, ' ');
                if (text) yield {text, meaningful: Boolean(text.trim())};
                return;
            }
            if (node.nodeType !== 1 || excluded(node)) return;
            const tag = node.localName;
            if (tag === 'details' && !node.open) {
                const summary = [...node.children].find(child => child.localName === 'summary');
                if (summary) yield* walk(summary, context);
                return;
            }
            if (tag === 'iframe' || tag === 'frame') {
                const id = ++frameId;
                const inner = node.contentDocument;
                if (!inner?.body) {
                    yield {warning: 'Quadro ' + id + ' não incluído por restrição de origem, permissão ou carregamento.'};
                    return;
                }
                yield {text: '\n\nInício do quadro ' + id + '\n'};
                yield* walk(inner.body, {});
                yield {text: '\nFim do quadro ' + id + '\n'};
                return;
            }
            if (['img', 'svg', 'canvas'].includes(tag)) {
                const label = tidy(node.getAttribute('alt') || node.getAttribute('aria-label') ||
                    (tag === 'svg' && node.querySelector('title')?.textContent) || '');
                const rect = node.getBoundingClientRect();
                if ((!rect.width || !rect.height) && (tag !== 'img' || node.complete)) return;
                if (!label && rect.width <= 24 && rect.height <= 24 && !(tag === 'img' && !node.complete)) return;
                yield {image: node, label, id: ++imageId};
                return;
            }
            if (tag === 'table') {
                yield* table(node, context);
                return;
            }
            if (tag === 'br') {
                yield {text: '\n'};
                return;
            }
            const heading = /^h[1-6]$/.test(tag) ? '\n\nTítulo ' + tag[1] + ': ' : '';
            const block = ['article', 'section', 'main', 'p', 'blockquote', 'li', 'figcaption', 'pre', 'summary'].includes(tag) ||
                tag === 'div' && [...node.childNodes].some(child => child.nodeType === 3 && child.data.trim());
            const prefix = heading || ({
                blockquote: '\n\nCitação: ', figcaption: '\nLegenda: ',
                li: '\n' + '  '.repeat(context.listDepth || 0) + (context.listMarker || '- '),
            })[tag] || (block ? '\n\n' : '');
            if (prefix) yield {text: prefix};

            if (tag === 'ol' || tag === 'ul') {
                const ordered = tag === 'ol';
                const entries = [...node.children].filter(child => child.localName === 'li');
                let number = node.hasAttribute('start') ? node.start : node.reversed ? entries.length : 1;
                for (const child of entries) {
                    if (child.hasAttribute('value')) number = child.value;
                    yield* walk(child, {...context, listDepth: (context.listDepth ?? -1) + 1, listMarker: ordered ? number + '. ' : '- '});
                    number += node.reversed ? -1 : 1;
                }
            } else {
                yield* children(node, tag === 'pre' ? {...context, pre: true} : context);
            }
            if (tag === 'a' && node.hasAttribute('href') && tidy(node.innerText)) {
                const target = safeLink(node);
                if (target) yield {text: ' [destino: ' + target + ']'};
            }
            if (heading || block) yield {text: '\n'};
        }

        if (document.body) yield* walk(document.body, {});
    }

    async function readImage(response) {
        const type = response.headers.get('content-type');
        if (!response.ok || !response.body || !type?.startsWith('image/')) {
            void response.body?.cancel().catch(() => {});
            throw Error('Recurso visual indisponível ou incompatível.');
        }
        const reader = response.body.getReader();
        const chunks = [];
        let bytes = 0;
        try {
            while (true) {
                const {done, value} = await reader.read();
                if (done) return new Blob(chunks, {type});
                bytes += value.byteLength;
                if (bytes > MAX_SOURCE_BYTES) throw Error('Recurso visual acima do limite de leitura.');
                chunks.push(value);
            }
        } finally {
            void reader.cancel().catch(() => {});
        }
    }

    function raster(source, width, height) {
        if (!width || !height) throw Error('Imagem sem dimensões.');
        const canvas = document.createElement('canvas');
        let scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(width, height));
        for (let attempt = 0; attempt < 4; attempt++, scale *= .72) {
            canvas.width = Math.max(1, Math.round(width * scale));
            canvas.height = Math.max(1, Math.round(height * scale));
            canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
            for (const [mimeType, quality] of [['image/png'], ['image/jpeg', .86]]) {
                const data = canvas.toDataURL(mimeType, quality).split(',')[1];
                if (data && data.length <= MAX_IMAGE_DATA) return {mimeType, data};
            }
        }
        throw Error('Imagem acima do limite de envio.');
    }

    function inlineSvg(image) {
        const copy = image.cloneNode(true);
        const original = [image, ...image.querySelectorAll('*')];
        const cloned = [copy, ...copy.querySelectorAll('*')];
        let partial = false;
        const properties = ['fill', 'fill-opacity', 'stroke', 'stroke-opacity', 'stroke-width', 'stroke-linecap',
            'stroke-linejoin', 'stroke-dasharray', 'opacity', 'font-family', 'font-size', 'font-weight',
            'text-anchor', 'dominant-baseline', 'display', 'visibility', 'stop-color', 'stop-opacity'];
        const isLocalPaint = value => !/url\(/i.test(value) || /^url\(["']?#[^)"']+["']?\)/i.test(value);
        for (const [index, node] of cloned.entries()) {
            if (['script', 'style', 'foreignObject', 'animate', 'animateMotion', 'animateTransform', 'set'].includes(node.localName) ||
                original[index].matches(EXCLUDED)) {
                partial ||= node.localName === 'foreignObject';
                node.remove();
                continue;
            }
            for (const attr of [...node.attributes]) {
                if (/^on/i.test(attr.localName) || attr.localName === 'style') node.removeAttributeNode(attr);
                else if ((attr.localName === 'href' && !attr.value.startsWith('#') &&
                    !/^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(attr.value)) || !isLocalPaint(attr.value)) {
                    node.removeAttributeNode(attr);
                    partial = true;
                }
            }
            const style = image.ownerDocument.defaultView.getComputedStyle(original[index]);
            for (const property of properties) {
                const value = style.getPropertyValue(property);
                // Computed SVG paint references can expand to the document URL.
                const local = value.replace(/^url\(["']?[^)#"']+#([^)"']+)["']?\)/i, (_, fragment) => 'url(#' + fragment + ')');
                if (isLocalPaint(local)) node.style.setProperty(property, local);
            }
        }
        const rect = image.getBoundingClientRect();
        const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(rect.width, rect.height));
        copy.setAttributeNS('http://www.w3.org/2000/xmlns/', 'xmlns', SVG);
        copy.setAttribute('width', String(Math.max(1, Math.round(rect.width * scale))));
        copy.setAttribute('height', String(Math.max(1, Math.round(rect.height * scale))));
        return {blob: new Blob([new XMLSerializer().serializeToString(copy)], {type: 'image/svg+xml'}), partial};
    }

    async function rasterBlob(blob) {
        if (blob.type.split(';')[0] === 'image/svg+xml') {
            const url = URL.createObjectURL(blob);
            try {
                const image = new Image();
                image.src = url;
                await image.decode();
                return raster(image, image.naturalWidth, image.naturalHeight);
            } finally {
                URL.revokeObjectURL(url);
            }
        }
        const bitmap = await createImageBitmap(blob);
        try { return raster(bitmap, bitmap.width, bitmap.height); }
        finally { bitmap.close(); }
    }

    async function encode(image, signal) {
        switch (image.localName) {
            case 'canvas':
                return {inlineData: raster(image, image.width, image.height)};
            case 'svg': {
                const {blob, partial} = inlineSvg(image);
                return {inlineData: await rasterBlob(blob), partial};
            }
            case 'img': {
                const url = image.currentSrc || image.src;
                if (image.complete && image.naturalWidth) {
                    try { return {inlineData: raster(image, image.naturalWidth, image.naturalHeight)}; }
                    catch (error) { if (error.name !== 'SecurityError') throw error; }
                }
                if (!url || !['http:', 'https:', 'blob:', 'data:', 'file:'].includes(new URL(url).protocol))
                    throw Error('Origem de imagem indisponível.');
                const response = await fetch(url, {credentials: 'omit', referrerPolicy: 'no-referrer', signal});
                return {inlineData: await rasterBlob(await readImage(response))};
            }
        }
    }

    async function* parts(entries, signal) {
        for (const entry of entries) {
            signal.throwIfAborted();
            if (entry.image) {
                const extended = entry.label.length > 2000;
                if (extended) yield {text: '\nTexto alternativo da imagem ' + entry.id + ': ' + entry.label + '\n'};
                const label = '\nImagem ' + entry.id + (entry.label && !extended ? ' — ' + entry.label : '') + '\n';
                try {
                    const resourceSignal = AbortSignal.any([signal, AbortSignal.timeout(8_000)]);
                    const {inlineData, partial} = await encode(entry.image, resourceSignal);
                    signal.throwIfAborted();
                    yield {inlineData, label};
                    if (partial) yield {warning: 'Imagem ' + entry.id + ' incluída parcialmente por conter conteúdo SVG externo ou incorporado.'};
                } catch {
                    signal.throwIfAborted();
                    if (entry.label) yield {text: label};
                    yield {warning: 'Imagem ' + entry.id + ' não incluída por restrição de acesso, formato ou carregamento.'};
                }
            } else yield entry;
        }
    }

    async function* batches(entries, signal) {
        let batch = {parts: [], warnings: [], meaningful: false};
        let characters = 0, imageBytes = 0, images = 0;
        const tables = [];
        const flush = () => {
            const result = batch;
            const tableContext = tables.map(table => table.headers).filter(header => header.trim()).join('\n').slice(0, 4000);
            batch = {parts: [], warnings: [], meaningful: false, tableContext};
            characters = imageBytes = images = 0;
            return result;
        };

        for await (const part of parts(entries, signal)) {
            if (part.tableStart) {
                tables.push({headers:'',collecting:true});
                continue;
            }
            if (part.tableData) {
                tables.at(-1).collecting = false;
                continue;
            }
            if (part.tableEnd) {
                tables.pop();
                continue;
            }
            if (part.inlineData) {
                const size = part.inlineData.data.length;
                if (imageBytes + size > IMAGE_DATA_PER_BATCH || images >= IMAGES_PER_BATCH ||
                    characters + part.label.length > TEXT_PER_BATCH) yield flush();
                const previous = batch.parts.at(-1);
                if (previous?.text !== undefined) previous.text += part.label;
                else batch.parts.push({text: part.label});
                batch.parts.push({inlineData: part.inlineData});
                characters += part.label.length;
                batch.meaningful = true;
                imageBytes += size;
                images++;
                continue;
            }
            let text = part.warning ? '\n[Recurso indisponível: ' + part.warning + ']\n' : part.text;
            if ((part.warning && batch.warnings.length >= 12) ||
                (text.length <= TEXT_PER_BATCH && characters + text.length > TEXT_PER_BATCH)) yield flush();
            if (part.warning) batch.warnings.push(part.warning);
            while (text) {
                const room = TEXT_PER_BATCH - characters;
                if (room < 2) {
                    yield flush();
                    continue;
                }
                let end = Math.min(text.length, room);
                if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
                const piece = text.slice(0, end);
                const previous = batch.parts.at(-1);
                if (previous?.text !== undefined) previous.text += piece;
                else batch.parts.push({text: piece});
                const table = tables.at(-1);
                if (table?.collecting && table.headers.length < 4000)
                    table.headers += piece.slice(0, 4000 - table.headers.length);
                characters += piece.length;
                if (part.meaningful && piece.trim()) batch.meaningful = true;
                text = text.slice(end);
            }
        }
        if (batch.parts.length || batch.warnings.length) yield batch;
    }

    function cancel(jobId) {
        const session = sessions.get(jobId);
        if (!session) return;
        clearTimeout(session.timer);
        session.controller.abort();
        sessions.delete(jobId);
    }
    async function next(jobId, begin) {
        if (begin) {
            if (sessions.has(jobId)) throw Error('Captura de página já iniciada.');
            const controller = new AbortController();
            // Pin document order and text before the first asynchronous image read.
            const entries = [...collect(document)];
            sessions.set(jobId, {controller, iterator: batches(entries, controller.signal)});
        }
        const session = sessions.get(jobId);
        if (!session || session.reading) throw Error('Captura de página indisponível.');
        session.reading = true;
        clearTimeout(session.timer);
        session.timer = setTimeout(() => cancel(jobId), IDLE_TIMEOUT);
        try {
            const {done, value} = await session.iterator.next();
            if (done) cancel(jobId);
            return {done, ...value};
        } catch (error) {
            cancel(jobId);
            throw error;
        } finally {
            session.reading = false;
        }
    }

    globalThis.PageSnapshot = {next, cancel};
})();
