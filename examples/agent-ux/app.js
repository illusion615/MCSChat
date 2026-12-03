import { profiles, getProfile } from './profiles.js';
import { connectLive } from './liveTransport.js';
import { ConversationView } from './ConversationView.js';

const $ = id => document.getElementById(id);
let conversation;
let profile;
let connection = null;
let controller = new AbortController();
let revision = 0;
let busy = false;
let connecting = false;
let ready = false;
let watchdog;

function controls() {
    $('send').disabled = busy || connecting || !ready;
    $('message').disabled = busy || connecting || !ready;
    $('liveConfig').disabled = busy || connecting || Boolean(connection);
    $('connect').disabled = busy || connecting || Boolean(connection);
}

function finish() {
    clearTimeout(watchdog);
    busy = false;
    controls();
}

function showError(error) {
    const text = error instanceof Error ? error.message : String(error);
    $('error').textContent = text;
    $('error').hidden = false;
    $('status').textContent = 'Connection or reply failed. Check the error below and reconnect.';
    conversation?.interrupt();
    ready = false;
    connection?.close();
    connection = null;
    controller.abort();
    finish();
}

function onEvent(name, value) {
    if (name === 'error') return showError(value);
    if (name === 'greetingTimeout') {
        ready = true;
        $('status').textContent = 'Connected. No greeting received; you can send a message.';
        controls();
        return;
    }
    try {
        conversation.handle(name, value);
    } catch (error) {
        showError(error);
        return;
    }
    if (name === 'message') {
        ready = true;
        finish();
        $('status').textContent = 'Connected — ready for another message.';
    } else if (name === 'streamCancelled') {
        $('status').textContent = 'The Agent withdrew its partial reply.';
        finish();
    }
}

function reset() {
    revision++;
    controller.abort();
    connection?.close();
    connection = null;
    controller = new AbortController();
    clearTimeout(watchdog);
    busy = connecting = ready = false;
    conversation.clear();
    $('error').hidden = true;
    $('status').textContent = 'Enter your Agent configuration and Connect. No messages are generated locally.';
    controls();
}

async function send(event) {
    event.preventDefault();
    if (busy || connecting) return;
    const text = $('message').value.trim();
    if (!text) {
        $('error').textContent = 'Enter a non-empty message.';
        $('error').hidden = false;
        return;
    }
    if (!ready) return showError(new Error('Connect before sending.'));
    const current = revision;
    const signal = controller.signal;
    $('error').hidden = true;
    conversation.beginTurn(text);
    $('message').value = '';
    busy = true;
    controls();
    $('status').textContent = profile.enableStreaming
        ? 'Waiting for your Agent...' : 'Waiting for the complete reply (this connection does not request streaming)...';
    try {
        watchdog = setTimeout(() => showError(new Error('No final reply within 180 seconds. Reconnect to continue.')), 180_000);
        await connection.send(text);
    } catch (error) {
        if (current !== revision || signal.aborted) return;
        showError(error);
        $('message').value = text;
    } finally {
        if (current === revision && !busy) $('message').focus();
    }
}

async function connect() {
    reset();
    const current = revision;
    const signal = controller.signal;
    connecting = true;
    controls();
    $('status').textContent = 'Connecting to your Agent...';
    const values = Object.fromEntries([
        'credentialSource', 'tokenEndpoint', 'credential', 'appClientId', 'tenantId', 'environmentId', 'schemaName',
    ].map(id => [id, $(id).value]));
    try {
        const session = await connectLive(profile, values, (name, value) => {
            if (current === revision && !signal.aborted) onEvent(name, value);
        }, signal);
        if (current !== revision || signal.aborted) return session.close();
        connection = session;
        $('status').textContent = ready ? 'Connected — ready.' : 'Connected. Waiting for greeting or greeting timeout...';
    } catch (error) {
        if (current === revision && !signal.aborted) showError(error);
    } finally {
        if (current === revision) {
            connecting = false;
            controls();
        }
    }
}

function credentialFields() {
    const source = $('credentialSource').value;
    $('endpointField').hidden = source !== 'tokenEndpoint';
    $('credentialField').hidden = source === 'tokenEndpoint';
    $('credentialLabel').textContent = source === 'secret' ? 'DirectLine secret (local development only)' : 'DirectLine conversation token';
    $('credentialHelp').textContent = source === 'secret'
        ? 'Long-lived channel key, not an Entra client secret. Get it from the Agent’s Settings > Security > Web channel security > Secret 1 or Secret 2. Never distribute it in a public app; use a token endpoint instead.'
        : 'A short-lived, conversation-scoped token, not an Entra access token. Obtain it from your Agent channel token endpoint or your trusted server-side token broker. Use a fresh token for a new conversation.';
}

try {
    conversation = new ConversationView($('history'));
    const id = new URLSearchParams(location.search).get('example') || 'standard-dl';
    profile = getProfile(id);
    document.title = profile.title;
    $('title').textContent = profile.title;
    $('support').textContent = profile.note;
    $('dlFields').hidden = profile.transport !== 'dl';
    $('dteFields').hidden = profile.transport !== 'dte';
    $('dteSetup').hidden = profile.transport !== 'dte';
    $('redirectUri').textContent = location.origin;
    $('behavior').textContent = profile.enableStreaming
        ? 'Response: streaming when the Agent/channel provides incremental content; complete replies are also accepted.'
        : 'Response: complete messages only. GHCP + DirectLine does not request token streaming; wait for the real Agent to finish.';
    for (const [key, value] of Object.entries(profiles)) {
        const link = document.createElement('a');
        link.href = `?example=${key}`;
        link.textContent = value.title;
        if (key === id) link.setAttribute('aria-current', 'page');
        $('examples').append(link);
    }
    $('composer').addEventListener('submit', send);
    $('message').addEventListener('keydown', event => {
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
            event.preventDefault();
            $('composer').requestSubmit();
        }
    });
    $('credentialSource').addEventListener('change', () => {
        reset();
        $('credential').value = '';
        credentialFields();
    });
    $('reset').addEventListener('click', () => { reset(); $('message').focus(); });
    $('connect').addEventListener('click', connect);
    window.addEventListener('pagehide', reset);
    credentialFields();
    reset();
} catch (error) {
    showError(error);
    $('liveConfig').disabled = $('connect').disabled = $('message').disabled = $('send').disabled = true;
}
