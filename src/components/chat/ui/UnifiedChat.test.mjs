import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../../../..');

const SELF_CLOSING_HTML_TAGS = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'path', 'rect', 'circle']);

function decodeHtmlEntities(str) {
  return String(str ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseAttributes(attrText, target) {
  const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let match;
  while ((match = attrRe.exec(attrText)) !== null) {
    const [, name, dq, sq, bare] = match;
    const val = dq ?? sq ?? bare ?? '';
    target.setAttribute(name, decodeHtmlEntities(val));
  }
}

function createFakeDomEnvironment() {
  class FakeNode {
    constructor(ownerDocument) {
      this.ownerDocument = ownerDocument;
      this.parentNode = null;
      this.children = [];
      this.listeners = new Map();
    }

    get firstElementChild() {
      return this.children.find((c) => c?.nodeType === 1) || null;
    }

    get childElementCount() {
      return this.children.filter((c) => c?.nodeType === 1).length;
    }

    get childNodes() {
      return this.children;
    }

    hasChildNodes() {
      return this.children.length > 0;
    }

    appendChild(child) {
      if (!child) return child;
      if (child.isFragment) {
        for (const item of [...child.children]) {
          this.appendChild(item);
        }
        return child;
      }
      if (child.parentNode && child.parentNode !== this) {
        child.remove();
      }
      child.parentNode = this;
      this.children.push(child);
      return child;
    }

    replaceChildren(...nodes) {
      for (const existing of this.children) {
        existing.parentNode = null;
      }
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }

    remove() {
      if (!this.parentNode) return;
      this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      this.parentNode = null;
    }

    replaceWith(replacement) {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx === -1) return;
      if (replacement.parentNode) replacement.remove();
      replacement.parentNode = this.parentNode;
      this.parentNode.children.splice(idx, 1, replacement);
      this.parentNode = null;
    }

    addEventListener(type, handler) {
      const list = this.listeners.get(type) || [];
      list.push(handler);
      this.listeners.set(type, list);
    }

    removeEventListener(type, handler) {
      const list = this.listeners.get(type);
      if (!list) return;
      this.listeners.set(type, list.filter((fn) => fn !== handler));
    }

    dispatchEvent(event) {
      if (!event.target) event.target = this;
      const invokeOn = (node) => {
        const list = node.listeners.get(event.type) || [];
        for (const handler of [...list]) {
          handler.call(node, event);
        }
      };
      invokeOn(this);
      if (event.bubbles) {
        let cur = this.parentNode || (this.host && event.composed ? this.host : null);
        while (cur) {
          invokeOn(cur);
          cur = cur.parentNode || (cur.host && event.composed ? cur.host : null);
        }
      }
      return !event.defaultPrevented;
    }

    querySelectorAll(selector) {
      const selectors = String(selector).split(',').map((s) => s.trim()).filter(Boolean);
      const results = [];
      const visit = (node) => {
        for (const child of node.children || []) {
          if (child?.nodeType === 1 && selectors.some((sel) => matchesCompound(child, sel))) {
            results.push(child);
          }
          visit(child);
        }
      };
      visit(this);
      return results;
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }

    getElementById(id) {
      return this.querySelector(`#${id}`);
    }
  }

  class FakeTextNode {
    constructor(text, ownerDocument) {
      this.nodeType = 3;
      this.textValue = String(text ?? '');
      this.ownerDocument = ownerDocument;
      this.parentNode = null;
    }

    get textContent() {
      return this.textValue;
    }

    set textContent(v) {
      this.textValue = String(v ?? '');
    }

    cloneNode() {
      return new FakeTextNode(this.textValue, this.ownerDocument);
    }

    remove() {
      if (!this.parentNode) return;
      this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      this.parentNode = null;
    }
  }

  class FakeFragment extends FakeNode {
    constructor(ownerDocument) {
      super(ownerDocument);
      this.isFragment = true;
    }

    cloneNode(deep = true) {
      const frag = new FakeFragment(this.ownerDocument);
      if (deep) {
        for (const child of this.children) {
          frag.appendChild(child.cloneNode(true));
        }
      }
      return frag;
    }
  }

  class FakeElement extends FakeNode {
    constructor(tagName, ownerDocument = globalThis.document) {
      super(ownerDocument);
      this.nodeType = 1;
      this.tagName = String(tagName || 'div').toUpperCase();
      this.attributes = new Map();
      this.dataset = {};
      this.id = '';
      this._className = '';
      this.value = '';
      this.scrollTop = 0;
      this.scrollHeight = 120;
      this.tabIndex = -1;
      this.target = '';
      this.rel = '';
      this._title = '';
      this.shadowRoot = null;

      const styleProps = new Map();
      this.style = {
        setProperty(k, v) { styleProps.set(k, String(v)); this[k] = String(v); },
        getPropertyValue(k) { return styleProps.get(k) || this[k] || ''; },
      };

      const self = this;
      this.classList = {
        _tokens() { return new Set(self._className.split(/\s+/).filter(Boolean)); },
        _sync(set) { self._className = Array.from(set).join(' '); },
        add(...items) {
          const set = this._tokens();
          items.forEach((t) => t && set.add(t));
          this._sync(set);
        },
        remove(...items) {
          const set = this._tokens();
          items.forEach((t) => set.delete(t));
          this._sync(set);
        },
        contains(token) {
          return this._tokens().has(token);
        },
      };
    }

    get className() {
      return this._className;
    }

    set className(val) {
      this._className = String(val ?? '');
      this.attributes.set('class', this._className);
    }

    attachShadow() {
      const root = new FakeShadowRoot(this, this.ownerDocument);
      this.shadowRoot = root;
      return root;
    }

    setAttribute(name, value) {
      const strVal = String(value ?? '');
      const oldVal = this.attributes.get(name) ?? null;
      this.attributes.set(name, strVal);
      if (name === 'id') this.id = strVal;
      if (name === 'class') this._className = strVal;
      if (name === 'tabindex') this.tabIndex = Number(strVal);
      if (name === 'target') this.target = strVal;
      if (name === 'rel') this.rel = strVal;
      if (name.startsWith('data-')) {
        const camel = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = strVal;
      }
      if (typeof this.attributeChangedCallback === 'function') {
        const observed = this.constructor?.observedAttributes || [];
        if (observed.includes(name) && oldVal !== strVal) {
          this.attributeChangedCallback(name, oldVal, strVal);
        }
      }
    }

    getAttribute(name) {
      return this.attributes.has(name) ? this.attributes.get(name) : null;
    }

    hasAttribute(name) {
      return this.attributes.has(name);
    }

    removeAttribute(name) {
      const had = this.attributes.has(name);
      const oldVal = this.attributes.get(name) ?? null;
      this.attributes.delete(name);
      if (name === 'target') this.target = '';
      if (name === 'rel') this.rel = '';
      if (name.startsWith('data-')) {
        const camel = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        delete this.dataset[camel];
      }
      if (had && typeof this.attributeChangedCallback === 'function') {
        const observed = this.constructor?.observedAttributes || [];
        if (observed.includes(name)) {
          this.attributeChangedCallback(name, oldVal, null);
        }
      }
    }

    get textContent() {
      return this.children.map((c) => c.textContent).join('');
    }

    set textContent(val) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      const str = String(val ?? '');
      if (str.length > 0) {
        this.appendChild(new FakeTextNode(str, this.ownerDocument));
      }
    }

    get innerHTML() {
      return serializeChildren(this.children);
    }

    set innerHTML(html) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      parseHtmlInto(String(html ?? ''), this.tagName === 'TEMPLATE' ? this.content : this, this.ownerDocument);
    }

    cloneNode(deep = false) {
      const copy = this.ownerDocument.createElement(this.tagName.toLowerCase());
      for (const [k, v] of this.attributes.entries()) {
        copy.attributes.set(k, v);
        if (k === 'id') copy.id = v;
        if (k === 'class') copy._className = v;
        if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          copy.dataset[camel] = v;
        }
      }
      if (deep) {
        for (const child of this.children) {
          copy.appendChild(child.cloneNode(true));
        }
      }
      return copy;
    }

    matches(selector) {
      return String(selector)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .some((sel) => matchesCompound(this, sel));
    }

    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }

    click() {
      const ev = new FakeCustomEvent('click', { bubbles: true, composed: true });
      this.dispatchEvent(ev);
    }

    focus() {
      this.ownerDocument.activeElement = this;
    }
  }

  class FakeShadowRoot extends FakeNode {
    constructor(host, ownerDocument) {
      super(ownerDocument);
      this.host = host;
    }

    set innerHTML(html) {
      this.replaceChildren();
      parseHtmlInto(String(html ?? ''), this, this.ownerDocument);
    }

    get innerHTML() {
      return serializeChildren(this.children);
    }
  }

  class FakeCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
      this.bubbles = Boolean(init.bubbles);
      this.composed = Boolean(init.composed);
      this.key = init.key || '';
      this.shiftKey = Boolean(init.shiftKey);
      this.defaultPrevented = false;
      this.target = null;
    }

    preventDefault() {
      this.defaultPrevented = true;
    }
  }

  function matchesSimple(el, simple) {
    if (!simple) return false;
    let rest = simple.trim();
    if (rest.startsWith('#')) return el.id === rest.slice(1);
    if (rest.startsWith('.')) return el.classList.contains(rest.slice(1));
    const attrMatch = /^([a-zA-Z0-9_-]+)?\[([a-zA-Z0-9_:-]+)(?:="([^"]*)")?\]$/.exec(rest);
    if (attrMatch) {
      const [, tag, attr, expected] = attrMatch;
      if (tag && el.tagName.toLowerCase() !== tag.toLowerCase()) return false;
      if (!el.hasAttribute(attr)) return false;
      return expected === undefined ? true : el.getAttribute(attr) === expected;
    }
    if (rest.includes('.')) {
      const [tag, ...classes] = rest.split('.');
      if (tag && el.tagName.toLowerCase() !== tag.toLowerCase()) return false;
      return classes.every((c) => el.classList.contains(c));
    }
    return el.tagName.toLowerCase() === rest.toLowerCase();
  }

  function matchesCompound(el, selector) {
    const parts = selector.trim().split(/\s+/);
    let current = el;
    for (let i = parts.length - 1; i >= 0; i -= 1) {
      const part = parts[i];
      if (i === parts.length - 1) {
        if (!matchesSimple(current, part)) return false;
      } else {
        let ancestor = current.parentNode;
        while (ancestor && !(ancestor.nodeType === 1 && matchesSimple(ancestor, part))) {
          ancestor = ancestor.parentNode;
        }
        if (!ancestor) return false;
        current = ancestor;
      }
    }
    return true;
  }

  function serializeChildren(children) {
    return children.map((node) => {
      if (node.nodeType === 3) {
        return node.textContent
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
      }
      const tag = node.tagName.toLowerCase();
      const attrs = Array.from(node.attributes.entries())
        .map(([k, v]) => `${k}="${String(v).replace(/"/g, '&quot;')}"`)
        .join(' ');
      const open = attrs ? `<${tag} ${attrs}>` : `<${tag}>`;
      if (SELF_CLOSING_HTML_TAGS.has(tag) && node.children.length === 0) {
        return open;
      }
      return `${open}${serializeChildren(node.children)}</${tag}>`;
    }).join('');
  }

  function parseHtmlInto(html, rootContainer, doc) {
    const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)([^>]*?)(\/?)>|([^<]+)/g;
    const stack = [rootContainer];
    let match;
    while ((match = tokenRe.exec(html)) !== null) {
      const [, closeTag, openTag, rawAttrs, selfSlash, textChunk] = match;
      const top = stack[stack.length - 1];
      if (closeTag) {
        for (let i = stack.length - 1; i > 0; i -= 1) {
          if (stack[i].tagName?.toLowerCase() === closeTag.toLowerCase()) {
            stack.length = i;
            break;
          }
        }
      } else if (openTag) {
        const lower = openTag.toLowerCase();
        const el = doc.createElement(lower);
        if (rawAttrs && rawAttrs.trim()) {
          parseAttributes(rawAttrs, el);
        }
        top.appendChild(el);
        if (!selfSlash && !SELF_CLOSING_HTML_TAGS.has(lower)) {
          stack.push(el);
        }
      } else if (textChunk !== undefined) {
        if (textChunk.trim().length > 0 || top.tagName === 'CODE' || top.tagName === 'PRE') {
          top.appendChild(new FakeTextNode(decodeHtmlEntities(textChunk), doc));
        }
      }
    }
  }

  const registry = new Map();
  const fakeDocument = {
    activeElement: null,
    body: null,
    createElement(tag) {
      const lower = String(tag).toLowerCase();
      const Ctor = registry.get(lower);
      if (Ctor) {
        const inst = new Ctor();
        inst.tagName = lower.toUpperCase();
        inst.ownerDocument = fakeDocument;
        return inst;
      }
      const el = new FakeElement(lower, fakeDocument);
      if (lower === 'template') {
        el.content = new FakeFragment(fakeDocument);
      }
      return el;
    },
    createTextNode(text) {
      return new FakeTextNode(text, fakeDocument);
    },
  };
  fakeDocument.body = new FakeElement('body', fakeDocument);

  const customElements = {
    define(name, ctor) {
      registry.set(name, ctor);
    },
    get(name) {
      return registry.get(name);
    },
  };

  return { FakeElement, FakeCustomEvent, fakeDocument, customElements };
}

