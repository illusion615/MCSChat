/**
 * LocalRouterConnector
 * ---------------------------------------------------------------------------
 * UI-independent transport connector for the local D2E Router (`/v1` REST/SSE
 * or loopback `/admin/api/verification` passthrough when credentials are omitted
 * in same-origin local mode).
 *
 * Exposes the exact same EventEmitter contract and `MessageEntry` lifecycle as
 * `DirectLineService` and `DirectEngineConnector`:
 *   `statusChange`, `connected`, `disconnected`, `greetingTimeout`,
 *   `typing`, `informative`, `reasoning`, `toolCall`,
 *   `messageChunk`, `message`, `streamCancelled`, `activity`, `error`.
 *
 * Zero DOM dependencies.
 *
 * @version 1.0.0
 */

import { EventEmitter, MessageEntry } from './DirectLineService.js';
import { getStreamInfo, mergeAgenticSnapshot } from '../../utils/streamingActivity.js';

const CONNECTOR_VERSION = '1.0.0';
const DEFAULT_ROUTER_BASE_URL = 'http://127.0.0.1:8090';
const DEFAULT_AGENT_ID = 'knowledge-new';

function normalizeBaseUrl(rawUrl) {
    const trimmed = String(rawUrl || DEFAULT_ROUTER_BASE_URL).trim();
    const parsed = new URL(trimmed);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error('Router base URL must use http or https.');
    }
    return parsed.toString().replace(/\/+$/, '');
}

function createSyntheticStageActivity(event) {
    const stage = String(event.stage || event.stageId || 'working');
    const status = String(event.status || 'started');
    const timestamp = new Date().toISOString();

    if (stage === 'reasoning' || String(event.stageId || '').startsWith('reasoning')) {
        return {
            type: 'typing',
            timestamp,
            entities: [{
                type: 'thought',
                text: status === 'completed'
                    ? 'Reasoning completed.'
                    : 'Reasoning over conversation context…',
            }],
        };
    }

    if (stage === 'tool' || String(event.stageId || '').startsWith('tool:')) {
        const rawToolName = String(event.stageId || '').replace(/^tool:/, '') || 'Tool';
        return {
            type: 'typing',
            timestamp,
            entities: [{
                type: 'toolCall',
                tool_call_id: event.stageId || rawToolName,
                tool_display_name: rawToolName,
                status,
                duration_ms: event.durationMs,
            }],
        };
    }

    return {
        type: 'typing',
        text: status === 'completed' ? 'Processing completed' : 'Working…',
        timestamp,
        channelData: { streamType: 'informative' },
    };
}

export class LocalRouterConnector extends EventEmitter {
    constructor({ fetchImpl } = {}) {
        super('LocalRouterConnector');
        this._fetch = fetchImpl || ((...args) => fetch(...args));
        this._status = 'disconnected';
        this._config = null; // { baseUrl, apiKey?, agentId? }
        this._conversationId = null;
        this._identity = null;
        this._entries = [];
        this._initContext = null;
        this._turnCounter = 0;
        this._activeTurnAbort = null;
        this._greetingTimer = null;
        console.log(`🛤️ [LocalRouterConnector] v${CONNECTOR_VERSION} loaded`);
    }

    getStatus() {
        return this._status;
    }

    getHistory() {
        return this._entries.filter((entry) => entry.from?.id !== 'user');
    }

    getConversationId() {
        return this._conversationId;
    }

    getAccountIdentity() {
        return this._identity;
    }

    setInitContext(context) {
        this._initContext = context && typeof context === 'object' && Object.keys(context).length > 0
            ? { ...context }
            : null;
    }

    _setStatus(nextStatus) {
        if (this._status === nextStatus) return;
        this._status = nextStatus;
        this.emit('statusChange', nextStatus);
        if (nextStatus === 'connected') this.emit('connected');
        if (nextStatus === 'disconnected') this.emit('disconnected');
    }

    _authHeaders(extra = {}) {
        const headers = { ...extra };
        const apiKey = String(this._config?.apiKey || '').trim();
        if (apiKey) {
            headers.Authorization = `Bearer ${apiKey}`;
            headers['X-API-Key'] = apiKey;
        }
        return headers;
    }

    _credentialsMode() {
        const apiKey = String(this._config?.apiKey || '').trim();
        return apiKey ? 'omit' : 'include';
    }

