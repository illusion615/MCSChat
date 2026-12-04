import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { randomBytes } from 'node:crypto';

import { D2ETurnReducer } from '../src/d2e/activityReducer.js';
import { SseFrameParser } from '../src/d2e/sseParser.js';
import {
    buildConversationCreditExplanationMarkdown,
    buildCreditExplanationMarkdown,
    estimateTurnCredits,
    summarizeConversationCredits,
} from '../../src/utils/streamingActivity.js';
import {
    constantTimeEqual,
    decryptCache,
    encryptCache,
} from '../src/crypto/cacheEnvelope.js';

const fixtureUrl = new URL('../../examples/fixtures/new-agent-3p-replay.json', import.meta.url);

test('New Agent replay reduces to sanitized staged streaming events', async () => {
    const fixture = JSON.parse(await readFile(fixtureUrl, 'utf8'));
    const reducer = new D2ETurnReducer('turn-1');
    const events = fixture.activities.flatMap(activity => reducer.reduce(activity));
    const answers = events.filter(event => event.type === 'answer');
    const finals = events.filter(event => event.type === 'final');

    assert.equal(answers.length, 2);
    assert.equal(answers[0].text, 'The product is');
    assert.equal(answers[1].text, 'The product is a personal AI agent');
    assert.equal(finals.length, 1);
    assert.equal(finals[0].text, 'The product is a personal AI agent.');
    assert.equal(events.some(event => JSON.stringify(event).includes('The user is asking')), false);
    assert.equal(events.some(event => JSON.stringify(event).includes('SHOULD NOT APPEAR')), false);

    const toolEvents = events.filter(event => event.stageId === 'tool:search-1');
    assert.deepEqual(toolEvents.map(event => event.status), ['started', 'completed']);
    assert.deepEqual(toolEvents.map(event => event.stage), ['tool', 'tool']);
});

test('out-of-order answer snapshots and duplicate finals are ignored', () => {
    const reducer = new D2ETurnReducer('turn-2');
    const first = reducer.reduce({
        type: 'typing',
        text: 'newer',
        channelData: { streamType: 'streaming', streamSequence: 2 },
    });
    const obsolete = reducer.reduce({
        type: 'typing',
        text: 'older',
        channelData: { streamType: 'streaming', streamSequence: 1 },
    });
    const final = reducer.reduce({
        type: 'message',
        text: 'complete',
        channelData: { streamType: 'final' },
    });
    const duplicate = reducer.reduce({ type: 'message', text: 'duplicate' });

    assert.equal(first[0].text, 'newer');
    assert.deepEqual(obsolete, []);
    assert.equal(final.at(-1).type, 'final');
    assert.deepEqual(duplicate, []);
});

test('SSE parser handles CRLF, comments, ids, and multiline data', () => {
    const parser = new SseFrameParser();
    const frames = [
        ...parser.push(': keep-alive\r\nevent: answer\r\nid: 4\r\ndata: {"text":\r\n'),
        ...parser.push('data: "hello"}\r\n\r\n'),
        ...parser.end(),
    ];
    assert.deepEqual(frames, [{
        event: 'answer',
        id: '4',
        data: '{"text":\n"hello"}',
    }]);
});

test('AES-GCM cache envelope round-trips and rejects tampering', () => {
    const key = randomBytes(32);
    const encrypted = encryptCache('serialized-msal-cache', key);
    assert.equal(decryptCache(encrypted, key).toString('utf8'), 'serialized-msal-cache');

    const parsed = JSON.parse(encrypted.toString('utf8'));
    parsed.ciphertext = Buffer.from('tampered').toString('base64');
    assert.throws(
        () => decryptCache(Buffer.from(JSON.stringify(parsed)), key),
        /authentication failed/
    );
});

test('constant-time comparison accepts equal values and rejects unequal values', () => {
    assert.equal(constantTimeEqual('same-value', 'same-value'), true);
    assert.equal(constantTimeEqual('same-value', 'different'), false);
});