const baseEnv = createFakeDomEnvironment();
if (!globalThis.HTMLElement) globalThis.HTMLElement = baseEnv.FakeElement;
if (!globalThis.CustomEvent) globalThis.CustomEvent = baseEnv.FakeCustomEvent;
if (!globalThis.document) globalThis.document = baseEnv.fakeDocument;
if (!globalThis.customElements) globalThis.customElements = baseEnv.customElements;

function installChatDomTestEnv(t) {
  const prev = {
    HTMLElement: globalThis.HTMLElement,
    CustomEvent: globalThis.CustomEvent,
    document: globalThis.document,
    customElements: globalThis.customElements,
    window: globalThis.window,
    navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'),
    marked: globalThis.marked,
    DOMPurify: globalThis.DOMPurify,
  };

  const env = createFakeDomEnvironment();
  const clipboardWrites = [];
  const spokenUtterances = [];

  globalThis.HTMLElement = env.FakeElement;
  globalThis.CustomEvent = env.FakeCustomEvent;
  globalThis.document = env.fakeDocument;
  globalThis.customElements = env.customElements;
  globalThis.window = {
    SpeechSynthesisUtterance: class SpeechSynthesisUtterance {
      constructor(text) {
        this.text = text;
        this.onend = null;
        this.onerror = null;
      }
    },
    speechSynthesis: {
      cancel() {},
      speak(u) { spokenUtterances.push(u); },
    },
  };
  Object.defineProperty(globalThis, 'navigator', {
    value: {
      clipboard: {
        writeText: async (txt) => { clipboardWrites.push(txt); },
      },
    },
    configurable: true,
  });

  t.after(() => {
    for (const [key, val] of Object.entries(prev)) {
      if (key === 'navigator') {
        if (val) Object.defineProperty(globalThis, 'navigator', val);
        else delete globalThis.navigator;
      } else if (val === undefined) {
        delete globalThis[key];
      } else {
        globalThis[key] = val;
      }
    }
  });

  return { ...env, clipboardWrites, spokenUtterances };
}

