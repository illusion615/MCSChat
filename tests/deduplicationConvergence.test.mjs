import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Utils } from '../src/utils/helpers.js';
import { EventEmitter, MessageEntry } from '../src/components/directline/DirectLineService.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');

test('Utils.cleanTextForSpeech strips Markdown, URLs, emails, and optional HTML tags uniformly', () => {
    const raw = [
        '## **Bold** and *italic* with `code`',
        '- [Docs](https://example.com/docs)',
        '1. Contact support@example.com or visit www.example.org',
        '<span>Inline HTML</span>',
        '',
        'Next paragraph'
    ].join('\n');

    const defaultCleaned = Utils.cleanTextForSpeech(raw);
    assert.equal(
        defaultCleaned,
        'Bold and italic with code Docs Contact or visit <span>Inline HTML</span>. Next paragraph'
    );

    const htmlStripped = Utils.cleanTextForSpeech(raw, { stripHtmlTags: true });
    assert.equal(
        htmlStripped,
        'Bold and italic with code Docs Contact or visit Inline HTML. Next paragraph'
    );
    assert.equal(Utils.cleanTextForSpeech(null), '');
});

test('Shared transport EventEmitter dispatches reasoning, toolCall, greeting, message, and control activities identically', () => {
    class DummyTransport extends EventEmitter {
        constructor() {
            super('DummyTransport');
            this._greetingReceived = false;
            this._entries = [];
        }
    }

    const transport = new DummyTransport();
    const events = [];
    for (const type of ['reasoning', 'informative', 'toolCall', 'greeting', 'message', 'conversationUpdate', 'event']) {
        transport.on(type, (payload) => events.push({ type, payload }));
    }

    transport._emitActivityMetadataEvents(
        {
            timestamp: '2026-03-16T00:00:00Z',
            entities: [
                { type: 'thought', text: 'Checking policy...' },
                { type: 'toolCall', tool_call_id: 'tc-1', tool_display_name: 'SearchKB', status: 'completed', duration_ms: 42 }
            ]
        },
        { chunkType: 'delta' }
    );

    assert.equal(events.filter((e) => e.type === 'reasoning').length, 1);
    assert.equal(events.filter((e) => e.type === 'informative').length, 1);
    assert.equal(events.find((e) => e.type === 'toolCall')?.payload.name, 'SearchKB');

    assert.equal(
        transport._dispatchNonStreamingActivity({ id: 'm1', type: 'message', text: 'Welcome aboard!' }),
        true
    );
    assert.equal(
        transport._dispatchNonStreamingActivity({ id: 'm2', type: 'message', text: 'Follow-up reply' }),
        true
    );
    assert.equal(
        transport._dispatchNonStreamingActivity({ type: 'conversationUpdate' }),
        true
    );
    assert.equal(
        transport._dispatchNonStreamingActivity({ type: 'event', name: 'custom' }),
        true
    );
    assert.equal(
        transport._dispatchNonStreamingActivity({ type: 'typing' }),
        false
    );

    const greetings = events.filter((e) => e.type === 'greeting');
    const messages = events.filter((e) => e.type === 'message');
    assert.equal(greetings.length, 1);
    assert.ok(greetings[0].payload instanceof MessageEntry);
    assert.equal(greetings[0].payload.isGreeting, true);
    assert.equal(messages.length, 2);
    assert.equal(messages[1].payload.isGreeting, false);
});

test('BaseLoggingManager provides single source of truth for runtime LoggingManager', async () => {
    const store = new Map();
    globalThis.localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k)
    };
    globalThis.window = globalThis.window || { location: { href: 'http://localhost/' } };
    Object.defineProperty(globalThis, 'navigator', {
        value: { userAgent: 'node-test' },
        configurable: true
    });

    const { BaseLoggingManager, default: SimpleLoggingManager } = await import('../src/services/simpleLoggingManager.js');

    const simpleLogger = new SimpleLoggingManager();
    assert.ok(simpleLogger instanceof BaseLoggingManager);
    const id1 = simpleLogger.info('ui', 'Button clicked', { button: 'send' });
    const id2 = simpleLogger.warn('unknown_cat', 'Fallback category check');
    assert.ok(id1 && id2);
    assert.equal(simpleLogger.getLogs({ category: 'system' }).length, 1);
    simpleLogger.saveLogsToStorage();

    const reloadedLogger = new SimpleLoggingManager();
    assert.ok(reloadedLogger instanceof BaseLoggingManager);
    reloadedLogger.loadLogsFromStorage();
    assert.ok(reloadedLogger.logs.length >= 2);
});

