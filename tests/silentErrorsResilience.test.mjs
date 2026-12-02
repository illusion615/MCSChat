import test from 'node:test';
import assert from 'node:assert/strict';

function createFakeElement(tag = 'div') {
    return {
        tagName: String(tag).toUpperCase(),
        style: {},
        dataset: {},
        children: [],
        className: '',
        textContent: '',
        innerHTML: '',
        classList: {
            add: () => {},
            remove: () => {},
            contains: () => false,
            toggle: () => false
        },
        appendChild(child) {
            this.children.push(child);
            return child;
        },
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener: () => {},
        removeEventListener: () => {},
        setAttribute: () => {},
        getAttribute: () => null
    };
}

function installBrowserStubs(storageMap = new Map()) {
    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;
    const prevLocalStorage = globalThis.localStorage;
    const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const prevFetch = globalThis.fetch;

    const dispatchedEvents = [];
    const body = createFakeElement('body');
    const docRoot = createFakeElement('html');

    globalThis.localStorage = {
        getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
        setItem: (k, v) => storageMap.set(k, String(v)),
        removeItem: (k) => storageMap.delete(k)
    };
    globalThis.document = {
        documentElement: docRoot,
        body,
        getElementById: () => null,
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener: () => {},
        removeEventListener: () => {},
        createElement: (tag) => createFakeElement(tag),
        createElementNS: (_ns, tag) => createFakeElement(tag)
    };
    globalThis.window = {
        location: { href: 'http://127.0.0.1:5000/', origin: 'http://127.0.0.1:5000' },
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: (ev) => dispatchedEvents.push(ev),
        crypto: globalThis.crypto,
        i18n: { t: () => '' },
        speechSynthesis: {
            getVoices: () => [],
            cancel: () => {},
            speak: () => {},
            addEventListener: () => {},
            removeEventListener: () => {}
        }
    };
    if (!globalThis.CustomEvent) {
        globalThis.CustomEvent = class CustomEvent {
            constructor(type, init = {}) {
                this.type = type;
                this.detail = init.detail;
            }
        };
    }
    Object.defineProperty(globalThis, 'navigator', {
        value: { userAgent: 'node-test' },
        configurable: true
    });

    return {
        dispatchedEvents,
        restore() {
            globalThis.window = prevWindow;
            globalThis.document = prevDocument;
            globalThis.localStorage = prevLocalStorage;
            globalThis.fetch = prevFetch;
            if (prevNavigator) {
                Object.defineProperty(globalThis, 'navigator', prevNavigator);
            }
        }
    };
}

test('AICompanion.streamOllamaResponse reuses _buildProviderConfig, buffers split chunks, logs malformed NDJSON, and surfaces Ollama stream errors', async () => {
    const storage = new Map([
        ['ollamaUrl', 'http://127.0.0.1:11435'],
        ['ollamaSelectedModel', 'qwen2.5:7b']
    ]);
    const env = installBrowserStubs(storage);
    const warnings = [];
    const origWarn = console.warn;
    console.warn = (...args) => warnings.push(args.join(' '));

    try {
        const { AICompanion } = await import('../src/ai/aiCompanion.js');
        const companion = Object.create(AICompanion.prototype);
        companion.currentProvider = 'ollama';
        companion.modelRegistry = { isReasoningDisabled: () => true };
        const renderedSnapshots = [];
        companion.updateStreamingContent = (_div, text) => renderedSnapshots.push(text);
        companion.scrollToBottom = () => {};

        let capturedUrl = '';
        let capturedBody = null;
        const encoder = new TextEncoder();
        globalThis.fetch = async (url, opts) => {
            capturedUrl = url;
            capturedBody = JSON.parse(opts.body);
            const stream = new ReadableStream({
                start(controller) {
                    controller.enqueue(encoder.encode('not-valid-json-line\n{"response":"Hello '));
                    controller.enqueue(encoder.encode('world","done":false}\n{"response":"!","done":true}'));
                    controller.close();
                }
            });
            return new Response(stream, { status: 200 });
        };

        const result = await companion.streamOllamaResponse('Test prompt', {}, 'Prefix: ', '');
        assert.equal(capturedUrl, 'http://127.0.0.1:11435/api/generate');
        assert.equal(capturedBody.model, 'qwen2.5:7b');
        assert.equal(capturedBody.options.think, false);
        assert.equal(result, 'Hello world!');
        assert.equal(renderedSnapshots.at(-1), 'Prefix: Hello world!');
        assert.ok(
            warnings.some((w) => w.includes('Malformed NDJSON line in Ollama evaluation stream')),
            'expected warning for malformed NDJSON line'
        );

        globalThis.fetch = async () => {
            const errStream = new ReadableStream({
                start(controller) {
                    controller.enqueue(encoder.encode('{"error":"model \'missing\' not found"}\n'));
                    controller.close();
                }
            });
            return new Response(errStream, { status: 200 });
        };
        await assert.rejects(
            () => companion.streamOllamaResponse('Test prompt', {}, '', ''),
            /Ollama stream error: model 'missing' not found/
        );
    } finally {
        console.warn = origWarn;
        env.restore();
    }
});