test('Public entry src/components/chat/index.js resolves all sibling modules and registers <unified-chat>', async (t) => {
  const env = installChatDomTestEnv(t);

  assert.ok(existsSync(resolve(repoRoot, 'src/components/chat/ui/MessageRenderer.js')));
  assert.ok(existsSync(resolve(repoRoot, 'src/components/chat/styles/component.css')));

  const entry = await import('../index.js');
  assert.equal(typeof entry.UnifiedChat, 'function');
  assert.equal(typeof entry.MessageRenderer?.renderMessage, 'function');
  assert.equal(typeof entry.markdownSnapshot, 'function');
  assert.equal(env.customElements.get('unified-chat'), entry.UnifiedChat);

  const componentCss = readFileSync(resolve(repoRoot, 'src/components/chat/styles/component.css'), 'utf8');
  assert.ok(componentCss.includes(':host([theme="dark"])'));
  assert.ok(componentCss.includes('message-container[data-streaming="true"]'));
});

test('MessageRenderer safely formats Markdown, neutralizes XSS/javascript links, and closes streaming code fences', async (t) => {
  const env = installChatDomTestEnv(t);
  const { MessageRenderer, markdownSnapshot } = await import('./MessageRenderer.js');

  // Unclosed fence snapshot closes parser view without mutating original source
  const partialFence = '```js\nconst tag = "<script>bad()</script>";';
  assert.equal(markdownSnapshot(partialFence), `${partialFence}\n\`\`\``);
  assert.equal(markdownSnapshot('~~~~txt\nliteral ``` inside'), '~~~~txt\nliteral ``` inside\n~~~~');

  // User message stays literal text even when containing HTML / Markdown syntax
  const userNode = MessageRenderer.renderMessage(env.fakeDocument, {
    role: 'user',
    text: '**Literal** <img src=x onerror=alert(1)>',
    timestamp: '10:00 AM',
  });
  assert.equal(userNode.getAttribute('type'), 'user');
  assert.equal(userNode.querySelectorAll('img').length, 0);
  assert.equal(userNode.querySelectorAll('strong').length, 0);
  assert.equal(userNode.querySelector('message-text').textContent, '**Literal** <img src=x onerror=alert(1)>');

  // Assistant streaming message disables links and safely renders unclosed code blocks + XSS attempts
  const streamingNode = MessageRenderer.renderMessage(env.fakeDocument, {
    role: 'assistant',
    text: [
      '# Safe Heading',
      '',
      '**Bold** and `inline <tag>` with [Docs](https://example.com/docs) and [Trap](javascript:alert(1))',
      '',
      '- First item',
      '- Second <script>evil()</script>',
      '',
      '```js',
      'const x = "<div>raw</div>";',
    ].join('\n'),
  }, { complete: false });

  const streamTextEl = streamingNode.querySelector('message-text');
  assert.equal(streamTextEl.querySelectorAll('script').length, 0);
  assert.equal(streamTextEl.querySelector('h1')?.textContent, 'Safe Heading');
  assert.equal(streamTextEl.querySelector('strong')?.textContent, 'Bold');
  assert.equal(streamTextEl.querySelectorAll('li').length, 2);
  assert.ok(streamTextEl.querySelector('pre code')?.textContent.includes('<div>raw</div>'));

  const streamLinks = streamTextEl.querySelectorAll('a');
  assert.ok(streamLinks.length >= 1);
  assert.ok(streamLinks.every((a) => !a.hasAttribute('href')), 'Streaming links must not expose active href');
  assert.equal(streamLinks[0].getAttribute('aria-disabled'), 'true');

  // Finalize same assistant container: safe https link becomes active with noopener noreferrer, javascript: stays stripped
  MessageRenderer.renderSafeContent(
    streamTextEl,
    'Read [Docs](https://example.com/docs) or [Unsafe](javascript:evil())',
    { complete: true }
  );
  const finalLinks = streamTextEl.querySelectorAll('a');
  assert.equal(finalLinks[0].getAttribute('href'), 'https://example.com/docs');
  assert.equal(finalLinks[0].getAttribute('target'), '_blank');
  assert.equal(finalLinks[0].getAttribute('rel'), 'noopener noreferrer');
  assert.equal(finalLinks[1].hasAttribute('href'), false);
});