test('AICompanion thinking container, panel expansion, SSE streaming, and speech cleaning converge on single helpers', () => {
    const aiSource = readFileSync(resolve(repoRoot, 'src/ai/aiCompanion.js'), 'utf8');
    const thinkingSource = readFileSync(resolve(repoRoot, 'src/ai/companionThinkingController.js'), 'utf8');
    const kpiSource = readFileSync(resolve(repoRoot, 'src/ai/companionKPIService.js'), 'utf8');
    const speechSource = readFileSync(resolve(repoRoot, 'src/services/speechEngine.js'), 'utf8');
    const rendererSource = readFileSync(resolve(repoRoot, 'src/ui/messageRenderer.js'), 'utf8');
    const directEngineSource = readFileSync(resolve(repoRoot, 'src/components/directline/DirectEngineConnector.js'), 'utf8');

    assert.ok(thinkingSource.includes('_ensureMainChatThinkingContainer()'));
    assert.ok(aiSource.includes('_applyPanelExpandedState('));
    assert.ok(aiSource.includes('_consumeSSEChatStream('));
    assert.ok(kpiSource.includes('_streamEvaluationPrompt('));

    assert.ok(speechSource.includes('Utils.cleanTextForSpeech(text)'));
    assert.ok(rendererSource.includes('Utils.cleanTextForSpeech(text)'));
    assert.ok(directEngineSource.includes('extends EventEmitter'));
    assert.ok(directEngineSource.includes('this._dispatchNonStreamingActivity(activity)'));
});

