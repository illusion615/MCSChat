/**
 * DirectLineService — UI-independent DirectLine communication component
 * 
 * Single-file implementation with unified MessageEntry model.
 * Replaces all previous DirectLine implementations.
 * 
 * @version 1.2.1
 */

import {
    getStreamInfo,
    getThoughtTexts,
    getToolCallEvents,
} from '../../utils/streamingActivity.js';
import { StreamAssembler } from './StreamAssembler.js';

// ============================================================
// MessageEntry — unified message data model
// ============================================================

export class MessageEntry {
    constructor(activity) {
        // Identity
        this.id = activity.id || null;
        this.from = activity.from || {};
        this.type = activity.type || 'message';
        this.timestamp = activity.timestamp || new Date().toISOString();

        // Content (can be incrementally updated for streaming)
        this.text = activity.text || '';
        this.attachments = activity.attachments || [];
        this.suggestedActions = activity.suggestedActions || null;
        this.inputHint = activity.inputHint || null;
        this.isComplete = true; // set false for streaming chunks
        this.isGreeting = false;

        // Render state (UI layer reads/writes)
        this.render = {
            status: 'pending',     // 'pending' → 'streaming' → 'done'
            renderedLength: 0,
            element: null,
        };

        // TTS state (speech layer reads/writes)
        this.tts = {
            status: 'idle',        // 'idle' → 'queued' → 'speaking' → 'done' | 'skipped'
            spokenLength: 0,
            utteranceId: null,
        };

        // Performance metrics
        this.metrics = {
            sendTime: null,
            firstTokenTime: null,
            lastTokenTime: null,
            renderCompleteTime: null,
            ttsStartTime: null,
            ttsEndTime: null,
        };

        // Extension slot — any consumer can attach extra data
        this.meta = {};
    }

    /** Append text chunk (streaming scenario) */
    appendText(chunk) {
        this.text += chunk;
        this.metrics.lastTokenTime = Date.now();
        if (!this.metrics.firstTokenTime) {
            this.metrics.firstTokenTime = Date.now();
        }
    }

    /** Mark content as fully received */
    markComplete() {
        this.isComplete = true;
        this.metrics.lastTokenTime = Date.now();
    }
}

// ============================================================
// EventEmitter — lightweight shared transport pub/sub
// ============================================================

export class EventEmitter {
    constructor(label = 'DirectLineService') {
        this._handlers = {};
        this._emitterLabel = label;
    }

    on(event, handler) {
        if (!this._handlers[event]) {
            this._handlers[event] = [];
        }
        this._handlers[event].push(handler);
    }

    off(event, handler) {
        if (!this._handlers[event]) return;
        this._handlers[event] = this._handlers[event].filter(h => h !== handler);
    }

    emit(event, data) {
        if (!this._handlers[event]) return;
        for (const handler of this._handlers[event]) {
            try {
                handler(data);
            } catch (err) {
                console.error(`[${this._emitterLabel}] Error in '${event}' handler:`, err);
            }
        }
    }

    /**
     * Emit standardized reasoning and toolCall events extracted from an activity
     * @param {Object} activity
     * @param {Object} stream - Parsed stream metadata
     * @protected
     */
    _emitActivityMetadataEvents(activity, stream) {
        for (const text of getThoughtTexts(activity)) {
            const reasoning = { text, chunkType: stream.chunkType, timestamp: activity.timestamp };
            this.emit('reasoning', reasoning);
            this.emit('informative', { ...reasoning, kind: 'thought' });
        }
        for (const toolCall of getToolCallEvents(activity)) {
            this.emit('toolCall', { ...toolCall, timestamp: activity.timestamp });
        }
    }