test('MessageRenderer integrates with marked + DOMPurify when loaded and wraps Markdown tables', async (t) => {
  const env = installChatDomTestEnv(t);
  globalThis.marked = {
    parse: (src) => {
      if (src.includes('| A |')) {
        return '<table><thead><tr><th>A</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table><script>bad()</script><a href="https://example.org">Ref</a>';
      }
      return `<p>${src}</p>`;
    },
  };
  globalThis.DOMPurify = {
    isSupported: true,
    sanitize: (html) => html.replace(/<script[\s\S]*?<\/script>/gi, ''),
  };

  const { MessageRenderer } = await import('./MessageRenderer.js');
  const body = env.fakeDocument.createElement('message-text');
  MessageRenderer.renderSafeContent(body, '| A |\n| --- |\n| 1 |', { complete: true });

  assert.equal(body.querySelectorAll('script').length, 0);
  const tableRegion = body.querySelector('.message-table');
  assert.ok(tableRegion, 'Table should be wrapped in keyboard-scrollable .message-table region');
  assert.equal(tableRegion.getAttribute('role'), 'region');
  assert.equal(tableRegion.tabIndex, 0);
  assert.equal(body.querySelector('a')?.getAttribute('rel'), 'noopener noreferrer');
});

test('UnifiedChat interactive lifecycle wires user:send, suggestions, copy, speak, search, and streaming APIs', async (t) => {
  const env = installChatDomTestEnv(t);
  const { registerUnifiedChat } = await import('../index.js');
  registerUnifiedChat(env.customElements);

  const chat = env.fakeDocument.createElement('unified-chat');
  chat.setAttribute('title', 'Embedded Support');
  chat.setAttribute('status', 'Online');
  chat.setAttribute('intro', 'Welcome! Choose an option:');
  chat.setAttribute('suggestions', 'Pricing, Architecture');
  chat.setAttribute('show-search', 'true');
  env.fakeDocument.body.appendChild(chat);
  chat.connectedCallback();

  // Intro message + suggestion buttons rendered on connect
  const initialMessages = chat.shadowRoot.querySelectorAll('message-container');
  assert.equal(initialMessages.length, 1);
  const suggestionButtons = chat.shadowRoot.querySelectorAll('suggestion-button');
  assert.equal(suggestionButtons.length, 2);

  const emittedEvents = [];
  for (const name of ['user:send', 'ui:suggestionClicked', 'ui:copy', 'ui:speak', 'ui:search']) {
    chat.addEventListener(name, (e) => emittedEvents.push({ name, detail: e.detail }));
  }

  // Clicking suggestion emits ui:suggestionClicked + user:send and appends user bubble
  suggestionButtons[0].click();
  assert.equal(emittedEvents.find((e) => e.name === 'ui:suggestionClicked')?.detail.text, 'Pricing');
  assert.deepEqual(emittedEvents.find((e) => e.name === 'user:send')?.detail, { text: 'Pricing', source: 'suggestion' });
  assert.ok(initialMessages[0].querySelector('suggested-actions').classList.contains('fade-out'));

  // Typing and clicking send dispatches user:send and clears textarea
  const textarea = chat.shadowRoot.getElementById('inputInner');
  textarea.value = 'Show **markdown** reply';
  chat.shadowRoot.getElementById('send').click();
  assert.equal(textarea.value, '');
  assert.equal(emittedEvents.filter((e) => e.name === 'user:send').length, 2);

  // Streaming assistant reply blocks duplicate send while active, formats Markdown safely, and finalizes links
  const stream = chat.beginAssistantStream('Streaming **part 1** ');
  assert.equal(stream.node.getAttribute('data-streaming'), 'true');
  assert.equal(chat.shadowRoot.getElementById('send').getAttribute('aria-busy'), 'true');

  stream.append('and [Link](https://example.com)');
  assert.equal(stream.node.querySelector('a')?.hasAttribute('href'), false);
  stream.end('!');
  assert.equal(stream.node.hasAttribute('data-streaming'), false);
  assert.equal(chat.shadowRoot.getElementById('send').hasAttribute('aria-busy'), false);
  assert.equal(stream.node.querySelector('a')?.getAttribute('href'), 'https://example.com');
  assert.equal(stream.node.querySelector('strong')?.textContent, 'part 1');

  // Copy button copies raw Markdown source to clipboard and emits ui:copy
  stream.node.querySelector('copy-button').click();
  await Promise.resolve();
  assert.equal(env.clipboardWrites.at(-1), 'Streaming **part 1** and [Link](https://example.com)!');
  assert.equal(emittedEvents.find((e) => e.name === 'ui:copy')?.detail.text, 'Streaming **part 1** and [Link](https://example.com)!');

  // Speaker toggle cleans Markdown/URLs via Utils.cleanTextForSpeech and stops cleanly on second click
  const speakerBtn = stream.node.querySelector('speaker-button');
  speakerBtn.click();
  assert.equal(speakerBtn.getAttribute('data-state'), 'playing');
  assert.equal(env.spokenUtterances.length, 1);
  assert.ok(!env.spokenUtterances[0].text.includes('https://example.com'));
  speakerBtn.click();
  assert.equal(speakerBtn.getAttribute('data-state'), 'stopped');

  // Header search emits ui:search on Enter and closes search box
  const searchToggle = chat.shadowRoot.getElementById('searchToggle');
  const searchInput = chat.shadowRoot.getElementById('searchInput');
  searchToggle.click();
  assert.equal(chat.shadowRoot.getElementById('searchC').getAttribute('data-open'), 'true');
  searchInput.value = 'Pricing';
  searchInput.dispatchEvent(new env.FakeCustomEvent('keydown', { key: 'Enter' }));
  assert.equal(emittedEvents.find((e) => e.name === 'ui:search')?.detail.query, 'Pricing');
  assert.equal(chat.shadowRoot.getElementById('searchC').hasAttribute('data-open'), false);

  // SVG icons inherit currentColor for light/dark theme parity
  const sendSvg = chat.shadowRoot.getElementById('send').querySelector('svg');
  assert.equal(sendSvg?.getAttribute('fill'), 'currentColor');

  chat.disconnectedCallback();
});

