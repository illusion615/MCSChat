// <unified-chat> Web Component per design doc structure
import { MessageRenderer } from './MessageRenderer.js';
import { createSVGIcon, Icons as IconManagerSingleton } from '../../svg-icon-manager/unified-index.js';
import { Utils } from '../../../utils/helpers.js';

const COMPONENT_STYLESHEET_URL = new URL('../styles/component.css', import.meta.url).href;

const TEMPLATE_MARKUP = `
  <style>@import url('${COMPONENT_STYLESHEET_URL}');</style>
  <chat-container>
    <chat-header>
      <conversation-title id="title"></conversation-title>
      <header-actions>
        <search-container id="searchC">
          <search-toggle id="searchToggle" role="button" tabindex="0" aria-label="Search" title="Search"></search-toggle>
          <search-box id="searchBox">
            <input type="text" id="searchInput" placeholder="Search messages..." />
            <search-close id="searchClose" role="button" tabindex="0" aria-label="Close" title="Close"></search-close>
          </search-box>
        </search-container>
        <agent-status>
          <status-indicator id="status"></status-indicator>
          <model-info id="model"></model-info>
        </agent-status>
      </header-actions>
    </chat-header>
    <messages-area id="messages"></messages-area>
    <input-area>
      <input-container>
        <attachment-button id="attach" role="button" tabindex="0" aria-label="Attach" title="Attach"></attachment-button>
        <text-input id="input"><textarea id="inputInner" rows="1" placeholder="Type your message..."></textarea></text-input>
        <voice-button id="voice" role="button" tabindex="0" aria-label="Voice" title="Voice"></voice-button>
        <settings-button id="settings" role="button" tabindex="0" aria-label="Settings" title="Settings"></settings-button>
        <send-button id="send" role="button" tabindex="0" aria-label="Send" title="Send"></send-button>
      </input-container>
    </input-area>
  </chat-container>
`;

let cachedTemplate = null;
let cachedTemplateDoc = null;
function getChatTemplate() {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    if (!cachedTemplate || cachedTemplateDoc !== document) {
      const tpl = document.createElement('template');
      tpl.innerHTML = TEMPLATE_MARKUP;
      cachedTemplate = tpl;
      cachedTemplateDoc = document;
    }
    return cachedTemplate;
  }
  return null;
}

const CSS_TOKEN_ATTRS = new Set([
  'accent', 'assistant-bg', 'user-bg', 'bubble-radius', 'gap',
  'bg', 'text', 'muted', 'border', 'system-bg', 'system-text'
]);

const BOOLEAN_PREF_MAP = {
  'show-avatars': 'showAvatars',
  'show-timestamps': 'showTimestamps',
  'hide-on-click': 'hideOnClick',
  'enable-copy': 'enableCopy',
  'enable-speak': 'enableSpeak',
};

const HTML_ELEMENT_BASE = typeof globalThis.HTMLElement !== 'undefined'
  ? globalThis.HTMLElement
  : class HTMLElementShim {};

export class UnifiedChat extends HTML_ELEMENT_BASE {
  static get observedAttributes() {
    return [
      'title', 'status', 'model',
      'icon-send', 'icon-attach', 'icon-voice', 'icon-settings', 'icon-user', 'icon-assistant', 'icons-theme',
      'show-avatars', 'show-timestamps', 'hide-on-click', 'hide-header', 'show-attach', 'show-voice', 'show-settings', 'enable-copy', 'enable-speak',
      'intro', 'suggestions', 'domains',
      'user-layout', 'assistant-layout',
      'accent', 'assistant-bg', 'user-bg', 'bubble-radius', 'gap', 'bg', 'text', 'muted', 'border', 'system-bg', 'system-text',
      'placeholder', 'theme', 'show-search', 'search-placeholder'
    ];
  }