    async _bootstrapLoopbackIfNeeded(baseUrl) {
        const apiKey = String(this._config?.apiKey || '').trim();
        if (apiKey) return;
        const response = await this._fetch(`${baseUrl}/local/bootstrap`, {
            method: 'POST',
            credentials: 'include',
        });
        if (!response.ok && response.status !== 204) {
            throw new Error(`Router local session bootstrap failed (HTTP ${response.status}). Provide a Router API key or access from the same loopback origin.`);
        }
    }

    async _probeIdentity(baseUrl) {
        let label = 'Router Delegated';
        let initials = 'RT';
        let title = `Connected to local D2E Router (${baseUrl})`;
        try {
            const response = await this._fetch(`${baseUrl}/readyz`, {
                method: 'GET',
                credentials: this._credentialsMode(),
            });
            const payload = await response.json().catch(() => null);
            const uid = payload?.upstreamIdentity;
            if (uid?.objectIdPrefix) {
                label = `Router (${uid.objectIdPrefix}…)`;
                title = [
                    `Router delegated session (${uid.state || 'ready'})`,
                    `OID Prefix: ${uid.objectIdPrefix}`,
                    uid.tenantId ? `Tenant: ${uid.tenantId}` : null,
                ].filter(Boolean).join('\n');
            } else if (uid?.state && uid.state !== 'ready') {
                title = `Router upstream identity state: ${uid.state}`;
            }
        } catch (err) {
            console.debug('[LocalRouterConnector] /readyz probe skipped:', err?.message || err);
        }
        this._identity = {
            connected: true,
            mode: 'router',
            label,
            initials,
            title,
        };
        this.emit('identityChange', this._identity);
    }

    /**
     * Connect to the local D2E Router and open a new `/v1/conversations` session.
     * @param {{baseUrl?: string, apiKey?: string, agentId?: string}} config
     * @returns {Promise<boolean>}
     */
    async connect(config = {}) {
        this.disconnect();

        let baseUrl;
        try {
            baseUrl = normalizeBaseUrl(config.baseUrl || DEFAULT_ROUTER_BASE_URL);
        } catch (err) {
            this._setStatus('error');
            this.emit('error', err);
            return false;
        }

        this._config = {
            baseUrl,
            apiKey: String(config.apiKey || '').trim(),
            agentId: String(config.agentId || DEFAULT_AGENT_ID).trim() || DEFAULT_AGENT_ID,
        };

        try {
            this._setStatus('connecting');
            await this._bootstrapLoopbackIfNeeded(baseUrl);

            const response = await this._fetch(`${baseUrl}/v1/conversations`, {
                method: 'POST',
                credentials: this._credentialsMode(),
                headers: this._authHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify({ agentId: this._config.agentId }),
            });

            if (!response.ok) {
                const errPayload = await response.json().catch(() => null);
                const errMsg = errPayload?.error?.message || `HTTP ${response.status} ${response.statusText}`;
                throw new Error(`Router connection failed: ${errMsg}`);
            }

            const result = await response.json();
            if (!result?.conversationId) {
                throw new Error('Router did not return a valid conversationId.');
            }

            this._conversationId = result.conversationId;
            await this._probeIdentity(baseUrl);
            this._setStatus('connected');

            // Router `/v1/conversations` does not emit an unsolicited greeting stream;
            // fire greetingTimeout promptly so splash screens and callers unblock cleanly.
            this._greetingTimer = setTimeout(() => {
                this._greetingTimer = null;
                this.emit('greetingTimeout');
            }, 150);

            return true;
        } catch (err) {
            console.error('[LocalRouterConnector] Connection error:', err);
            this._setStatus('error');
            this.emit('error', this._friendlyError(err));
            return false;
        }
    }

    disconnect() {
        if (this._greetingTimer) {
            clearTimeout(this._greetingTimer);
            this._greetingTimer = null;
        }
        if (this._activeTurnAbort) {
            try { this._activeTurnAbort.abort(); } catch (_) { /* ignore */ }
            this._activeTurnAbort = null;
        }
        const closingId = this._conversationId;
        const baseUrl = this._config?.baseUrl;
        this._conversationId = null;
        this._entries = [];
        if (this._identity) {
            this._identity = { ...this._identity, connected: false };
            this.emit('identityChange', this._identity);
        }
        if (closingId && baseUrl) {
            Promise.resolve(this._fetch(`${baseUrl}/v1/conversations/${encodeURIComponent(closingId)}`, {
                method: 'DELETE',
                credentials: this._credentialsMode(),
                headers: this._authHeaders(),
                keepalive: true,
            })).catch((err) => {
                console.debug('[LocalRouterConnector] Conversation close skipped:', err?.message || err);
            });
        }
        this._setStatus('disconnected');
    }