test('AICompanion.addCitationsIfPresent ignores plain markdown brackets and logs debug diagnostics on malformed JSON object arrays', async () => {
    const env = installBrowserStubs();
    const debugLogs = [];
    const origDebug = console.debug;
    console.debug = (...args) => debugLogs.push(args.join(' '));

    try {
        const { AICompanion } = await import('../src/ai/aiCompanion.js');
        const companion = Object.create(AICompanion.prototype);
        const renderedCitations = [];
        companion.renderCitations = (_div, parsed) => renderedCitations.push(parsed);

        companion.addCitationsIfPresent({}, 'Plain markdown [1] link without object array');
        assert.equal(renderedCitations.length, 0);
        assert.equal(debugLogs.length, 0);

        companion.addCitationsIfPresent({}, 'Corrupted citation array: [{brokenJson: true}]');
        assert.equal(renderedCitations.length, 0);
        assert.ok(
            debugLogs.some((msg) => msg.includes('Skipped non-JSON bracketed segment')),
            'expected debug log for malformed [{...}] segment'
        );

        companion.addCitationsIfPresent({}, 'Answer with citations [{"SourceDocument":"guide.pdf","PageNum":3}]');
        assert.equal(renderedCitations.length, 1);
        assert.equal(renderedCitations[0][0].SourceDocument, 'guide.pdf');
    } finally {
        console.debug = origDebug;
        env.restore();
    }
});

test('HomeController repairs corrupted localStorage entries and records website extraction fallback diagnostics', async () => {
    const storage = new Map([
        ['homeCardOrder', '{corrupted-order'],
        ['agentStats_bot1', '{corrupted-stats']
    ]);
    const env = installBrowserStubs(storage);
    const warnings = [];
    const debugLogs = [];
    const origWarn = console.warn;
    const origDebug = console.debug;
    console.warn = (...args) => warnings.push(args.join(' '));
    console.debug = (...args) => debugLogs.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));

    try {
        const { HomeController } = await import('../src/core/homeController.js');
        const ctrl = new HomeController({ state: {} });

        const ordered = ctrl.getOrderedAgentIds(['bot1', 'bot2']);
        assert.deepEqual(ordered, ['bot1', 'bot2']);
        assert.equal(storage.has('homeCardOrder'), false, 'corrupted homeCardOrder should be cleared');
        assert.ok(warnings.some((w) => w.includes('Corrupted homeCardOrder')));

        const stats = ctrl.computeAgentStats('bot1');
        assert.equal(stats.sessionCount, 0);
        assert.equal(storage.has('agentStats_bot1'), false, 'corrupted agentStats should be cleared via safeParseLocalStorage');

        globalThis.fetch = async () => new Response('proxy unavailable', { status: 502 });
        const crossOriginIframe = {
            get contentDocument() {
                const err = new Error('Blocked a frame with origin');
                err.name = 'SecurityError';
                throw err;
            }
        };

        await ctrl.extractWebsiteContent(crossOriginIframe, {
            name: 'Docs Site',
            websiteUrl: 'https://example.org/docs'
        });

        assert.equal(ctrl.getWebsiteContent().text, '');
        assert.equal(env.dispatchedEvents.at(-1)?.type, 'websiteContentExtracted');
        assert.ok(
            debugLogs.some((d) => d.includes('iframe:SecurityError') && d.includes('http_502')),
            'expected structured debug diagnostics when all website extraction fallbacks fail'
        );
    } finally {
        console.warn = origWarn;
        console.debug = origDebug;
        env.restore();
    }
});