    /**
     * Dispatch terminal message, greeting, conversationUpdate, or event activities
     * shared across DirectLineService and DirectEngineConnector.
     * @param {Object} activity
     * @returns {boolean} True when the activity was handled
     * @protected
     */
    _dispatchNonStreamingActivity(activity) {
        if (activity.type === 'message') {
            const entry = new MessageEntry(activity);
            if (!this._greetingReceived && entry.text && entry.text.trim().length > 0) {
                this._greetingReceived = true;
                entry.isGreeting = true;
                this.emit('greeting', entry);
            }
            this._entries.push(entry);
            entry.markComplete();
            this.emit('message', entry);
            return true;
        }
        if (activity.type === 'conversationUpdate') {
            this.emit('conversationUpdate', activity);
            return true;
        }
        if (activity.type === 'event') {
            this.emit('event', activity);
            return true;
        }
        return false;
    }
}

// ============================================================
// DirectLineService — main component
// ============================================================

const SERVICE_VERSION = '1.2.1';

// Connection status constants (mirrors DirectLine SDK)
const ConnectionStatus = {
    UNINITIALIZED: 0,
    CONNECTING: 1,
    ONLINE: 2,
    EXPIRED_TOKEN: 3,
    FAILED: 4,
    ENDED: 5,
};

export class DirectLineService extends EventEmitter {
    constructor({ credentialType = 'secret', enableStreaming = true } = {}) {
        super('DirectLineService');
        if (!['secret', 'token'].includes(credentialType)) throw new Error('DirectLine credentialType must be secret or token');
        if (typeof enableStreaming !== 'boolean') throw new Error('DirectLine enableStreaming must be a boolean');
        this._credentialType = credentialType;
        this._enableStreaming = enableStreaming;
        this._userId = 'user';
        this._directLine = null;
        this._status = 'disconnected'; // 'disconnected' | 'connecting' | 'connected' | 'error'
        this._entries = [];            // MessageEntry[]
        this._seenIds = new Set();     // deduplication
        this._greetingReceived = false;
        this._activitySub = null;
        this._statusSub = null;
        this._streamAssembler = new StreamAssembler();
        this._streamEntries = new Map(); // assembler ref → MessageEntry
        this._nativeStreamingSupported = null; // null = unknown, true/false after detection

        console.log(`⚙️ [DirectLineService] v${SERVICE_VERSION} loaded`);
    }

    // ── Public API ──────────────────────────────────────────

    /**
     * Connect using the credential type selected at construction (secret by default).
     * @param {string} credential — DirectLine secret or conversation token
     * @returns {Promise<boolean>} — true if connection setup was accepted
     */
    async connect(credential) {
        if (typeof credential !== 'string' || !credential.trim()) {
            this.emit('error', new Error('A DirectLine credential is required'));
            return false;
        }

        // Clean up any existing connection
        this.disconnect();

        if (typeof DirectLine === 'undefined') {
            this.emit('error', new Error('DirectLine SDK not loaded. Check CDN script in index.html.'));
            return false;
        }

        try {
            this._userId = this._credentialType === 'token'
                ? this._readTokenUserId(credential.trim()) : 'user';
            this._setStatus('connecting');

            this._directLine = new DirectLine.DirectLine({
                [this._credentialType]: credential.trim(),
                webSocket: true,
                timeout: 20000,
                pollingInterval: 1000,
                domain: 'https://directline.botframework.com/v3/directline',
            });

            this._subscribe();
            return true;
        } catch (err) {
            console.error('[DirectLineService] Connection error:', err);
            this._setStatus('error');
            this.emit('error', this._friendlyError(err));
            return false;
        }
    }

    /** Disconnect and clean up. */
    disconnect() {
        this._unsubscribe();
        if (this._directLine) {
            try { this._directLine.end(); } catch (_) { /* ignore */ }
            this._directLine = null;
        }
        this._greetingReceived = false;
        this._streamAssembler.reset();
        this._streamEntries.clear();
        this._userId = 'user';
        this._setStatus('disconnected');
    }

    /** Disconnect then reconnect with same or new secret. */
    async reconnect(credential) {
        this.disconnect();
        return this.connect(credential);
    }