    async reconnect(config) {
        this.disconnect();
        return this.connect(config || this._config || {});
    }

    _prependInitContext(text) {
        if (!this._initContext || !Object.keys(this._initContext).length) return text;
        const pairs = Object.entries(this._initContext)
            .map(([k, v]) => `${k}: ${v}`)
            .join(', ');
        this._initContext = null;
        return `[Context: ${pairs}]\n${text}`;
    }

    /**
     * Send a text turn through `/v1/conversations/:id/turns` and consume its SSE stream.
     * @param {string} text
     * @returns {Promise<void>}
     */
    async sendMessage(text) {
        if (this._status !== 'connected' || !this._conversationId) {
            return Promise.reject(new Error('Not connected to local Router'));
        }
        const trimmed = String(text || '').trim();
        if (!trimmed) return Promise.reject(new Error('Turn text must not be empty'));

        const outboundText = this._prependInitContext(trimmed);
        const turnSeq = ++this._turnCounter;
        const clientTurnId = `turn-${Date.now()}-${turnSeq}`;
        const url = `${this._config.baseUrl}/v1/conversations/${encodeURIComponent(this._conversationId)}/turns`;

        const abortController = new AbortController();
        this._activeTurnAbort = abortController;

        try {
            const response = await this._fetch(url, {
                method: 'POST',
                credentials: this._credentialsMode(),
                headers: this._authHeaders({
                    'Content-Type': 'application/json',
                    Accept: 'text/event-stream',
                }),
                body: JSON.stringify({ text: outboundText, clientTurnId }),
                signal: abortController.signal,
            });

            if (!response.ok) {
                const errPayload = await response.json().catch(() => null);
                const errMsg = errPayload?.error?.message || `HTTP ${response.status} ${response.statusText}`;
                throw new Error(errMsg);
            }

            await this._consumeTurnSse(response, clientTurnId);
        } finally {
            if (this._activeTurnAbort === abortController) {
                this._activeTurnAbort = null;
            }
        }
    }

    /**
     * Send an Adaptive Card submit payload serialized as a structured turn message.
     * @param {Object} value
     * @returns {Promise<void>}
     */
    async sendCardResponse(value) {
        const serialized = value && Object.keys(value).length > 0
            ? JSON.stringify(value)
            : '(card submitted)';
        return this.sendMessage(serialized);
    }

    sendMessageWithFiles() {
        return Promise.reject(new Error('File upload is not supported on local D2E Router connections.'));
    }

    async _consumeTurnSse(response, clientTurnId) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let eventName = 'message';
        let dataLines = [];
        let streamEntry = null;
        let chunkSeq = 0;

        const ensureStreamEntry = (initialText) => {
            if (streamEntry) return streamEntry;
            const entry = new MessageEntry({
                id: `router-${clientTurnId}`,
                type: 'message',
                from: { id: 'bot', name: 'Copilot Studio (Router)' },
                text: initialText,
                timestamp: new Date().toISOString(),
            });
            entry.isComplete = false;
            entry.metrics.firstTokenTime = Date.now();
            entry.metrics.lastTokenTime = Date.now();
            entry.meta.wasStreamed = true;
            entry.meta.streamId = clientTurnId;
            streamEntry = entry;
            this._entries.push(entry);
            return entry;
        };