  constructor() {
    super();
    const shadow = this.attachShadow({ mode: 'open' });
    const tpl = getChatTemplate();
    if (tpl?.content) {
      shadow.appendChild(tpl.content.cloneNode(true));
    } else {
      shadow.innerHTML = TEMPLATE_MARKUP;
    }
    this.$ = {
      title: shadow.getElementById('title'),
      status: shadow.getElementById('status'),
      model: shadow.getElementById('model'),
      messages: shadow.getElementById('messages'),
      input: shadow.getElementById('input'),
      inputInner: shadow.getElementById('inputInner'),
      send: shadow.getElementById('send'),
      attach: shadow.getElementById('attach'),
      voice: shadow.getElementById('voice'),
      settings: shadow.getElementById('settings'),
    };
    this._iconNames = {
      send: 'send',
      attach: 'attach',
      voice: 'microphone',
      settings: 'settings',
      user: 'user',
      assistant: 'aiCompanion'
    };
    this._prefs = {
      showAvatars: true,
      showTimestamps: true,
      hideOnClick: true,
      userLayout: 'bubble',
      assistantLayout: 'default',
      enableCopy: true,
      enableSpeak: true,
    };
    this._activeStream = null;
    this._transportRecords = new Map();
    this._transportUnsubscribers = [];
    this._speech = { activeNode: null, interval: null };
    this._connectedInitialized = false;
  }

  get title() { return this.getAttribute('title') || ''; }
  set title(val) { this.setAttribute('title', val ?? ''); }

  get status() { return this.getAttribute('status') || ''; }
  set status(val) { this.setAttribute('status', val ?? ''); }

  get model() { return this.getAttribute('model') || ''; }
  set model(val) { this.setAttribute('model', val ?? ''); }