    /**
     * Send a text message (optionally with attachments).
     * @param {string} text
     * @param {Array} [attachments] - Attachment objects with { contentType, contentUrl, name }
     * @returns {Promise}
     */
    sendMessage(text, attachments = []) {
        if (!this._directLine) {
            return Promise.reject(new Error('Not connected'));
        }

        const activity = {
            type: 'message',
            text,
            from: { id: this._userId },
            ...(this._enableStreaming ? { deliveryMode: 'stream' } : {}),
            attachments: attachments || [],
        };

        return new Promise((resolve, reject) => {
            this._directLine.postActivity(activity).subscribe(
                id => resolve(id),
                err => {
                    console.error('[DirectLineService] Send error:', err);
                    reject(err);
                }
            );
        });
    }

    /**
     * Send an Adaptive Card submit response back to the bot.
     * Posts a message activity carrying the card form data in `value`
     * (with a JSON `text` fallback), matching Bot Framework card submits.
     * @param {Object} value - The Adaptive Card submit data (action.data)
     * @returns {Promise<string>} Activity ID
     */
    sendCardResponse(value) {
        if (!this._directLine) {
            return Promise.reject(new Error('Not connected'));
        }
        const activity = {
            type: 'message',
            from: { id: this._userId },
            value: value || {},
            text: '',
            ...(this._enableStreaming ? { deliveryMode: 'stream' } : {}),
        };
        return new Promise((resolve, reject) => {
            this._directLine.postActivity(activity).subscribe(
                id => resolve(id),
                err => {
                    console.error('[DirectLineService] Card response send error:', err);
                    reject(err);
                }
            );
        });
    }