test('UnifiedChat.attachTransport reconciles cumulative messageChunk, final message, streamCancelled, and outbound send', async (t) => {
  const env = installChatDomTestEnv(t);
  const { EventEmitter } = await import('../../directline/DirectLineService.js');
  const { registerUnifiedChat } = await import('../index.js');
  registerUnifiedChat(env.customElements);

  class MockConnector extends EventEmitter {
    constructor() {
      super('MockConnector');
      this.sentMessages = [];
    }
    async sendMessage(text) {
      this.sentMessages.push(text);
    }
  }

  const connector = new MockConnector();
  const chat = env.fakeDocument.createElement('unified-chat');
  env.fakeDocument.body.appendChild(chat);
  chat.connectedCallback();
  chat.attachTransport(connector);

  // Outbound user send forwards to connector.sendMessage
  const textarea = chat.shadowRoot.getElementById('inputInner');
  textarea.value = 'Hello transport';
  chat.shadowRoot.getElementById('send').click();
  assert.deepEqual(connector.sentMessages, ['Hello transport']);

  // Cumulative chunks update one assistant bubble in-place and reconcile on final message
  connector.emit('messageChunk', { id: 'temp-1', meta: { streamId: 'stream-a' }, text: 'Draft **one**' });
  connector.emit('messageChunk', { id: 'temp-1', meta: { streamId: 'stream-a' }, text: 'Draft **one** revised [Site](https://example.com)' });
  assert.equal(chat.shadowRoot.querySelectorAll('message-container[type="assistant"]').length, 1);
  assert.equal(chat.shadowRoot.querySelector('message-container[type="assistant"] a')?.hasAttribute('href'), false);

  connector.emit('message', {
    id: 'final-1',
    meta: { streamId: 'stream-a' },
    text: 'Final **answer** [Site](https://example.com)',
  });
  // Late chunk after completion must be ignored
  connector.emit('messageChunk', { id: 'temp-1', meta: { streamId: 'stream-a' }, text: 'Stale late chunk' });

  const assistantBubbles = chat.shadowRoot.querySelectorAll('message-container[type="assistant"]');
  assert.equal(assistantBubbles.length, 1);
  assert.equal(assistantBubbles[0].hasAttribute('data-streaming'), false);
  assert.equal(assistantBubbles[0].querySelector('strong')?.textContent, 'answer');
  assert.equal(assistantBubbles[0].querySelector('a')?.getAttribute('href'), 'https://example.com');

  // Cancelled stream removes tentative bubble and blocks late chunk resurrection
  connector.emit('messageChunk', { id: 'cancel-1', meta: { streamId: 'stream-b' }, text: 'Temporary reply' });
  assert.equal(chat.shadowRoot.querySelectorAll('message-container[type="assistant"]').length, 2);
  connector.emit('streamCancelled', { id: 'cancel-1', meta: { streamId: 'stream-b' } });
  connector.emit('messageChunk', { id: 'cancel-1', meta: { streamId: 'stream-b' }, text: 'Late ghost chunk' });
  assert.equal(chat.shadowRoot.querySelectorAll('message-container[type="assistant"]').length, 1);

  chat.detachTransport();
});
