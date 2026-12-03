import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { profiles, getProfile, validateLiveConfig } from './profiles.js';
import { createReplayReducer, replayTurn } from './replayTransport.js';
import { connectLive } from './liveTransport.js';
import { DirectLineService } from '../../src/components/directline/DirectLineService.js';
import { DirectEngineConnector } from '../../src/components/directline/DirectEngineConnector.js';
import { getThoughtTexts, mergeReasoningText } from '../../src/utils/streamingActivity.js';
import { ConversationView } from './ConversationView.js';

const snapshot = events => (name, value) => events.push({ name, value: { ...value } });
const tokenFor = user => `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify(user === undefined ? {} : { user })).toString('base64url')}.test-signature`;

for (const [id, profile] of Object.entries(profiles)) {
    test(`${id}: deterministic replay completes one answer without late/duplicate text`, async () => {
        const events = [];
        await replayTurn(profile, 'hello', { onEvent: snapshot(events), delay: 0 });
        const finals = events.filter(event => event.name === 'message');
        const chunks = events.filter(event => event.name === 'messageChunk');
        assert.equal(finals.length, 1);
        assert.equal(chunks.length, profile.enableStreaming ? 3 : 0);
        assert.equal(finals[0].value.text, `This is a synthetic ${profile.title} reply to: hello`);
        assert.equal(finals[0].value.isComplete, true);
        if (chunks.length) assert.equal(chunks[0].value.id, finals[0].value.id);
        assert.ok(events.every(event => !event.value.text?.includes('LATE CHUNK')));
        const tools = events.filter(event => event.name === 'toolCall');
        assert.equal(tools.length, profile.harness === 'ghcp' && profile.enableStreaming ? 2 : 0);
        if (tools.length) assert.equal(tools[0].value.id, tools[1].value.id);
    });

    test(`${id}: transport failure never produces a success event`, async () => {
        const events = [];
        await assert.rejects(replayTurn(profile, 'fail', {
            onEvent: snapshot(events), scenario: 'failure', delay: 0,
        }), /Simulated transport failure/);
        assert.equal(events.filter(event => event.name === 'messageChunk').length, profile.enableStreaming ? 2 : 0);
        assert.equal(events.filter(event => event.name === 'message').length, 0);
    });

    test(`${id}: abort stops replay without leaking subsequent events`, async () => {
        const controller = new AbortController();
        const events = [];
        await assert.rejects(replayTurn(profile, 'stop', {
            signal: controller.signal, delay: 1,
            onEvent: (name, value) => {
                snapshot(events)(name, value);
                controller.abort();
            },
        }), { name: 'AbortError' });
        assert.equal(events.length, 1);
    });
}

test('four profiles keep harness, transport, and support state separate', () => {
    assert.equal(Object.keys(profiles).length, 4);
    assert.equal(getProfile('ghcp-dl').enableStreaming, true);
    assert.equal(getProfile('standard-dl').enableStreaming, true);
    assert.equal(getProfile('ghcp-dte').runtimeFamily, 'agentic3p');
    assert.equal(getProfile('standard-dte').runtimeFamily, undefined);
    assert.throws(() => getProfile('__proto__'), /Unknown example/);
    assert.throws(() => getProfile('unknown'), /Unknown example/);
});

test('live configurations reject missing values and never preset an environment', () => {
    assert.throws(() => validateLiveConfig(profiles['standard-dl'], { credentialSource: 'secret', credential: ' ' }), /secret/);
    assert.throws(() => validateLiveConfig(profiles['standard-dte'], {}), /appClientId/);
    const fields = { appClientId: ' app ', tenantId: 'tenant', environmentId: 'env', schemaName: 'schema' };
    assert.deepEqual(validateLiveConfig(profiles['ghcp-dte'], fields), {
        appClientId: 'app', tenantId: 'tenant', environmentId: 'env', schemaName: 'schema', runtimeFamily: 'agentic3p',
    });
    assert.deepEqual(validateLiveConfig(profiles['standard-dl'], {
        credentialSource: 'secret', credential: ' test ', tenantId: 'ignored',
    }), { credentialSource: 'secret', credential: 'test' });
});