    /**
     * Send a message with file attachments via DirectLine REST upload endpoint.
     * Uses XHR with direct File object (proven to work with Copilot Studio).
     * For multiple files, each is sent as a separate upload request.
     *
     * @param {string} text - Message text (can be empty)
     * @param {File[]} files - Array of File objects to send
     * @param {Function} [onProgress] - Progress callback (0.0 - 1.0)
     * @returns {Promise<string>} Activity ID of the last upload
     */
    sendMessageWithFiles(text, files, onProgress) {
        if (!this._directLine) {
            return Promise.reject(new Error('Not connected'));
        }

        const conversationId = this._directLine.conversationId;
        if (!conversationId) {
            return Promise.reject(new Error('No active conversation. Connect first.'));
        }

        const secret = this._directLine.secret || this._directLine.token;
        if (!secret) {
            return Promise.reject(new Error('No authentication credentials available.'));
        }

        const domain = this._directLine.domain || 'https://directline.botframework.com/v3/directline';
        const uploadUrl = `${domain}/conversations/${encodeURIComponent(conversationId)}/upload?userId=${encodeURIComponent(this._userId)}`;

        // ═══ DIAGNOSTIC LOG ═══
        console.group('📤 [FILE UPLOAD DIAGNOSTIC]');
        console.log('Upload URL:', uploadUrl);
        console.log('ConversationId:', conversationId);
        console.log('Domain:', domain);
        console.log('Files:', files.map(f => ({ name: f.name, size: f.size, type: f.type })));
        console.log('Text:', text);
        console.groupEnd();
        // ═══════════════════════

        // Upload files sequentially; text attached to the first file only
        const uploadSingleFile = (file, fileText, fileIndex) => {
            return new Promise((resolve, reject) => {
                const formData = new FormData();

                // Append file directly as File object (not Blob — this is critical)
                formData.append('file', file, file.name);

                // Only include activity part when there's actual text
                // Activity must NOT contain an attachments array (Copilot Studio requirement)
                if (fileText && fileText.trim()) {
                    const activityJson = JSON.stringify({
                        type: 'message',
                        from: { id: this._userId },
                        text: fileText
                    });
                    const activityBlob = new Blob([activityJson], { type: 'application/vnd.microsoft.activity' });
                    formData.append('activity', activityBlob);
                    console.log(`[UPLOAD] File #${fileIndex + 1}: "${file.name}" (${file.size} bytes, ${file.type}) WITH text="${fileText}"`);
                } else {
                    console.log(`[UPLOAD] File #${fileIndex + 1}: "${file.name}" (${file.size} bytes, ${file.type}) WITHOUT text (file-only)`);
                }

                const xhr = new XMLHttpRequest();
                xhr.open('POST', uploadUrl, true);
                xhr.setRequestHeader('Authorization', `Bearer ${secret}`);

                if (onProgress && xhr.upload) {
                    xhr.upload.addEventListener('progress', (e) => {
                        if (e.lengthComputable) {
                            const fileProgress = (fileIndex + e.loaded / e.total) / files.length;
                            onProgress(fileProgress);
                        }
                    });
                }

                xhr.addEventListener('load', () => {
                    // ═══ RESPONSE DIAGNOSTIC ═══
                    console.group(`📥 [UPLOAD RESPONSE] File #${fileIndex + 1}: ${file.name}`);
                    console.log('HTTP Status:', xhr.status, xhr.statusText);
                    console.log('Response Body:', xhr.responseText);
                    console.log('Response Headers:', xhr.getAllResponseHeaders());
                    console.groupEnd();
                    // ════════════════════════════

                    if (xhr.status >= 200 && xhr.status < 300) {
                        try {
                            const response = JSON.parse(xhr.responseText);
                            console.log(`✅ [UPLOAD SUCCESS] File ${fileIndex + 1}/${files.length}: ${file.name} → activityId: ${response.id}`);
                            resolve(response.id);
                        } catch (e) {
                            console.warn('⚠️ [UPLOAD] 200 OK but response not JSON:', xhr.responseText);
                            resolve(null);
                        }
                    } else {
                        console.error(`❌ [UPLOAD FAILED] ${xhr.status}: ${xhr.statusText}`, xhr.responseText);
                        reject(new Error(`Upload failed (${xhr.status}): ${xhr.statusText}`));
                    }
                });

                xhr.addEventListener('error', () => reject(new Error('Network error during file upload')));
                xhr.addEventListener('abort', () => reject(new Error('File upload cancelled')));
                xhr.send(formData);
            });
        };

        // Sequential upload: text only on first file
        return (async () => {
            let lastId = null;
            for (let i = 0; i < files.length; i++) {
                const fileText = (i === 0) ? text : '';
                lastId = await uploadSingleFile(files[i], fileText, i);
            }
            return lastId;
        })();
    }

    /**
     * Set initialization context to be sent with the next greeting.
     * @param {Object|null} context — key/value pairs for the bot
     */
    setInitContext(context) {
        this._initContext = context && typeof context === 'object' && Object.keys(context).length > 0
            ? context
            : null;
        console.log('[DirectLineService] Init context set:', this._initContext);
    }

    /**
     * Trigger bot greeting via conversationUpdate.
     * Called automatically when connection goes online.
     */
    sendGreeting() {
        if (!this._directLine) return;

        const initContext = this._initContext || null;

        // Method 1: conversationUpdate (standard)
        this._postQuietly({
            type: 'conversationUpdate',
            from: { id: this._userId },
            membersAdded: [{ id: this._userId }],
        });

        // Method 2: startConversation event (backup, 500ms delay)
        // Includes init context if available
        setTimeout(() => {
            this._postQuietly({
                type: 'event',
                name: 'startConversation',
                from: { id: this._userId },
                ...(this._enableStreaming ? { deliveryMode: 'stream' } : {}),
                entities: [{
                    type: 'ClientCapabilities',
                    requiresBotState: true,
                    supportsListening: true,
                    supportsTts: true,
                }],
                value: initContext || '',
                channelData: initContext ? { initParams: initContext } : undefined,
            });
            // Clear after sending
            this._initContext = null;
        }, 500);

        // Greeting timeout — if no bot message after 5s
        setTimeout(() => {
            if (!this._greetingReceived) {
                this.emit('greetingTimeout');
            }
        }, 5000);
    }