  connectedCallback() {
    this._upgradeProps();
    this._renderAllIcons();
    const buttonActionMap = {
      'send-button': () => this._send(),
      'attachment-button': () => this._emitControlAction('ui:attach'),
      'voice-button': () => this._emitControlAction('ui:voice'),
      'settings-button': () => this._emitControlAction('ui:settings'),
    };
    if (!this._connectedInitialized) {
      this._connectedInitialized = true;
      this.$.send?.addEventListener('click', buttonActionMap['send-button']);
      this.$.attach?.addEventListener('click', buttonActionMap['attachment-button']);
      this.$.voice?.addEventListener('click', buttonActionMap['voice-button']);
      this.$.settings?.addEventListener('click', buttonActionMap['settings-button']);

      const inputEl = this.$.inputInner || this.$.input;
      inputEl?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          this._send();
        }
      });
      inputEl?.addEventListener('input', () => this._autoResize());
      this.shadowRoot.addEventListener('click', (e) => this._handleShadowAction(e.target));
      this.shadowRoot.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const tag = e.target?.tagName?.toLowerCase?.() || '';
        if (buttonActionMap[tag]) {
          e.preventDefault();
          buttonActionMap[tag]();
        } else if (['suggestion-button', 'domain-button', 'copy-button', 'speaker-button'].includes(tag)) {
          e.preventDefault();
          this._handleShadowAction(e.target);
        }
      });
      this._wireSearch();
    }
    this._autoResize();
    this._renderIntroIfEmpty();
  }

  disconnectedCallback() {
    if (this._suggestionHideTimer) {
      clearTimeout(this._suggestionHideTimer);
      this._suggestionHideTimer = null;
    }
    this.detachTransport();
    this._stopSpeak();
  }

  _emitControlAction(eventName, detail = {}) {
    this.dispatchEvent(new CustomEvent(eventName, { bubbles: true, composed: true, detail }));
  }

  _handleShadowAction(rawTarget) {
    if (!rawTarget) return;
    const suggestionBtn = rawTarget.closest?.('suggestion-button, domain-button')
      || ((rawTarget.tagName && ['suggestion-button', 'domain-button'].includes(rawTarget.tagName.toLowerCase())) ? rawTarget : null);
    if (suggestionBtn) {
      const text = (suggestionBtn.textContent || '').trim();
      const container = suggestionBtn.closest?.('suggested-actions');
      this.dispatchEvent(new CustomEvent('ui:suggestionClicked', { bubbles: true, composed: true, detail: { text } }));
      if (this._prefs.hideOnClick && container) {
        container.classList.add('fade-out');
        if (this._suggestionHideTimer) clearTimeout(this._suggestionHideTimer);
        this._suggestionHideTimer = setTimeout(() => {
          container.classList.add('hidden');
          this._suggestionHideTimer = null;
        }, 250);
      }
      this._sendFromSuggestion(text);
      return;
    }

    const copyBtn = rawTarget.closest?.('copy-button')
      || (rawTarget.tagName?.toLowerCase() === 'copy-button' ? rawTarget : null);
    if (copyBtn) {
      const container = copyBtn.closest?.('message-container');
      const textEl = container?.querySelector?.('message-text');
      const txt = textEl?.dataset?.rawText ?? textEl?.textContent ?? '';
      this.dispatchEvent(new CustomEvent('ui:copy', { bubbles: true, composed: true, detail: { text: txt } }));
      if (txt && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(txt).then(() => {
          copyBtn.setAttribute('data-copied', 'true');
          const t = setTimeout(() => copyBtn.removeAttribute('data-copied'), 1500);
          t?.unref?.();
        }).catch((err) => {
          console.warn('[UnifiedChat] Clipboard write failed:', err);
        });
      }
      return;
    }

    const speakerBtn = rawTarget.closest?.('speaker-button')
      || (rawTarget.tagName?.toLowerCase() === 'speaker-button' ? rawTarget : null);
    if (speakerBtn) {
      const container = speakerBtn.closest?.('message-container');
      this._toggleSpeak(container);
    }
  }

  attributeChangedCallback(name, _old, val) {
    if (!this.$) return;
    if (name === 'title' && this.$.title) this.$.title.textContent = val || '';
    if (name === 'status' && this.$.status) this.$.status.textContent = val || '';
    if (name === 'model' && this.$.model) this.$.model.textContent = val || '';
    if (name === 'icons-theme' && val) {
      try {
        IconManagerSingleton.setTheme?.(val);
      } catch (err) {
        console.warn('[UnifiedChat] Failed to set icon theme:', err);
      }
    }
    if (name.startsWith('icon-')) {
      const key = name.replace('icon-', '');
      if (val) this._iconNames[key] = val;
      this._renderAllIcons();
    }
    if (Object.prototype.hasOwnProperty.call(BOOLEAN_PREF_MAP, name)) {
      const propKey = BOOLEAN_PREF_MAP[name];
      this._prefs[propKey] = this.hasAttribute(name) ? (val !== 'false') : true;
    }
    if (name === 'show-search') {
      const searchC = this.shadowRoot?.getElementById('searchC');
      if (val === 'true' || (this.hasAttribute('show-search') && val !== 'false')) {
        searchC?.setAttribute('data-visible', 'true');
      } else {
        searchC?.removeAttribute('data-visible');
        searchC?.removeAttribute('data-open');
      }
    }
    if (name === 'intro' || name === 'suggestions' || name === 'domains') {
      if (this._connectedInitialized) {
        this._renderIntroIfEmpty();
      }
    }
    if (name === 'user-layout' && val) this._prefs.userLayout = val;
    if (name === 'assistant-layout' && val) this._prefs.assistantLayout = val;

    if (name === 'placeholder') {
      const input = this.$.inputInner || this.$.input;
      if (input && typeof val === 'string') input.setAttribute('placeholder', val);
    }
    if (name === 'search-placeholder') {
      const si = this.shadowRoot?.getElementById('searchInput');
      if (si && typeof val === 'string') si.setAttribute('placeholder', val);
    }
    if (CSS_TOKEN_ATTRS.has(name) && typeof val === 'string') {
      this.style.setProperty(`--${name}`, val);
    }
  }

  _upgradeProps() {
    ['title', 'status', 'model'].forEach((prop) => {
      if (Object.prototype.hasOwnProperty.call(this, prop)) {
        const value = this[prop];
        delete this[prop];
        this[prop] = value;
      }
    });
  }

  _send() {
    if (this.$.send?.getAttribute('aria-busy') === 'true') return;
    const text = (this.$.inputInner?.value || this.$.input?.textContent || '').trim();
    if (!text) return;
    if (this.$.inputInner) {
      this.$.inputInner.value = '';
      this._autoResize();
    } else if (this.$.input) {
      this.$.input.textContent = '';
    }
    this._dispatchUserSend(text);
  }

  _sendFromSuggestion(text) {
    if (!text) return;
    this._dispatchUserSend(text, { source: 'suggestion' });
  }

  _dispatchUserSend(text, extra = {}) {
    this.dispatchEvent(new CustomEvent('user:send', { bubbles: true, composed: true, detail: { text, ...extra } }));
    this.addUserMessage(text);
  }

  _autoResize() {
    const el = this.$.inputInner;
    if (!el || el.tagName?.toLowerCase() !== 'textarea') return;
    el.style.height = 'auto';
    if (typeof el.scrollHeight === 'number' && el.scrollHeight > 0) {
      el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    }
  }

  clearMessages() {
    this._stopSpeak();
    this._activeStream = null;
    this._transportRecords.clear();
    if (this.$.messages) {
      this.$.messages.innerHTML = '';
    }
  }

  _appendRenderedMessage(role, text, renderOpts = {}) {
    const msg = { role, text: String(text ?? ''), timestamp: new Date().toLocaleTimeString() };
    const node = MessageRenderer.renderMessage(this.shadowRoot, msg, {
      copyIconNode: this._prefs.enableCopy ? this._makeIcon('copy', { size: '14px' }) : null,
      showAvatars: this._prefs.showAvatars,
      showTimestamp: this._prefs.showTimestamps,
      enableCopy: this._prefs.enableCopy,
      ...renderOpts,
    });
    this.$.messages?.appendChild(node);
    this._scrollToBottom();
    return node;
  }

  addUserMessage(text) {
    return this._appendRenderedMessage('user', text, {
      userAvatarNode: this._prefs.showAvatars ? this._makeIcon(this._iconNames.user, { size: '20px' }) : null,
      userLayout: this._prefs.userLayout,
    });
  }

  addAssistantMessage(text, opts = {}) {
    const assistantAvatar = (this._prefs.assistantLayout === 'no-avatar' || !this._prefs.showAvatars)
      ? null
      : this._makeIcon(this._iconNames.assistant, { size: '20px' });
    const node = this._appendRenderedMessage('assistant', text, {
      assistantAvatarNode: assistantAvatar,
      suggestions: Array.isArray(opts.suggestions) ? opts.suggestions : undefined,
      domains: Array.isArray(opts.domains) ? opts.domains : undefined,
      assistantLayout: this._prefs.assistantLayout,
      duration: typeof opts.duration === 'number' ? opts.duration : undefined,
      enableSpeak: this._prefs.enableSpeak,
      complete: opts.complete !== false,
    });
    if (this._prefs.enableSpeak && node) {
      this._setSpeakerIcon(node.querySelector('speaker-button'), 'speaker');
    }
    return node;
  }

  /**
   * Begin a streaming assistant message. Returns a controller with append/replace/end/abort helpers.
   */
  beginAssistantStream(initialText = '', opts = {}) {
    if (this._activeStream) {
      this.endAssistantStream();
    }
    const source = String(initialText ?? '');
    const node = this.addAssistantMessage(source, { ...opts, complete: false });
    if (!node) return null;
    node.setAttribute('data-streaming', 'true');
    node.setAttribute('aria-busy', 'true');
    this.$.send?.setAttribute('aria-busy', 'true');
    const textEl = node.querySelector('message-text');
    this._activeStream = { node, textEl, buffer: source };
    return {
      node,
      append: (chunk) => this.appendAssistantStream(chunk),
      replace: (snapshot) => this.replaceAssistantStream(snapshot),
      end: (extra = '') => this.endAssistantStream(extra),
      abort: () => this.abortAssistantStream(),
    };
  }

  /** Append delta text to the active assistant stream and safely re-render Markdown snapshot. */
  appendAssistantStream(chunk) {
    const text = String(chunk ?? '');
    if (!text) return;
    if (!this._activeStream) {
      this.beginAssistantStream(text);
      return;
    }
    this._updateActiveStreamBuffer(this._activeStream.buffer + text);
  }

  /** Replace cumulative text on the active assistant stream (used by normalized transport chunks). */
  replaceAssistantStream(snapshotText) {
    const text = String(snapshotText ?? '');
    if (!this._activeStream) {
      if (!text.trim()) return;
      this.beginAssistantStream(text);
      return;
    }
    this._updateActiveStreamBuffer(text);
  }

  _updateActiveStreamBuffer(nextBuffer) {
    this._activeStream.buffer = nextBuffer;
    if (this._activeStream.textEl) {
      MessageRenderer.renderSafeContent(this._activeStream.textEl, nextBuffer, { complete: false });
      this._scrollToBottom();
    }
  }

  /** Finalize the active assistant stream, activating safe Markdown links. */
  endAssistantStream(extra = '') {
    if (!this._activeStream) return;
    if (extra) {
      this._activeStream.buffer += String(extra);
    }
    const { node, textEl, buffer } = this._activeStream;
    if (textEl) {
      MessageRenderer.renderSafeContent(textEl, buffer, { complete: true });
    }
    if (node) {
      node.removeAttribute('data-streaming');
      node.setAttribute('aria-busy', 'false');
    }
    this.$.send?.removeAttribute('aria-busy');
    this._activeStream = null;
    this._scrollToBottom();
  }

  /** Abort the active assistant stream without removing non-empty partial content. */
  abortAssistantStream() {
    if (!this._activeStream) return;
    const { node, buffer } = this._activeStream;
    if (node) {
      node.removeAttribute('data-streaming');
      node.setAttribute('aria-busy', 'false');
      if (!buffer.trim()) {
        node.remove?.();
      }
    }
    this.$.send?.removeAttribute('aria-busy');
    this._activeStream = null;
  }

  /** Convenience: stream from an async iterable of string chunks. */
  async streamAssistantFromAsyncIterable(iterable, opts = {}) {
    const controller = this.beginAssistantStream('', opts);
    for await (const chunk of iterable) {
      this.appendAssistantStream(typeof chunk === 'string' ? chunk : String(chunk ?? ''));
    }
    this.endAssistantStream();
    return controller?.node ?? null;
  }

  /**
   * Handle normalized connector events (messageChunk, message, streamCancelled, statusChange, error)
   * matching the ConversationView / DirectLineService / DirectEngineConnector event contract.
   */
  handleTransportEvent(eventName, payload = {}) {
    if (eventName === 'statusChange') {
      const statusText = typeof payload === 'string' ? payload : (payload?.status || '');
      if (statusText) this.setAttribute('status', statusText);
      return;
    }
    if (eventName === 'error') {
      this.abortAssistantStream();
      const message = payload?.message || (typeof payload === 'string' ? payload : 'Connection error');
      this.addSystemMessage(message);
      return;
    }

    const keys = [payload?.meta?.streamRef, payload?.meta?.streamId, payload?.id]
      .filter((k) => k !== undefined && k !== null && k !== '');

    if (eventName === 'streamCancelled') {
      const record = keys.map((k) => this._transportRecords.get(k)).find(Boolean);
      if (record) {
        record.cancelled = true;
        if (this._activeStream?.node === record.node) {
          this._activeStream = null;
          this.$.send?.removeAttribute('aria-busy');
        }
        record.node?.remove?.();
        keys.forEach((k) => this._transportRecords.set(k, record));
      } else if (this._activeStream) {
        const activeNode = this._activeStream.node;
        this.abortAssistantStream();
        activeNode?.remove?.();
      }
      return;
    }

    if (eventName !== 'messageChunk' && eventName !== 'message') return;

    let record = keys.map((k) => this._transportRecords.get(k)).find(Boolean);
    if (record?.cancelled) return;
    if (eventName === 'messageChunk' && record?.completed) return;

    const text = String(payload?.text ?? '');
    if (!text.trim()) {
      if (eventName === 'message') {
        this.handleTransportEvent('streamCancelled', payload);
      }
      return;
    }

    const suggestedActions = Array.isArray(payload?.suggestedActions?.actions)
      ? payload.suggestedActions.actions.map((a) => a?.title || a?.value).filter(Boolean)
      : (Array.isArray(payload?.suggestions) ? payload.suggestions : undefined);

    if (!record) {
      if (eventName === 'messageChunk') {
        const controller = this.beginAssistantStream(text, { suggestions: suggestedActions });
        record = { node: controller?.node, completed: false, cancelled: false };
      } else {
        const node = this.addAssistantMessage(text, { suggestions: suggestedActions, complete: true });
        record = { node, completed: true, cancelled: false };
      }
    } else {
      const textEl = record.node?.querySelector?.('message-text');
      if (eventName === 'messageChunk') {
        if (this._activeStream?.node === record.node) {
          this.replaceAssistantStream(text);
        } else if (textEl) {
          MessageRenderer.renderSafeContent(textEl, text, { complete: false });
        }
      } else {
        if (this._activeStream?.node === record.node) {
          this._activeStream.buffer = text;
          this.endAssistantStream();
        } else if (textEl) {
          MessageRenderer.renderSafeContent(textEl, text, { complete: true });
          record.node?.removeAttribute?.('data-streaming');
          record.node?.setAttribute?.('aria-busy', 'false');
        }
        record.completed = true;
      }
    }

    keys.forEach((k) => this._transportRecords.set(k, record));
  }

  /**
   * Bind a DirectLineService, DirectEngineConnector, or BaseAdapter instance to this component.
   * Automatically wires inbound streaming/final events and outbound user:send forwarding.
   */
  attachTransport(transport, options = {}) {
    this.detachTransport();
    if (!transport) return () => {};

    if (typeof transport.on === 'function') {
      const events = ['messageChunk', 'message', 'streamCancelled', 'statusChange', 'error'];
      for (const evt of events) {
        const handler = (payload) => this.handleTransportEvent(evt, payload);
        transport.on(evt, handler);
        this._transportUnsubscribers.push(() => transport.off?.(evt, handler));
      }
    } else if (typeof transport.onMessage === 'function') {
      transport.onMessage((msg) => {
        const payload = typeof msg === 'string' ? { text: msg } : msg;
        this.handleTransportEvent('message', payload);
      });
    }

    if (options.forwardUserSend !== false) {
      const onUserSend = (e) => {
        const text = e?.detail?.text;
        if (!text) return;
        const sendFn = typeof transport.sendMessage === 'function'
          ? () => transport.sendMessage(text)
          : (typeof transport.send === 'function' ? () => transport.send(text) : null);
        if (!sendFn) return;
        Promise.resolve(sendFn()).catch((err) => {
          this.handleTransportEvent('error', err);
        });
      };
      this.addEventListener('user:send', onUserSend);
      this._transportUnsubscribers.push(() => this.removeEventListener('user:send', onUserSend));
    }

    return () => this.detachTransport();
  }

  detachTransport() {
    while (this._transportUnsubscribers.length) {
      const unsub = this._transportUnsubscribers.pop();
      try {
        unsub?.();
      } catch (err) {
        console.warn('[UnifiedChat] Failed to unsubscribe transport listener:', err);
      }
    }
  }

  addSystemMessage(text) {
    return this._appendRenderedMessage('system', text, { showAvatars: false, enableCopy: false });
  }

  _scrollToBottom() {
    if (this.$.messages) {
      this.$.messages.scrollTop = this.$.messages.scrollHeight;
    }
  }

  _renderIntroIfEmpty() {
    if (!this.$.messages || (this.$.messages.childElementCount ?? this.$.messages.children?.length ?? 0) > 0) return;
    const intro = this.getAttribute('intro');
    const suggestions = this._parseListAttr('suggestions');
    const domains = this._parseListAttr('domains');
    if (intro || suggestions.length || domains.length) {
      this.addAssistantMessage(intro || 'How can I help you today?', { suggestions, domains });
    }
  }

  _parseListAttr(attr) {
    const val = this.getAttribute(attr);
    if (!val) return [];
    try {
      const v = JSON.parse(val);
      return Array.isArray(v) ? v : [];
    } catch {
      return val.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }

  _makeIcon(name, opts = {}) {
    const iconName = String(name || '').trim();
    if (!iconName) return null;
    if (!/^[a-zA-Z0-9_-]+$/.test(iconName)) {
      const span = document.createElement('span');
      span.textContent = iconName;
      return span;
    }
      try {
        const iconNode = IconManagerSingleton?.hasIcon?.(iconName)
          ? createSVGIcon(iconName, { size: opts.size || '18px', color: 'currentColor' })
          : (IconManagerSingleton?.create?.(iconName, { size: opts.size || '18px', color: 'currentColor' }) || null);
        iconNode?.setAttribute?.('fill', 'currentColor');
        return iconNode;
      } catch (err) {
        console.warn('[UnifiedChat] SVG icon creation fallback:', err);
      }
      const span = document.createElement('span');
      span.textContent = '•';
      return span;
  }

  _renderAllIcons() {
    const iconPairs = [
      [this.$.attach, this._iconNames.attach, '18px'],
      [this.$.voice, this._iconNames.voice, '18px'],
      [this.$.settings, this._iconNames.settings, '18px'],
      [this.$.send, this._iconNames.send, '18px'],
      [this.shadowRoot?.getElementById('searchToggle'), 'search', '16px', true],
      [this.shadowRoot?.getElementById('searchClose'), 'close', '14px', true],
    ];
    for (const [host, icon, size, markHasIcon] of iconPairs) {
      if (!host) continue;
      host.textContent = '';
      const node = this._makeIcon(icon, { size });
      if (node) {
        if (markHasIcon) host.setAttribute('data-has-icon', 'true');
        host.appendChild(node);
      }
    }
  }

  _wireSearch() {
    const c = this.shadowRoot?.getElementById('searchC');
    const toggle = this.shadowRoot?.getElementById('searchToggle');
    const input = this.shadowRoot?.getElementById('searchInput');
    const close = this.shadowRoot?.getElementById('searchClose');
    if (this.getAttribute('show-search') === 'true') c?.setAttribute('data-visible', 'true');
    const show = () => { c?.setAttribute('data-open', 'true'); input?.focus?.(); };
    const hide = () => { c?.removeAttribute('data-open'); if (input) input.value = ''; };
    toggle?.addEventListener('click', () => { c?.hasAttribute('data-open') ? hide() : show(); });
    close?.addEventListener('click', () => hide());
    input?.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') hide();
      if (e.key === 'Enter') {
        this.dispatchEvent(new CustomEvent('ui:search', { bubbles: true, composed: true, detail: { query: input.value } }));
        hide();
      }
    });
  }

  _setSpeakerIcon(speakerBtn, iconName) {
    if (!speakerBtn) return;
    speakerBtn.textContent = '';
    const icon = this._makeIcon(iconName, { size: '14px' });
    if (icon) speakerBtn.appendChild(icon);
  }

  _toggleSpeak(container) {
    if (!container) return;
    if (this._speech.activeNode === container) {
      this._stopSpeak();
      return;
    }
    this._stopSpeak();
    const textEl = container.querySelector('message-text');
    const progress = container.querySelector('speaker-progress');
    const speakerBtn = container.querySelector('speaker-button');
    const rawContent = textEl?.dataset?.rawText || textEl?.textContent || '';
    const content = Utils.cleanTextForSpeech(rawContent, { stripHtmlTags: true });
    if (!content) return;

    container.setAttribute('data-speaking', 'true');
    speakerBtn?.setAttribute('data-state', 'playing');
    if (progress) progress.style.display = 'block';
    this._setSpeakerIcon(speakerBtn, 'stop');

    this._speech.activeNode = container;
    this.dispatchEvent(new CustomEvent('ui:speak', { bubbles: true, composed: true, detail: { state: 'playing', text: content } }));

    const words = content.split(/\s+/).filter(Boolean).length;
    const estMs = Math.max(1000, Math.min(120000, (words / 150) * 60 * 1000));
    const start = Date.now();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function') {
      try {
        const u = new window.SpeechSynthesisUtterance(content);
        u.onend = () => this._stopSpeak();
        u.onerror = () => this._stopSpeak();
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(u);
      } catch (err) {
        console.warn('[UnifiedChat] speechSynthesis speak failed:', err);
      }
    }
    this._speech.interval = setInterval(() => {
      const elapsed = Date.now() - start;
      const pct = Math.min(100, (elapsed / estMs) * 100);
      progress?.style?.setProperty('--value', `${pct}%`);
      if (pct >= 100) this._stopSpeak();
    }, 100);
  }

  _stopSpeak() {
    if (this._speech.interval) {
      clearInterval(this._speech.interval);
      this._speech.interval = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch (err) {
        console.warn('[UnifiedChat] speechSynthesis cancel failed:', err);
      }
    }
    if (this._speech.activeNode) {
      this._speech.activeNode.removeAttribute('data-speaking');
      const speakerBtn = this._speech.activeNode.querySelector('speaker-button');
      const progress = this._speech.activeNode.querySelector('speaker-progress');
      speakerBtn?.setAttribute('data-state', 'stopped');
      this._setSpeakerIcon(speakerBtn, 'speaker');
      if (progress) {
        progress.style.setProperty('--value', '0%');
        progress.style.display = 'none';
      }
      this.dispatchEvent(new CustomEvent('ui:speak', { bubbles: true, composed: true, detail: { state: 'stopped' } }));
    }
    this._speech.activeNode = null;
  }
}