test('both DirectLine profiles accept explicit channel token, secret, or token endpoint', () => {
    for (const id of ['standard-dl', 'ghcp-dl']) {
        for (const source of ['token', 'secret']) {
            assert.deepEqual(validateLiveConfig(profiles[id], { credentialSource: source, credential: ' test ' }),
                { credentialSource: source, credential: 'test' });
        }
        assert.deepEqual(validateLiveConfig(profiles[id], {
            credentialSource: 'tokenEndpoint', tokenEndpoint: ' https://example.com/token?agent=a ',
        }), { credentialSource: 'tokenEndpoint', tokenEndpoint: 'https://example.com/token?agent=a' });
    }
    assert.throws(() => validateLiveConfig(profiles['standard-dl'], { credentialSource: 'typo' }), /credential source/);
    for (const tokenEndpoint of ['not a URL', 'javascript:alert(1)', 'http://example.com/token', 'https://user:pass@example.com/token']) {
        assert.throws(() => validateLiveConfig(profiles['standard-dl'], { credentialSource: 'tokenEndpoint', tokenEndpoint }), /URL|HTTPS/);
    }
});

test('Standard reducer drops out-of-order chunks and can be recreated for a fresh session', () => {
    const activity = (text, sequence) => ({
        type: 'typing', text, channelData: { streamId: 'a', streamType: 'streaming', streamSequence: sequence },
    });
    const reduce = createReplayReducer(profiles['standard-dl']);
    assert.equal(reduce(activity('first', 2))[0].value.text, 'first');
    assert.deepEqual(reduce(activity('bad', 1)), []);
    assert.equal(createReplayReducer(profiles['standard-dl'])(activity('new', 1))[0].value.text, 'new');
});

test('Standard reducer preserves streamed content when a divergent fallback final arrives', () => {
    const reduce = createReplayReducer(profiles['standard-dl']);
    const text = 'A detailed useful answer. '.repeat(12);
    reduce({ type: 'typing', text, channelData: { streamType: 'streaming', streamId: 'a' } });
    const events = reduce({ type: 'message', id: 'final', text: 'Escalating.', channelData: { streamType: 'final', streamId: 'a' } });
    assert.deepEqual(events.map(event => event.value.text), [text, 'Escalating.']);
});

test('both harness reducers expose empty-final cancellation rather than a successful answer', () => {
    for (const profile of [profiles['standard-dl'], profiles['ghcp-dte']]) {
        const reduce = createReplayReducer(profile);
        reduce({ type: 'typing', text: 'partial', channelData: { streamType: 'streaming', streamId: 'a' } });
        const events = reduce({ type: 'message', text: '', channelData: { streamType: 'final', streamId: 'a' } });
        assert.equal(events[0].name, 'streamCancelled');
    }
});

test('GHCP snapshots can revise text and reasoning stays separate from the answer', () => {
    const reduce = createReplayReducer(profiles['ghcp-dte']);
    const chunk = text => ({ type: 'typing', text, channelData: { streamType: 'streaming' } });
    reduce(chunk('Initial wording'));
    assert.equal(reduce(chunk('Revised answer'))[0].value.text, 'Revised answer');
    const events = reduce({ type: 'typing', entities: [{ type: 'thought', text: 'Planning' }] });
    assert.equal(events[0].name, 'reasoning');
    assert.equal(events[0].value.text, 'Planning');
});

test('unknown replay scenarios and blank prompts fail explicitly', async () => {
    await assert.rejects(replayTurn(profiles['standard-dl'], ' ', { onEvent() {} }), /Enter a message/);
    await assert.rejects(replayTurn(profiles['standard-dl'], 'hello', { onEvent() {}, scenario: 'typo' }), /Unknown replay scenario/);
});