    /** Get all message entries (bot messages). */
    getHistory() {
        return this._entries.slice();
    }

    /** Get a specific entry by id. */
    getEntry(id) {
        return this._entries.find(e => e.id === id) || null;
    }

    /** Current connection status string. */
    getStatus() {
        return this._status;
    }

    /** Active DirectLine conversation ID when connected. */
    getConversationId() {
        return this._directLine?.conversationId || null;
    }

    // ── Private: Subscriptions ──────────────────────────────

    _subscribe() {
        if (!this._directLine) return;

        // Activity stream
        this._activitySub = this._directLine.activity$.subscribe(
            activity => this._handleActivity(activity),
            err => {
                console.error('[DirectLineService] Activity stream error:', err);
                this.emit('error', err);
            }
        );

        // Connection status stream
        this._statusSub = this._directLine.connectionStatus$.subscribe(
            status => this._handleConnectionStatus(status),
            err => {
                console.error('[DirectLineService] Status stream error:', err);
                this.emit('error', err);
            }
        );
    }

    _unsubscribe() {
        if (this._activitySub) {
            try { this._activitySub.unsubscribe(); } catch (_) {}
            this._activitySub = null;
        }
        if (this._statusSub) {
            try { this._statusSub.unsubscribe(); } catch (_) {}
            this._statusSub = null;
        }
    }

    // ── Private: Activity handling ──────────────────────────

    _readTokenUserId(token) {
        try {
            const payload = token.split('.')[1];
            if (!payload) throw new SyntaxError('No JWT payload');
            const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
            const bytes = Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')), char => char.charCodeAt(0));
            const claims = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
            if (!claims || typeof claims !== 'object' || Array.isArray(claims)) throw new TypeError('Invalid token claims');
            if (claims?.user === undefined) return 'user';
            if (typeof claims.user === 'string' && claims.user.trim()) return claims.user;
            throw new TypeError('Invalid token user identity');
        } catch (error) {
            if (!(error instanceof SyntaxError || error instanceof TypeError || error.name === 'InvalidCharacterError')) throw error;
            console.warn('[DirectLineService] Token user identity is unreadable; using the default client identity. Channel authentication still validates the credential.');
            return 'user';
        }
    }

    _handleActivity(activity) {
        if (activity.from?.role === 'user' || activity.from?.id === this._userId || activity.from?.id === 'user') return;

        this.emit('activity', activity);

        // Parse livestreaming metadata (channelData OR entities[type="streaminfo"])
        const stream = getStreamInfo(activity);
        this._emitActivityMetadataEvents(activity, stream);

        // Diagnostic: log ALL bot activities with streaming-relevant fields.
        // Includes RAW channelData + entities so we can verify whether the bot
        // sends any livestreaming metadata our parser might not yet recognize.
        console.log(`📨 [DirectLine Activity] type=${activity.type} id=${activity.id}`, {
            text: activity.text?.substring(0, 80),
            textLength: activity.text?.length,
            inputHint: activity.inputHint,
            replyToId: activity.replyToId,
            parsedStreamId: stream.streamId,
            parsedStreamType: stream.streamType,
            parsedStreamSequence: stream.streamSequence,
            rawChannelData: activity.channelData,
            rawEntities: activity.entities,
            timestamp: activity.timestamp,
            from: activity.from?.id
        });

        // Detect informative activities (thinking/status updates from Copilot Studio)
        const isInformative = stream.streamType === 'informative';
        if (isInformative) {
            console.log(`💭 [DirectLineService] Informative activity: "${activity.text?.substring(0, 80)}"`);
            this.emit('informative', {
                text: activity.text || '',
                streamId: stream.streamId,
                timestamp: activity.timestamp
            });
            return;
        }

        // Detect streaming activity patterns
        const isStreamingChunk = stream.streamType === 'streaming'
            || stream.streamSequence !== undefined
            || (activity.type === 'typing' && activity.text);

        if (isStreamingChunk) {
            if (!activity.text) return;
            this._handleStreamingChunk(activity, stream);
            return;
        }

        // Check if this is the final message of a stream
        const isStreamFinal = stream.streamType === 'final'
            || (stream.streamId && activity.type === 'message');

        if (isStreamFinal) {
            if (this._finalizeStream(activity, stream)) return;
        }

        // Typing (non-streaming)
        if (activity.type === 'typing') {
            this.emit('typing');
            return;
        }

        // Deduplicate
        if (activity.id && this._seenIds.has(activity.id)) return;
        if (activity.id) this._seenIds.add(activity.id);

        this._dispatchNonStreamingActivity(activity);
    }