test('estimateTurnCredits recognizes Classic D2E informative and typing streaming frames as Generative (2.0 Cr lower bound) instead of 1.0 Cr Classic', () => {
    // Turn 1: Classic D2E emits informative progress frames + plain final message without streamType="final"
    const turn1 = estimateTurnCredits({
        userText: 'agent flow+generative answer: Which two assistants are the core of Lenovo AI Now?',
        answerText: 'The two core assistants of Lenovo AI Now are Knowledge Assistant and PC Assistant.',
        activities: [
            { type: 'typing', text: '正在搜索知识来源...', channelData: { streamType: 'informative', streamSequence: 1 } },
            { type: 'typing', text: '正在生成回答...', channelData: { streamType: 'informative', streamSequence: 2 } },
            { type: 'message', text: 'The two core assistants of Lenovo AI Now are Knowledge Assistant and PC Assistant.', channelData: { feedbackLoop: { type: 'default' } } },
        ],
        isHarness: false,
    });
    assert.equal(turn1.mode, 'M1-Standard');
    assert.equal(turn1.genAnswers, 1);
    assert.equal(turn1.classic, 0);
    assert.equal(turn1.estimatedCredits, 2.0);
    assert.equal(turn1.traceStripped, true);
    assert.equal(turn1.informativeSteps, 2);
    assert.match(turn1.breakdownText, /客户端可观测下界/);

    // Turn 2: Classic D2E emits typing streaming delta chunks + plain final message
    const turn2 = estimateTurnCredits({
        userText: 'What file formats can be imported to build a personal knowledge base in Lenovo AI Now?',
        answerText: 'Documents such as PDF, Word, PowerPoint, and Excel can be imported.',
        activities: [
            { type: 'typing', text: '正在搜索知识来源...', channelData: { streamType: 'informative', streamSequence: 1 } },
            { type: 'typing', text: 'Documents such as ', channelData: { streamType: 'streaming', chunkType: 'delta', streamSequence: 2 } },
            { type: 'typing', text: 'PDF, Word, PowerPoint, and Excel can be imported.', channelData: { streamType: 'streaming', chunkType: 'delta', streamSequence: 3 } },
            { type: 'message', text: 'Documents such as PDF, Word, PowerPoint, and Excel can be imported.' },
        ],
        isHarness: false,
    });
    assert.equal(turn2.mode, 'M1-Standard');
    assert.equal(turn2.genAnswers, 1);
    assert.equal(turn2.classic, 0);
    assert.equal(turn2.estimatedCredits, 2.0);
    assert.equal(turn2.traceStripped, true);
    assert.equal(turn2.streamingChunks, 2);

    const md = buildCreditExplanationMarkdown(turn1);
    assert.match(md, /可观测下界/);
    assert.match(md, /DynamicPlanStepTriggered/);
    assert.match(md, /17\\text\{–\}20\\text\{ Cr\}/);

    const conv = summarizeConversationCredits([
        { turnId: 1, question: 'Q1', estimate: turn1 },
        { turnId: 2, question: 'Q2', estimate: turn2 },
    ]);
    assert.equal(conv.estimatedCredits, 4.0);
    assert.equal(conv.hasTraceStripped, true);
    const convMd = buildConversationCreditExplanationMarkdown(conv, { userLabel: 'Wells Zhang', conversationId: 'conv-123' });
    assert.match(convMd, /可观测下界/);
    assert.match(convMd, /≥ 2\.00 Cr/);
});

test('estimateTurnCredits keeps pure static Classic reply at 1.0 Cr and full-trace Standard turn at exact M1 sum', () => {
    const staticTurn = estimateTurnCredits({
        userText: 'hi',
        answerText: 'Hello, which knowledge domain are you interested in?',
        activities: [
            { type: 'typing', text: null, channelData: null, entities: [] },
            { type: 'message', text: 'Hello, which knowledge domain are you interested in?' },
        ],
        isHarness: false,
    });
    assert.equal(staticTurn.mode, 'M1-Standard');
    assert.equal(staticTurn.classic, 1);
    assert.equal(staticTurn.genAnswers, 0);
    assert.equal(staticTurn.estimatedCredits, 1.0);

    const fullTraceTurn = estimateTurnCredits({
        userText: 'Which two assistants are the core of Lenovo AI Now?',
        answerText: 'Knowledge Assistant and PC Assistant.',
        activities: [
            { type: 'event', valueType: 'DynamicPlanStepTriggered', value: { taskDialogId: 'InvokeFlowAction' } },
            { type: 'event', valueType: 'DynamicPlanStepTriggered', value: { taskDialogId: 'SearchConnectorTool' } },
            { type: 'event', valueType: 'KnowledgeTraceData', value: { source: 'TenantGraphGrounding' } },
            { type: 'typing', text: 'Searching...', channelData: { streamType: 'informative' } },
            { type: 'message', text: 'Knowledge Assistant and PC Assistant.', channelData: { streamType: 'final' } },
        ],
        isHarness: false,
    });
    assert.equal(fullTraceTurn.mode, 'M1-Standard');
    assert.equal(fullTraceTurn.traceStripped, false);
    assert.equal(fullTraceTurn.hooksFlows, 1);
    assert.equal(fullTraceTurn.tools, 1);
    assert.equal(fullTraceTurn.graphGroundings, 1);
    assert.equal(fullTraceTurn.genAnswers, 0);
    assert.equal(fullTraceTurn.estimatedCredits, 15.13);
});