for (const options of [undefined, { credentialType: 'token' }, { credentialType: 'secret', enableStreaming: false }, { credentialType: 'token', enableStreaming: false }]) {
    test(`DirectLine SDK options and stream policy: ${JSON.stringify(options)}`, async t => {
        const sent = [];
        const scheduled = [];
        let sdkOptions;
        const previous = globalThis.DirectLine;
        globalThis.DirectLine = { DirectLine: class {
            constructor(config) {
                sdkOptions = config;
                this.activity$ = this.connectionStatus$ = { subscribe: () => ({ unsubscribe() {} }) };
            }
            postActivity(activity) {
                sent.push(activity);
                return { subscribe: next => next('posted') };
            }
            end() {}
        } };
        t.mock.method(globalThis, 'setTimeout', (callback, delay) => {
            scheduled.push({ callback, delay });
            return 0;
        });
        try {
            const service = new DirectLineService(options);
            const type = options?.credentialType || 'secret';
            const credential = type === 'token' ? tokenFor() : 'test-credential';
            assert.equal(await service.connect(` ${credential} `), true);
            assert.equal(sdkOptions[type], credential);
            assert.equal(sdkOptions[type === 'token' ? 'secret' : 'token'], undefined);
            await service.sendMessage('hello');
            await service.sendCardResponse({ choice: 1 });
            service.sendGreeting();
            scheduled.find(item => item.delay === 500).callback();
            const expected = options?.enableStreaming === false ? undefined : 'stream';
            const streamed = sent.filter(activity => activity.type === 'message' || activity.name === 'startConversation');
            assert.equal(streamed.length, 3);
            for (const activity of streamed) assert.equal(activity.deliveryMode, expected);
            service.disconnect();
        } finally {
            if (previous === undefined) delete globalThis.DirectLine;
            else globalThis.DirectLine = previous;
        }
    });
}

test('DirectLine constructor rejects invalid credential and streaming policies', () => {
    assert.throws(() => new DirectLineService({ credentialType: 'unknown' }), /credentialType/);
    assert.throws(() => new DirectLineService({ enableStreaming: 'false' }), /enableStreaming/);
});

test('token endpoint HTTP failures and missing tokens remain explicit', async t => {
    const profile = profiles['ghcp-dl'];
    const config = { credentialSource: 'tokenEndpoint', tokenEndpoint: 'https://example.com/token' };
    const signal = new AbortController().signal;
    const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('denied', { status: 403 }));
    await assert.rejects(connectLive(profile, config, () => {}, signal), /HTTP 403/);
    fetchMock.mock.mockImplementation(async () => Response.json({}));
    await assert.rejects(connectLive(profile, config, () => {}, signal), /non-empty token/);
    fetchMock.mock.mockImplementation(async () => Response.json(null));
    await assert.rejects(connectLive(profile, config, () => {}, signal), /non-empty token/);
    fetchMock.mock.mockImplementation(async () => new Response('not JSON'));
    await assert.rejects(connectLive(profile, config, () => {}, signal), /valid JSON/);
});