    // ── Private: Streaming chunk handling ────────────────────

    /**
     * Handle a streaming chunk activity (incremental text from bot).
     * Emits 'messageChunk' for real-time UI updates.
     * @param {Object} activity
     * @param {Object} [stream] - Pre-parsed stream metadata from getStreamInfo
     */
    _handleStreamingChunk(activity, stream) {
        stream = stream || getStreamInfo(activity);

        if (this._nativeStreamingSupported === null) {
            this._nativeStreamingSupported = true;
            console.log('🔥 [DirectLineService] Native streaming DETECTED — Copilot Studio is sending incremental activities');
        }

        const action = this._streamAssembler.ingest(activity, stream);
        this._applyStreamAction(action);
    }

    /**
     * Finalize a streaming message when the final activity arrives.
     * @param {Object} activity
     * @param {Object} [stream] - Pre-parsed stream metadata from _getStreamInfo
     */
    _finalizeStream(activity, stream) {
        stream = stream || getStreamInfo(activity);
        const action = this._streamAssembler.ingest(activity, stream);
        if (action.type === 'passthrough') return false;
        this._applyStreamAction(action);
        return true;
    }

    _applyStreamAction(action) {
        switch (action.type) {
            case 'streamStart':
                this._createStreamEntry(action);
                return true;
            case 'streamUpdate':
                this._updateStreamEntry(action);
                return true;
            case 'streamFinal':
                this._finalizeStreamEntry(action);
                return true;
            case 'streamCancelled':
                this._cancelStreamEntry(action);
                return true;
            case 'fallbackSplit':
                this._splitFallbackEntry(action);
                return true;
            case 'ignore':
                if (action.reason === 'outOfOrder') {
                    console.log(`⏭️ [DirectLineService] Dropping obsolete chunk for stream ref ${action.state?.ref}`);
                }
                return true;
            default:
                return false;
        }
    }

    _createStreamEntry(action) {
        const entry = new MessageEntry(action.activity);
        entry.id = action.ref;
        entry.type = 'message';
        if (!entry.from || !entry.from.id) entry.from = action.activity.from || { id: 'bot' };
        entry.isComplete = false;
        entry.text = action.text || '';
        entry.metrics.firstTokenTime = Date.now();
        entry.metrics.lastTokenTime = Date.now();
        entry.meta.wasStreamed = true;
        entry.meta.streamRef = action.ref;
        if (action.state.streamId) entry.meta.streamId = action.state.streamId;
        this._streamEntries.set(action.ref, entry);
        this._entries.push(entry);

        if (!this._greetingReceived && entry.text.trim().length > 0) {
            this._greetingReceived = true;
            entry.isGreeting = true;
            this.emit('greeting', entry);
        }

        this.emit('messageChunk', entry);
    }

    _updateStreamEntry(action) {
        const entry = this._streamEntries.get(action.ref);
        if (!entry) return;
        entry.text = action.text || '';
        entry.metrics.lastTokenTime = Date.now();
        if (!entry.metrics.firstTokenTime) entry.metrics.firstTokenTime = Date.now();
        if (action.state.streamId) entry.meta.streamId = action.state.streamId;
        this.emit('messageChunk', entry);
    }

