import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../..');

function createMockElement(tagName = 'div', id = '') {
    const listeners = new Map();
    const el = {
        tagName: tagName.toUpperCase(),
        id,
        className: '',
        style: {},
        dataset: {},
        attributes: new Map(),
        children: [],
        parentNode: null,
        textContent: '',
        innerHTML: '',
        disabled: false,
        classList: {
            _set() {
                return new Set(el.className.split(/\s+/).filter(Boolean));
            },
            _sync(set) {
                el.className = Array.from(set).join(' ');
            },
            add(...tokens) {
                const set = this._set();
                tokens.forEach((t) => t && set.add(t));
                this._sync(set);
            },
            remove(...tokens) {
                const set = this._set();
                tokens.forEach((t) => set.delete(t));
                this._sync(set);
            },
            contains(token) {
                return this._set().has(token);
            },
            toggle(token, force) {
                const set = this._set();
                const shouldAdd = force !== undefined ? Boolean(force) : !set.has(token);
                if (shouldAdd) set.add(token);
                else set.delete(token);
                this._sync(set);
                return shouldAdd;
            }
        },
        setAttribute(name, val) {
            this.attributes.set(name, String(val));
            if (name === 'id') this.id = String(val);
            if (name === 'class') this.className = String(val);
        },
        getAttribute(name) {
            return this.attributes.has(name) ? this.attributes.get(name) : null;
        },
        appendChild(child) {
            child.parentNode = this;
            this.children.push(child);
            return child;
        },
        removeChild(child) {
            this.children = this.children.filter((c) => c !== child);
            child.parentNode = null;
            return child;
        },
        remove() {
            if (this.parentNode) this.parentNode.removeChild(this);
        },
        closest(selector) {
            if (selector.startsWith('.') && this.classList.contains(selector.slice(1))) {
                return this;
            }
            return this.parentNode?.closest ? this.parentNode.closest(selector) : null;
        },
        querySelectorAll(selector) {
            const results = [];
            const visit = (node) => {
                for (const child of node.children) {
                    if (selector.startsWith('.') && child.classList.contains(selector.slice(1))) {
                        results.push(child);
                    } else if (child.tagName.toLowerCase() === selector.toLowerCase()) {
                        results.push(child);
                    }
                    visit(child);
                }
            };
            visit(this);
            return results;
        },
        querySelector(selector) {
            return this.querySelectorAll(selector)[0] || null;
        },
        addEventListener(type, fn) {
            const list = listeners.get(type) || [];
            list.push(fn);
            listeners.set(type, list);
        },
        async dispatchAsync(type, eventInit = {}) {
            const ev = { type, target: this, preventDefault() {}, ...eventInit };
            for (const fn of listeners.get(type) || []) {
                await fn(ev);
            }
        }
    };
    return el;
}