test('public entry has real connection fields and no simulation path', () => {
    const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
    const app = readFileSync(new URL('./app.js', import.meta.url), 'utf8');
    assert.doesNotMatch(app, /replayTransport|replayTurn/);
    assert.doesNotMatch(html, /id=["'](?:mode|scenario|liveOption)["']/);
    for (const id of ['tokenEndpoint', 'credential', 'appClientId', 'tenantId', 'environmentId', 'schemaName']) {
        assert.match(html, new RegExp(`id="${id}"[^>]*aria-describedby=`));
    }
    assert.match(html, /CopilotStudio\.Copilots\.Invoke/);
    const marked = html.indexOf('src="../../lib/marked.min.js"');
    const purifier = html.indexOf('src="../../lib/purify.min.js"');
    const appScript = html.indexOf('src="./app.js"');
    assert.ok(marked > 0 && purifier > marked && appScript > purifier);
});

test('conversation view requires a Markdown parser and sanitizer before rendering', () => {
    const marked = globalThis.marked;
    const purifier = globalThis.DOMPurify;
    try {
        globalThis.marked = undefined;
        globalThis.DOMPurify = undefined;
        assert.throws(() => new ConversationView({}), /Markdown libraries failed to load/);
    } finally {
        if (marked === undefined) delete globalThis.marked;
        else globalThis.marked = marked;
        if (purifier === undefined) delete globalThis.DOMPurify;
        else globalThis.DOMPurify = purifier;
    }
});

function mockDirectLine(t) {
    const sent = [];
    const timers = [];
    const logs = [];
    let receive;
    const previous = globalThis.DirectLine;
    globalThis.DirectLine = { DirectLine: class {
        constructor(config) {
            Object.assign(this, config);
            this.conversationId = 'test-conversation';
            this.activity$ = { subscribe: handler => {
                receive = handler;
                return { unsubscribe() {} };
            } };
            this.connectionStatus$ = { subscribe: () => ({ unsubscribe() {} }) };
        }
        postActivity(activity) {
            sent.push(activity);
            return { subscribe: next => next('posted') };
        }
        end() {}
    } };
    t.after(() => {
        if (previous === undefined) delete globalThis.DirectLine;
        else globalThis.DirectLine = previous;
    });
    t.mock.method(globalThis, 'setTimeout', (callback, delay) => {
        timers.push({ callback, delay });
        return 0;
    });
    t.mock.method(console, 'log', (...args) => logs.push(args));
    t.mock.method(console, 'group', () => {});
    t.mock.method(console, 'groupEnd', () => {});
    return { sent, timers, logs, receive: activity => receive(activity) };
}

test('bound token identity filters roleless user echoes, not matching bot text', async t => {
    const sdk = mockDirectLine(t);
    const service = new DirectLineService({ credentialType: 'token' });
    const user = 'dl_bound-user';
    const messages = [];
    const chunks = [];
    const greetings = [];
    service.on('message', entry => messages.push(entry));
    service.on('messageChunk', entry => chunks.push(entry));
    service.on('greeting', entry => greetings.push(entry));
    assert.equal(await service.connect(tokenFor(user)), true);
    sdk.receive({ type: 'message', from: { id: user }, text: 'same text' });
    sdk.receive({ type: 'message', from: { id: 'another-id', role: 'user' }, text: 'same text' });
    sdk.receive({ type: 'typing', from: { id: user }, text: 'same text', channelData: { streamType: 'streaming' } });
    assert.equal(messages.length, 0);
    assert.equal(chunks.length, 0);
    assert.equal(greetings.length, 0);
    sdk.receive({ type: 'message', id: 'bot-message', from: { id: 'bot-id', role: 'bot' }, text: 'same text' });
    assert.equal(messages.length, 1);
    assert.equal(messages[0].text, 'same text');
    assert.equal(greetings.length, 1);
    await service.sendMessage('test');
    await service.sendCardResponse({ choice: 1 });
    service.sendGreeting();
    sdk.timers.find(timer => timer.delay === 500).callback();
    for (const activity of sdk.sent) assert.equal(activity.from.id, user);
    assert.deepEqual(sdk.sent.find(activity => activity.type === 'conversationUpdate').membersAdded, [{ id: user }]);
    service.disconnect();
});

test('reconnect replaces token identity and unbound tokens retain the default identity', async t => {
    const sdk = mockDirectLine(t);
    const service = new DirectLineService({ credentialType: 'token' });
    await service.connect(tokenFor('dl_first'));
    await service.sendMessage('first');
    await service.reconnect(tokenFor('dl_second'));
    await service.sendMessage('second');
    await service.reconnect(tokenFor());
    await service.sendMessage('unbound');
    assert.deepEqual(sdk.sent.map(activity => activity.from.id), ['dl_first', 'dl_second', 'user']);
    service.disconnect();
});

test('unreadable token identity warns without printing credentials or bypassing the SDK', async t => {
    const sdk = mockDirectLine(t);
    const warnings = [];
    t.mock.method(console, 'warn', (...args) => warnings.push(args));
    const service = new DirectLineService({ credentialType: 'token' });
    assert.equal(await service.connect('opaque-test-credential'), true);
    await service.sendMessage('test');
    assert.equal(sdk.sent[0].from.id, 'user');
    assert.equal(warnings.length, 1);
    assert.ok(!JSON.stringify(warnings).includes('opaque-test-credential'));
    service.disconnect();
});

test('token-bound identity is preserved in upload URL and multipart activity', async t => {
    const sdk = mockDirectLine(t);
    const user = 'dl_bound-用户';
    const token = tokenFor(user);
    const service = new DirectLineService({ credentialType: 'token' });
    await service.connect(token);
    const previous = globalThis.XMLHttpRequest;
    let url;
    let body;
    globalThis.XMLHttpRequest = class {
        constructor() {
            this.listeners = {};
            this.status = 200;
            this.statusText = 'OK';
            this.responseText = '{"id":"upload-id"}';
        }
        open(method, target) { url = target; }
        setRequestHeader() {}
        addEventListener(name, handler) { this.listeners[name] = handler; }
        getAllResponseHeaders() { return 'Content-Type: application/json'; }
        send(form) {
            body = form;
            this.listeners.load();
        }
    };
    t.after(() => {
        if (previous === undefined) delete globalThis.XMLHttpRequest;
        else globalThis.XMLHttpRequest = previous;
    });
    const id = await service.sendMessageWithFiles('test upload', [new File(['test'], 'test.txt', { type: 'text/plain' })]);
    assert.equal(id, 'upload-id');
    assert.ok(url.endsWith(`userId=${encodeURIComponent(user)}`));
    assert.equal(JSON.parse(await body.get('activity').text()).from.id, user);
    assert.ok(!JSON.stringify(sdk.logs).includes(token.slice(0, 20)));
    service.disconnect();
});

test('thought delta chunks preserve leading spaces and replace chunks reset cleanly', () => {
    const chunks = [
        { type: 'typing', entities: [{ type: 'thought', text: "The user's" }, { type: 'streaminfo', streamType: 'streaming', chunkType: 'delta' }] },
        { type: 'typing', entities: [{ type: 'thought', text: ' first' }, { type: 'streaminfo', streamType: 'streaming', chunkType: 'delta' }] },
        { type: 'typing', entities: [{ type: 'thought', text: ' message' }, { type: 'streaminfo', streamType: 'streaming', chunkType: 'delta' }] },
    ];
    let reasoning = '';
    for (const activity of chunks) {
        for (const text of getThoughtTexts(activity)) {
            reasoning = mergeReasoningText(reasoning, text, 'delta');
        }
    }
    assert.equal(reasoning, "The user's first message");
    reasoning = mergeReasoningText(reasoning, 'Full replacement thought.', 'replace');
    assert.equal(reasoning, 'Full replacement thought.');
});

test('DirectEngineConnector supports multi-stream turns without dropping the second answer after the first final', () => {
    const connector = new DirectEngineConnector();
    connector._config = { runtimeFamily: 'agentic3p' };
    const messages = [];
    const reasonings = [];
    const tools = [];
    connector.on('message', entry => messages.push(entry));
    connector.on('reasoning', r => reasonings.push(r));
    connector.on('toolCall', tc => tools.push(tc));

    connector._handleActivity({ type: 'typing', entities: [{ type: 'thought', text: 'Plan' }, { type: 'streaminfo', streamType: 'streaming', chunkType: 'delta' }] });
    connector._handleActivity({ type: 'typing', entities: [{ type: 'thought', text: ' step' }, { type: 'streaminfo', streamType: 'streaming', chunkType: 'delta' }] });
    connector._handleActivity({ type: 'typing', text: "I've", entities: [{ type: 'streaminfo', streamType: 'streaming', chunkType: 'delta' }] });
    connector._handleActivity({ type: 'typing', text: ' set the domain.', entities: [{ type: 'streaminfo', streamType: 'streaming', chunkType: 'delta' }] });
    connector._handleActivity({ type: 'message', id: 'msg-1', text: "I've set the domain.", entities: [{ type: 'streaminfo', streamType: 'final' }] });
    connector._handleActivity({ type: 'typing', text: 'Calling tool', entities: [{ type: 'toolCall', tool_call_id: 'tc-1', tool_display_name: 'Search', status: 'started' }, { type: 'streaminfo', streamType: 'informative' }] });
    connector._handleActivity({ type: 'typing', text: 'Tool completed', entities: [{ type: 'toolCall', tool_call_id: 'tc-1', tool_display_name: 'Search', status: 'completed' }, { type: 'streaminfo', streamType: 'informative' }] });
    connector._handleActivity({ type: 'typing', text: 'Here', entities: [{ type: 'streaminfo', streamType: 'streaming', chunkType: 'delta' }] });
    connector._handleActivity({ type: 'typing', text: ' is the answer.', entities: [{ type: 'streaminfo', streamType: 'streaming', chunkType: 'delta' }] });
    connector._handleActivity({ type: 'message', id: 'msg-2', text: 'Here is the answer.', entities: [{ type: 'streaminfo', streamType: 'final' }] });
    connector._handleActivity({ type: 'typing', text: 'Late snapshot', entities: [{ type: 'streaminfo', streamType: 'streaming' }] });

    assert.equal(reasonings.length, 2);
    assert.equal(reasonings[1].text, ' step');
    assert.equal(tools.length, 2);
    assert.equal(messages.length, 2);
    assert.equal(messages[0].text, "I've set the domain.");
    assert.equal(messages[1].text, 'Here is the answer.');
    assert.notEqual(messages[0], messages[1]);
});

test('DirectLineService works whether GHCP DirectLine streaming flag is enabled or disabled', async t => {
    const sdk = mockDirectLine(t);
    const service = new DirectLineService({ credentialType: 'secret', enableStreaming: true });
    const chunks = [];
    const messages = [];
    const reasonings = [];
    const tools = [];
    service.on('messageChunk', entry => chunks.push({ id: entry.id, text: entry.text }));
    service.on('message', entry => messages.push({ id: entry.id, text: entry.text }));
    service.on('reasoning', r => reasonings.push(r));
    service.on('toolCall', tc => tools.push(tc));
    await service.connect('test-secret');

    // Case 1: Feature flag OFF — server sends only complete message activities
    sdk.receive({ type: 'message', id: 'one-shot-1', from: { id: 'bot' }, text: 'Complete reply without streaming.' });
    assert.equal(messages.length, 1);
    assert.equal(messages[0].text, 'Complete reply without streaming.');

    // Case 2: Feature flag ON — server sends thought entities, toolCall entities, streaming chunks, and final message
    sdk.receive({ type: 'typing', from: { id: 'bot' }, entities: [{ type: 'thought', text: 'Thinking' }, { type: 'streaminfo', streamType: 'streaming', chunkType: 'delta' }] });
    sdk.receive({ type: 'typing', from: { id: 'bot' }, entities: [{ type: 'toolCall', tool_call_id: 'dl-tc', tool_display_name: 'Lookup', status: 'completed' }, { type: 'streaminfo', streamType: 'informative' }] });
    sdk.receive({ type: 'typing', from: { id: 'bot' }, text: 'Streamed', channelData: { streamType: 'streaming', streamId: 'dl-s1', streamSequence: 1, chunkType: 'delta' } });
    sdk.receive({ type: 'typing', from: { id: 'bot' }, text: ' answer.', channelData: { streamType: 'streaming', streamId: 'dl-s1', streamSequence: 2, chunkType: 'delta' } });
    sdk.receive({ type: 'message', id: 'dl-final-1', from: { id: 'bot' }, text: 'Streamed answer.', channelData: { streamType: 'final', streamId: 'dl-s1' } });

    assert.equal(reasonings.length, 1);
    assert.equal(reasonings[0].text, 'Thinking');
    assert.equal(tools.length, 1);
    assert.equal(chunks.length, 2);
    assert.equal(messages.length, 2);
    assert.equal(messages[1].text, 'Streamed answer.');
    service.disconnect();
});