        const handleReducedEvent = (type, payload) => {
            if (type === 'stage') {
                const stageActivity = createSyntheticStageActivity(payload);
                this.emit('activity', stageActivity);
                this._emitActivityMetadataEvents(stageActivity, getStreamInfo(stageActivity));
                if (stageActivity.channelData?.streamType === 'informative') {
                    this.emit('informative', {
                        text: stageActivity.text || 'Working…',
                        streamId: clientTurnId,
                        timestamp: stageActivity.timestamp,
                    });
                }
                return;
            }

            if (type === 'answer') {
                const snapshotText = String(payload.text || '');
                if (!snapshotText.trim()) return;
                chunkSeq += 1;
                const chunkActivity = {
                    type: 'typing',
                    id: `router-${clientTurnId}-chunk-${chunkSeq}`,
                    text: snapshotText,
                    timestamp: new Date().toISOString(),
                    channelData: {
                        streamType: 'streaming',
                        streamId: clientTurnId,
                        streamSequence: chunkSeq,
                        chunkType: 'full',
                    },
                };
                this.emit('activity', chunkActivity);
                const isFirst = !streamEntry;
                const entry = ensureStreamEntry(snapshotText);
                if (!isFirst) {
                    entry.text = mergeAgenticSnapshot(entry.text, snapshotText, 'full');
                    entry.metrics.lastTokenTime = Date.now();
                }
                this.emit('messageChunk', entry);
                return;
            }

            if (type === 'final') {
                const finalText = String(payload.text || streamEntry?.text || '');
                const finalActivity = {
                    type: 'message',
                    id: `router-${clientTurnId}`,
                    from: { id: 'bot', name: 'Copilot Studio (Router)' },
                    text: finalText,
                    timestamp: new Date().toISOString(),
                    channelData: {
                        streamType: 'final',
                        streamId: clientTurnId,
                    },
                };
                this.emit('activity', finalActivity);

                if (!finalText.trim()) {
                    if (streamEntry) {
                        const idx = this._entries.indexOf(streamEntry);
                        if (idx >= 0) this._entries.splice(idx, 1);
                        this.emit('streamCancelled', streamEntry);
                        streamEntry = null;
                    }
                    return;
                }

                if (streamEntry) {
                    streamEntry.text = finalText;
                    streamEntry.markComplete();
                    const completed = streamEntry;
                    streamEntry = null;
                    this.emit('message', completed);
                } else {
                    const entry = new MessageEntry(finalActivity);
                    entry.markComplete();
                    this._entries.push(entry);
                    this.emit('message', entry);
                }
                return;
            }

            if (type === 'error') {
                const code = payload.code || 'ROUTER_STREAM_ERROR';
                if (code === 'UPSTREAM_EMPTY_FINAL' && streamEntry) {
                    const idx = this._entries.indexOf(streamEntry);
                    if (idx >= 0) this._entries.splice(idx, 1);
                    this.emit('streamCancelled', streamEntry);
                    streamEntry = null;
                    return;
                }
                throw new Error(`Router turn error (${code})`);
            }
        };

        const dispatchFrame = () => {
            if (!dataLines.length) {
                eventName = 'message';
                return;
            }
            const rawData = dataLines.join('\n');
            const currentEvent = eventName || 'message';
            dataLines = [];
            eventName = 'message';
            if (currentEvent === 'end' || rawData === '[DONE]') return;

            let parsed;
            try {
                parsed = JSON.parse(rawData);
            } catch (err) {
                console.warn('[LocalRouterConnector] Non-JSON SSE frame skipped:', err?.message || err);
                return;
            }
            if (parsed && typeof parsed === 'object') {
                handleReducedEvent(currentEvent !== 'message' ? currentEvent : (parsed.type || 'message'), parsed);
            }
        };

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let idx;
            while ((idx = buffer.indexOf('\n')) >= 0) {
                let line = buffer.slice(0, idx);
                buffer = buffer.slice(idx + 1);
                if (line.endsWith('\r')) line = line.slice(0, -1);
                if (line === '') {
                    dispatchFrame();
                    continue;
                }
                if (line.startsWith(':')) continue;
                if (line.startsWith('event:')) eventName = line.slice(6).trim();
                else if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''));
            }
        }
        dispatchFrame();
    }

    _friendlyError(err) {
        const msg = String(err?.message || err);
        if (/401|AUTHENTICATION_REQUIRED/i.test(msg)) {
            return new Error('Router authentication rejected. Check your LOCAL_PROTOTYPE_API_KEY in the agent settings.');
        }
        if (/503|UPSTREAM_IDENTITY_REAUTH_REQUIRED|not-ready/i.test(msg)) {
            return new Error('Local D2E Router delegated identity is not ready. Sign in at http://127.0.0.1:8090/admin first.');
        }
        if (/Failed to fetch|NetworkError|ECONNREFUSED/i.test(msg)) {
            return new Error('Cannot reach local D2E Router. Ensure the gateway is running on 127.0.0.1:8090 and ALLOWED_ORIGINS includes this page origin.');
        }
        return err instanceof Error ? err : new Error(msg);
    }
}

export const localRouterConnector = new LocalRouterConnector();