function installTestBrowserEnv(t) {
    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    const prevStorage = globalThis.localStorage;
    const prevSynth = globalThis.speechSynthesis;

    const store = new Map();
    const byId = new Map();
    const body = createMockElement('body');

    const register = (el) => {
        if (el.id) byId.set(el.id, el);
        body.appendChild(el);
        return el;
    };

    const dummySynth = {
        speaking: false,
        pending: false,
        getVoices: () => [],
        speak: () => {},
        cancel: () => {},
        addEventListener: () => {},
        removeEventListener: () => {}
    };

    globalThis.localStorage = {
        get length() { return store.size; },
        key: (i) => Array.from(store.keys())[i] ?? null,
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
        clear: () => store.clear()
    };

    globalThis.speechSynthesis = dummySynth;
    globalThis.document = {
        body,
        documentElement: createMockElement('html'),
        createElement: (tag) => createMockElement(tag),
        getElementById: (id) => byId.get(id) || null,
        querySelectorAll: (sel) => body.querySelectorAll(sel),
        querySelector: (sel) => body.querySelector(sel),
        addEventListener: () => {},
        removeEventListener: () => {}
    };

    globalThis.window = {
        location: { href: 'http://127.0.0.1:5000/', origin: 'http://127.0.0.1:5000' },
        speechSynthesis: dummySynth,
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => {},
        i18n: { language: 'en', t: (_k, fb) => fb || '' },
        Icon: {
            has: () => true,
            list: () => ['aiCompanion', 'speaker', 'pause'],
            create: () => createMockElement('svg')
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

    t.after(() => {
        if (prevDoc === undefined) delete globalThis.document;
        else globalThis.document = prevDoc;
        if (prevWin === undefined) delete globalThis.window;
        else globalThis.window = prevWin;
        if (prevStorage === undefined) delete globalThis.localStorage;
        else globalThis.localStorage = prevStorage;
        if (prevSynth === undefined) delete globalThis.speechSynthesis;
        else globalThis.speechSynthesis = prevSynth;
    });

    return { store, body, register };
}

test('AICompanion splits Thinking and KPI domains, eliminates uncalled passthrough shells, and keeps monolith under 2,500 lines', () => {
    const aiCompanionSource = readFileSync(resolve(repoRoot, 'src/ai/aiCompanion.js'), 'utf8');
    const appSource = readFileSync(resolve(repoRoot, 'src/core/application.js'), 'utf8');
    const rendererSource = readFileSync(resolve(repoRoot, 'src/ui/messageRenderer.js'), 'utf8');

    const aiLineCount = aiCompanionSource.split('\n').length;
    assert.ok(aiLineCount < 2500, `aiCompanion.js must stay well below 2,500 lines (actual: ${aiLineCount})`);

    assert.ok(aiCompanionSource.includes("from './companionThinkingController.js'"));
    assert.ok(aiCompanionSource.includes("from './companionKPIService.js'"));

    // MessageRenderer must never statically or dynamically import aiCompanion.js
    assert.doesNotMatch(
        rendererSource,
        /import\s*\(\s*['"][^'"]*aiCompanion\.js['"]\s*\)|from\s+['"][^'"]*aiCompanion\.js['"]/,
        'MessageRenderer must route speech directly to speechEngine/speechQueueManager without importing aiCompanion.js'
    );

    // Retired single-line passthrough wrappers must not remain on AICompanion or Application
    for (const retiredCompanionShell of [
        'saveModelTokens(',
        'loadRegisteredModels(',
        'populateVoiceDropdown(',
        'setupAzureControls(',
        'loadAutoQATestCases(',
        'saveAutoQATestCase('
    ]) {
        assert.equal(
            aiCompanionSource.includes(retiredCompanionShell),
            false,
            `AICompanion must not retain uncalled passthrough shell ${retiredCompanionShell}`
        );
    }

    for (const retiredAppShell of [
        '_computeAgentStats(',
        '_syncHomeBgPreview(',
        'handleFileSelection(',
        'toggleMessageIcons(',
        'selectColorTheme('
    ]) {
        assert.equal(
            appSource.includes(retiredAppShell),
            false,
            `Application must not retain uncalled passthrough shell ${retiredAppShell}`
        );
    }
});

test('MessageRenderer speaker buttons and streaming speech invoke SpeechEngine/SpeechQueueManager directly without loading AI Companion', async (t) => {
    const env = installTestBrowserEnv(t);
    env.register(createMockElement('div', 'chatWindow'));
    env.register(createMockElement('div', 'suggestedActionsContainer'));

    const [{ MessageRenderer }, { speechEngine }, { speechQueueManager }] = await Promise.all([
        import('../ui/messageRenderer.js'),
        import('../services/speechEngine.js'),
        import('../services/speechQueueManager.js')
    ]);

    // Ensure AI Companion is completely absent on window (disabled user scenario)
    delete globalThis.window.aiCompanion;

    const spokenCalls = [];
    let stopCount = 0;
    const origInitialize = speechEngine.initialize.bind(speechEngine);
    const origSpeakText = speechEngine.speakText.bind(speechEngine);
    const origDispose = speechEngine.disposeAndReinitialize.bind(speechEngine);

    speechEngine.initialize = async () => {
        speechEngine.state.isInitialized = true;
    };
    speechEngine.speakText = async (text, options = {}) => {
        spokenCalls.push({ text, forceSpeak: options.forceSpeak });
        options.onProgress?.(0.5);
        options.onComplete?.();
        return true;
    };
    speechEngine.disposeAndReinitialize = async () => {
        stopCount += 1;
    };

    t.after(() => {
        speechEngine.initialize = origInitialize;
        speechEngine.speakText = origSpeakText;
        speechEngine.disposeAndReinitialize = origDispose;
    });

    const renderer = new MessageRenderer();
    const progressContainer = createMockElement('div');
    const progressFill = createMockElement('div');

    const enhancedBtn = renderer.createEnhancedSpeakerButton(
        { id: 'msg-1', text: 'Hello from standalone speech engine!' },
        progressContainer,
        progressFill
    );

    await enhancedBtn.dispatchAsync('click');
    assert.equal(spokenCalls.length, 1);
    assert.equal(spokenCalls[0].text, 'Hello from standalone speech engine!');
    assert.equal(spokenCalls[0].forceSpeak, true);
    assert.equal(globalThis.window.aiCompanion, undefined, 'Clicking speaker button must not load or attach window.aiCompanion');
    assert.equal(renderer.globalSpeechState.isPlaying, false, 'Speaker button resets cleanly on completion');

    // Test streaming speech sync queue path directly via SpeechQueueManager
    globalThis.localStorage.setItem('speechAutoSpeak', 'true');
    globalThis.localStorage.setItem('speechStreamingSync', 'true');
    speechQueueManager.loadSettings();

    const enqueuedItems = [];
    const origEnqueue = speechQueueManager.enqueue.bind(speechQueueManager);
    speechQueueManager.enqueue = (msg) => {
        enqueuedItems.push(msg);
        return 'speech_item_1';
    };
    t.after(() => {
        speechQueueManager.enqueue = origEnqueue;
    });

    const targetSpeed = await renderer.startSpeechWithCompleteContent('Streaming answer with **markdown**.', 'stream-1');
    assert.equal(enqueuedItems.length, 1);
    assert.equal(enqueuedItems[0].id, 'stream-1');
    assert.ok(typeof targetSpeed === 'number' && targetSpeed >= 8, 'Sync streaming speed should be computed without AI Companion');
    assert.equal(globalThis.window.aiCompanion, undefined, 'Streaming auto-speak must not instantiate AI Companion');

    // Stopping speech while playing uses SpeechEngine directly
    renderer.globalSpeechState.isPlaying = true;
    await enhancedBtn.dispatchAsync('click');
    assert.equal(stopCount, 1);
    assert.equal(renderer.globalSpeechState.isPlaying, false);
});

test('CompanionThinkingController generates bilingual template thoughts, filters trivial responses, and escapes untrusted thinking text', async (t) => {
    const env = installTestBrowserEnv(t);
    const chatWindow = env.register(createMockElement('div', 'chatWindow'));

    const { CompanionThinkingController } = await import('./companionThinkingController.js');

    const companionStub = {
        isEnabled: false,
        currentProvider: 'openai',
        conversationContext: [
            { role: 'user', content: 'How do I configure DirectLine tokens?', timestamp: '2026-03-20T10:00:00Z' },
            { role: 'assistant', content: 'Exchange your secret for a short-lived token.', timestamp: '2026-03-20T10:00:02Z' }
        ],
        currentThinkingDiv: null,
        currentThinkingContent: '',
        isThinkingSimulationActive: false,
        shouldEndThinkingNaturally: false,
        createMessageMetadata: () => createMockElement('div')
    };

    const thinking = new CompanionThinkingController(companionStub);

    assert.equal(thinking.analyzeQuestionType('Why is my DirectLine connection broken with 403 error?'), 'troubleshooting');
    assert.equal(thinking.analyzeQuestionType('DirectLine vs Direct-to-Engine difference between transports'), 'comparison');

    const prompts = await thinking.generateThinkingPrompts('How to rotate API keys safely?');
    assert.ok(Array.isArray(prompts) && prompts.length >= 3, 'Should produce 3-4 template thoughts when AI is disabled');

    assert.equal(thinking._ensureMainChatThinkingContainer(), true);
    assert.equal(chatWindow.children.length, 1);

    companionStub.lastAgentResponse = 'Here is a detailed explanation of token exchange and renewal intervals.';
    thinking.finalizeThinkingInMainChat(companionStub.currentThinkingDiv, 'Checking <script>alert(1)</script> safety');
    assert.ok(companionStub.currentThinkingDiv.innerHTML.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(!companionStub.currentThinkingDiv.innerHTML.includes('<script>'));

    assert.equal(thinking.shouldFilterAgentResponse('ok'), true);
    assert.equal(thinking.shouldFilterAgentResponse('好的。'), true);
    assert.equal(
        thinking.shouldFilterAgentResponse('You can generate a DirectLine token by posting your secret to the token endpoint.'),
        false
    );
});

test('CompanionKPIService calculates fast heuristics, repairs truncated LLM JSON, updates KPI DOM bars, and preserves console debug helpers', async (t) => {
    const env = installTestBrowserEnv(t);
    const kpiAccuracy = env.register(createMockElement('span', 'kpiAccuracy'));
    const kpiHelpfulness = env.register(createMockElement('span', 'kpiHelpfulness'));
    const kpiCompleteness = env.register(createMockElement('span', 'kpiCompleteness'));
    const kpiEfficiency = env.register(createMockElement('span', 'kpiEfficiency'));
    const kpiChanges = env.register(createMockElement('span', 'kpiChanges'));
    const kpiAccuracyBar = env.register(createMockElement('div', 'kpiAccuracyBar'));
    const kpiHelpfulnessBar = env.register(createMockElement('div', 'kpiHelpfulnessBar'));
    const kpiCompletenessBar = env.register(createMockElement('div', 'kpiCompletenessBar'));
    const kpiEfficiencyBar = env.register(createMockElement('div', 'kpiEfficiencyBar'));

    const { AICompanion } = await import('./aiCompanion.js');
    const companion = new AICompanion();
    companion.elements = {
        ...companion.elements,
        kpiAccuracy,
        kpiHelpfulness,
        kpiCompleteness,
        kpiEfficiency,
        kpiChanges,
        kpiAccuracyBar,
        kpiHelpfulnessBar,
        kpiCompletenessBar,
        kpiEfficiencyBar
    };

    companion.startUserMessageTiming();
    const fast = companion.kpiService.calculateFastKPIs(
        { content: "Here's how you can configure token refresh: first set the interval, for example 15 minutes." },
        'User: How can I configure token refresh and what interval works best?'
    );
    assert.ok(fast.accuracy >= 7 && fast.helpfulness >= 8, 'Actionable step-by-step answer should score high on fast KPIs');

    const repaired = companion.kpiService.parseBatchedKPIResponse(
        '```json\n{"accuracy":{"score":9,"reasoning":"Accurate token flow"},"helpfulness":{"score":8,"reasoning":"Clear steps"},"completeness":{"score":8,"reasoning":"Truncated text without closing quote'
    );
    assert.equal(repaired.accuracy, 9);
    assert.equal(repaired.helpfulness, 8);
    assert.equal(repaired.completeness, 8);

    companion.kpiService.applyKPIResults(repaired, false);
    companion.kpiService.completeResponseTiming();
    companion.kpiData.efficiency = companion.kpiService.calculateEfficiency();
    companion.kpiService.updateKPIDisplay();

    assert.equal(kpiAccuracy.textContent, '9.0/10');
    assert.equal(kpiAccuracyBar.style.width, '90%');
    assert.equal(kpiAccuracyBar.classList.contains('excellent'), true);
    assert.equal(kpiChanges.textContent, 1);

    // Console compatibility helpers remain functional
    assert.equal(typeof globalThis.window.aiCompanionDebug.getModelState, 'function');
    assert.equal(globalThis.window.setThinkingDelay(4), true);
    assert.equal(globalThis.window.getThinkingDelay(), 4);
});
