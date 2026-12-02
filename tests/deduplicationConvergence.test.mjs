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

test('BaseLoggingManager provides single source of truth for both simple and advanced logging managers', async () => {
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
    const { default: AdvancedLoggingManager } = await import('../src/services/loggingManager.js');

    const simpleLogger = new SimpleLoggingManager();
    assert.ok(simpleLogger instanceof BaseLoggingManager);
    const id1 = simpleLogger.info('ui', 'Button clicked', { button: 'send' });
    const id2 = simpleLogger.warn('unknown_cat', 'Fallback category check');
    assert.ok(id1 && id2);
    assert.equal(simpleLogger.getLogs({ category: 'system' }).length, 1);
    simpleLogger.saveLogsToStorage();

    const advancedLogger = new AdvancedLoggingManager();
    assert.ok(advancedLogger instanceof BaseLoggingManager);
    await advancedLogger.loadLogsFromStorage();
    assert.ok(advancedLogger.logs.length >= 2);
    advancedLogger.destroy();
});

test('AICompanion thinking container, panel expansion, SSE streaming, and speech cleaning converge on single helpers', () => {
    const aiSource = readFileSync(resolve(repoRoot, 'src/ai/aiCompanion.js'), 'utf8');
    const speechSource = readFileSync(resolve(repoRoot, 'src/services/speechEngine.js'), 'utf8');
    const rendererSource = readFileSync(resolve(repoRoot, 'src/ui/messageRenderer.js'), 'utf8');
    const directEngineSource = readFileSync(resolve(repoRoot, 'src/components/directline/DirectEngineConnector.js'), 'utf8');

    assert.ok(aiSource.includes('_ensureMainChatThinkingContainer()'));
    assert.ok(aiSource.includes('_applyPanelExpandedState('));
    assert.ok(aiSource.includes('_consumeSSEChatStream('));
    assert.ok(aiSource.includes('_streamEvaluationPrompt('));

    assert.ok(speechSource.includes('Utils.cleanTextForSpeech(text)'));
    assert.ok(rendererSource.includes('Utils.cleanTextForSpeech(text)'));
    assert.ok(directEngineSource.includes('extends EventEmitter'));
    assert.ok(directEngineSource.includes('this._dispatchNonStreamingActivity(activity)'));
});