test('Utils.escapeHtml serves as single source of truth across AI Companion thinking stream, KPI modal, AutoQA, ModelRegistry, and PromptManager', async () => {
    assert.equal(Utils.escapeHtml(null), '');
    assert.equal(Utils.escapeHtml(undefined), '');
    assert.equal(Utils.escapeHtml(42), '42');
    assert.equal(
        Utils.escapeHtml('<script>alert("xss")</script> & \'quote\''),
        '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#039;quote&#039;'
    );

    // Ensure duplicate _escapeHtml / escapeHtml forks are removed from AI & core modules
    for (const relPath of [
        'src/ai/aiCompanion.js',
        'src/ai/companionThinkingController.js',
        'src/ai/companionKPIService.js',
        'src/ai/autoQAEngine.js',
        'src/ai/modelRegistry.js',
        'src/core/application.js'
    ]) {
        const src = readFileSync(resolve(repoRoot, relPath), 'utf8');
        assert.ok(!src.includes('_escapeHtml('), `${relPath} must not retain private _escapeHtml fork`);
    }

    // Set up minimal DOM shim to instantiate AICompanion and exercise thinking + KPI modal paths
    const store = new Map();
    globalThis.localStorage = {
        get length() { return store.size; },
        key: (i) => Array.from(store.keys())[i] ?? null,
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k)
    };

    const makeElement = (tag = 'div') => ({
        tagName: tag.toUpperCase(),
        style: {},
        dataset: {},
        children: [],
        className: '',
        textContent: '',
        innerHTML: '',
        classList: { add() {}, remove() {}, contains() { return false; }, toggle() { return false; } },
        setAttribute(k, v) { this[k] = String(v); },
        getAttribute(k) { return this[k] ?? null; },
        appendChild(child) { this.children.push(child); return child; },
        addEventListener() {},
        querySelectorAll() { return []; },
        querySelector() { return null; }
    });

    globalThis.document = {
        body: makeElement('body'),
        getElementById: () => null,
        querySelectorAll: () => [],
        querySelector: () => null,
        createElement: (tag) => makeElement(tag),
        addEventListener: () => {},
        removeEventListener: () => {}
    };
    const dummySpeechSynthesis = {
        getVoices: () => [],
        speak: () => {},
        cancel: () => {},
        addEventListener: () => {}
    };
    globalThis.speechSynthesis = dummySpeechSynthesis;
    globalThis.window = {
        location: { href: 'http://127.0.0.1:5000/' },
        speechSynthesis: dummySpeechSynthesis,
        addEventListener: () => {},
        dispatchEvent: () => {},
        i18n: { language: 'en', t: (_k, fallback) => fallback || '' },
        Icon: { has: () => false, list: () => [], create: () => makeElement('span') }
    };
    globalThis.CustomEvent = class CustomEvent {
        constructor(type, init = {}) {
            this.type = type;
            this.detail = init.detail;
        }
    };

    const { AICompanion } = await import('../src/ai/aiCompanion.js');
    const companion = Object.create(AICompanion.prototype);
    companion.currentProvider = 'openai<img src=x onerror=alert(1)>';
    companion.isEnabled = true;
    companion.kpiData = {
        accuracy: 8.5,
        helpfulness: 7.5,
        completeness: 9.0,
        humanlikeness: 8.2,
        efficiency: 8.0,
        changes: 3,
        trend: 'stable'
    };
    companion.timeTracking = { avgResponseTime: 1200, totalConversationTime: 60000, messageCount: 4 };
    companion.scrollMainChatToBottom = () => {};

    // 1. Thinking stream formatting & finalization must escape angle brackets, formulas, and script tags
    const untrustedThought = 'Checking formula a < b && c > d\n\nModel output: <img src=x onerror=alert(1)><script>evil()</script>';
    const formattedThought = companion.formatThinkingContentForHTML(untrustedThought);
    assert.ok(!formattedThought.includes('<img'), 'Thinking HTML must escape <img> tags');
    assert.ok(!formattedThought.includes('<script>'), 'Thinking HTML must escape <script> tags');
    assert.ok(formattedThought.includes('a &lt; b &amp;&amp; c &gt; d'), 'Thinking HTML must preserve formula comparisons safely');

    const thinkingDiv = makeElement('div');
    companion.lastAgentResponse = 'Found useful details in the documentation.';
    companion.finalizeThinkingInMainChat(thinkingDiv, 'Step 1: check <template> tag', null);
    assert.ok(thinkingDiv.innerHTML.includes('&lt;template&gt;'), 'Finalized thinking body must be HTML-escaped');
    assert.ok(!thinkingDiv.innerHTML.includes('<template>'), 'Finalized thinking body must not inject raw HTML tags');
    assert.ok(thinkingDiv.innerHTML.includes('<span style='), 'Trusted dynamic conclusion badge remains intact');

    // 2. KPI modal calculation details (HLS LLM summary + provider + breakdown)
    companion.lastHLSEvaluation = {
        breakdown: {
            relevance: '90<svg onload=alert(1)>',
            depth: 85,
            adaptability: 80,
            expressiveness: 88,
            engagement: 82
        },
        overallAssessment: {
            summary: 'Great clarity, but <script>alert("kpi")</script> appeared in raw snippet.',
            standoutQualities: ['<img src=x onerror=alert(2)> empathetic tone'],
            mainWeaknesses: ['<b>minor verbosity</b>']
        }
    };
    const calcHtml = companion.generateCalculationHTML({ type: 'humanlikeness' });
    assert.ok(!calcHtml.includes('<script>'), 'KPI calculation HTML must escape LLM summary script tags');
    assert.ok(!calcHtml.includes('<svg'), 'KPI calculation HTML must escape untrusted breakdown fields');
    assert.ok(!calcHtml.includes('<img'), 'KPI calculation HTML must escape provider strings');
    assert.ok(calcHtml.includes('&lt;script&gt;alert(&quot;kpi&quot;)&lt;/script&gt;'));

    // 3. KPI modal recent 10 conversation messages & contextual analysis
    companion.lastKPIAnalysisContext = [
        'User: How do I render <CustomButton prop="x"> when x < 10?',
        'Agent: Escape it first, never inject <iframe src="javascript:alert(1)"> directly.'
    ].join('\n');
    companion.getAdaptiveConversationContext = () => companion.lastKPIAnalysisContext;

    const contextHtml = companion.generateContextHTML('humanlikeness');
    assert.ok(!contextHtml.includes('<CustomButton'), 'KPI context HTML must escape user angle-bracket code');
    assert.ok(!contextHtml.includes('<iframe'), 'KPI context HTML must escape agent HTML snippets');
    assert.ok(!contextHtml.includes('<img'), 'KPI context HTML must escape LLM standoutQualities');
    assert.ok(contextHtml.includes('&lt;CustomButton prop=&quot;x&quot;&gt; when x &lt; 10?'));
    assert.ok(contextHtml.includes('&lt;iframe src=&quot;javascript:alert(1)&quot;&gt;'));

    // Fallback unparsed context preview must also escape untrusted text
    companion.lastKPIAnalysisContext = 'Raw unparsed note with <script>alert(9)</script>';
    const fallbackContextHtml = companion.generateContextHTML('accuracy<i>');
    assert.ok(!fallbackContextHtml.includes('<script>'), 'Fallback KPI debug preview must escape raw context');
    assert.ok(fallbackContextHtml.includes('&lt;script&gt;alert(9)&lt;/script&gt;'));
});