    _finalizeStreamEntry(action) {
        const entry = this._streamEntries.get(action.ref);
        if (!entry) return;
        const activity = action.activity;
        entry.text = action.text || entry.text;
        if (activity.attachments && activity.attachments.length > 0) entry.attachments = activity.attachments;
        if (activity.suggestedActions) entry.suggestedActions = activity.suggestedActions;
        entry.type = 'message';
        if (!entry.from || !entry.from.id) entry.from = activity.from || { id: 'bot' };
        entry.markComplete();
        entry.meta.finalId = activity.id || null;
        if (activity.id) this._seenIds.add(activity.id);
        this._streamEntries.delete(action.ref);
        console.log(`✅ [DirectLineService] Stream ${action.state.streamId || action.ref} finalized: ${action.state.chunks} chunks, ${entry.text.length} chars`);
        this.emit('message', entry);
    }

    _cancelStreamEntry(action) {
        const entry = this._streamEntries.get(action.ref);
        if (!entry) return;
        this._streamEntries.delete(action.ref);
        const idx = this._entries.indexOf(entry);
        if (idx >= 0) this._entries.splice(idx, 1);
        if (action.activity.id) this._seenIds.add(action.activity.id);
        console.log(`🗑️ [DirectLineService] Stream ${action.state.streamId || action.ref} regretted (empty final) — removing bubble`);
        this.emit('streamCancelled', entry);
    }

    _splitFallbackEntry(action) {
        const entry = this._streamEntries.get(action.ref);
        if (!entry) return;
        entry.text = action.text || entry.text;
        entry.type = 'message';
        entry.markComplete();
        this._streamEntries.delete(action.ref);
        this.emit('message', entry);

        const fallbackEntry = new MessageEntry(action.fallbackActivity);
        fallbackEntry.type = 'message';
        fallbackEntry.markComplete();
        this._entries.push(fallbackEntry);
        if (action.fallbackActivity.id) this._seenIds.add(action.fallbackActivity.id);
        this.emit('message', fallbackEntry);
        console.warn(`⚠️ [DirectLineService] Divergent fallback final on stream ${action.state.streamId || action.ref}: kept ${entry.text.length} streamed chars, surfaced ${action.fallbackText.length}-char fallback separately`);
    }

    // ── Private: Connection status ──────────────────────────

    _handleConnectionStatus(status) {
        switch (status) {
            case ConnectionStatus.ONLINE:
                this._setStatus('connected');
                // Auto-send greeting when connection goes online
                setTimeout(() => this.sendGreeting(), 1000);
                break;
            case ConnectionStatus.CONNECTING:
                this._setStatus('connecting');
                break;
            case ConnectionStatus.EXPIRED_TOKEN:
            case ConnectionStatus.FAILED:
            case ConnectionStatus.ENDED:
                this._setStatus('disconnected');
                break;
        }
        this.emit('statusChange', status);
    }

    _setStatus(status) {
        if (this._status !== status) {
            this._status = status;
            if (status === 'connected') this.emit('connected');
            if (status === 'disconnected') this.emit('disconnected');
        }
    }

    // ── Private: Helpers ────────────────────────────────────

    _postQuietly(activity) {
        if (!this._directLine) return;
        this._directLine.postActivity(activity).subscribe(
            () => {},
            err => console.warn('[DirectLineService] Greeting activity error (non-fatal):', err)
        );
    }

    _friendlyError(err) {
        const msg = err.message || '';
        if (msg.includes('401') || msg.includes('Unauthorized'))
            return new Error('Invalid DirectLine credential. Check the secret or conversation token.');
        if (msg.includes('403') || msg.includes('Forbidden'))
            return new Error('DirectLine credential lacks permission. Check channel configuration.');
        if (msg.includes('network') || msg.includes('fetch'))
            return new Error('Network error. Check your internet connection.');
        return err;
    }
}

// Singleton export
export const directLineService = new DirectLineService();
