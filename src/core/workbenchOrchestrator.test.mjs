import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../..');

const readRepoFile = (relPath) => readFileSync(resolve(repoRoot, relPath), 'utf8');

function extractStaticImports(source) {
    const imports = [];
    const staticImportRe = /^\s*import\s+(?:[^'"]+?\s+from\s+)?['"]([^'"]+)['"]/gm;
    let match;
    while ((match = staticImportRe.exec(source)) !== null) {
        imports.push(match[1]);
    }
    return imports;
}

function extractDynamicImports(source) {
    const imports = [];
    const dynamicImportRe = /import\(\s*['"]([^'"]+)['"]\s*\)/g;
    let match;
    while ((match = dynamicImportRe.exec(source)) !== null) {
        imports.push(match[1]);
    }
    return imports;
}

test('Application controller delegates Home, Appearance, and FileUpload domains to dedicated controllers', () => {
    const appSource = readRepoFile('src/core/application.js');
    const staticImports = extractStaticImports(appSource);

    assert.ok(staticImports.includes('./homeController.js'), 'Application must import HomeController');
    assert.ok(staticImports.includes('./appearanceController.js'), 'Application must import AppearanceController');
    assert.ok(staticImports.includes('./fileUploadController.js'), 'Application must import FileUploadController');

    for (const relPath of [
        'src/core/homeController.js',
        'src/core/appearanceController.js',
        'src/core/fileUploadController.js',
        'src/ai/companionSpeechController.js'
    ]) {
        assert.ok(existsSync(resolve(repoRoot, relPath)), `${relPath} must exist`);
    }

    const appLineCount = appSource.split('\n').length;
    assert.ok(appLineCount < 5500, `Application controller should be reduced well below 7,000 lines (actual: ${appLineCount})`);
});

test('Application startup avoids static imports of AI Companion and Knowledge Hub, lazy-loading them on demand', () => {
    const mainSource = readRepoFile('src/main.js');
    const appSource = readRepoFile('src/core/application.js');
    const homeSource = readRepoFile('src/core/homeController.js');
    const appearanceSource = readRepoFile('src/core/appearanceController.js');
    const uploadSource = readRepoFile('src/core/fileUploadController.js');

    for (const [label, source] of [
        ['src/main.js', mainSource],
        ['src/core/application.js', appSource],
        ['src/core/homeController.js', homeSource],
        ['src/core/appearanceController.js', appearanceSource],
        ['src/core/fileUploadController.js', uploadSource]
    ]) {
        const staticImports = extractStaticImports(source);
        assert.ok(
            !staticImports.some((spec) => spec.includes('aiCompanion') || spec.includes('knowledgeHub')),
            `${label} must not statically import aiCompanion or knowledgeHub (found: ${staticImports.join(', ')})`
        );
    }

    const dynamicImports = extractDynamicImports(appSource);
    assert.ok(dynamicImports.includes('../ai/aiCompanion.js'), 'Application must dynamically import aiCompanion.js');
    assert.ok(dynamicImports.includes('../services/knowledgeHub.js'), 'Application must dynamically import knowledgeHub.js');
});

test('Single primary MessageRenderer handles both agent and companion messages with legacy renderer forks removed', () => {
    const retiredPaths = [
        'src/ui/unifiedMessageRenderer.js',
        'src/ui/messageIntegration.js',
        'src/ui/messageMigrationAdapter.js',
        'src/ui/messageAPI.js',
        'src/ui/unifiedMessageStyles.css'
    ];
    for (const relPath of retiredPaths) {
        assert.ok(!existsSync(resolve(repoRoot, relPath)), `Retired renderer fork ${relPath} must be removed`);
    }

    const indexHtml = readRepoFile('index.html');
    assert.ok(!indexHtml.includes('unifiedMessageStyles.css'), 'index.html must not link removed unifiedMessageStyles.css');

    const rendererSource = readRepoFile('src/ui/messageRenderer.js');
    assert.ok(rendererSource.includes('renderCompanionMessage('), 'MessageRenderer must expose renderCompanionMessage');

    const aiCompanionSource = readRepoFile('src/ai/aiCompanion.js');
    assert.ok(!aiCompanionSource.includes('messageAPI.js'), 'AICompanion must not import retired messageAPI.js');
    assert.ok(aiCompanionSource.includes('messageRenderer.renderCompanionMessage'), 'AICompanion must route messages through MessageRenderer');
});

test('AICompanion constructor does not double-initialize speech before explicit initialize()', () => {
    const aiCompanionSource = readRepoFile('src/ai/aiCompanion.js');
    const constructorMatch = aiCompanionSource.match(/constructor\(\)\s*\{([\s\S]*?)\n    \}\n\n    \/\*\*\s*\n\s*\* Initialize DOM elements/);
    assert.ok(constructorMatch, 'AICompanion constructor block should be parseable');
    assert.ok(
        !constructorMatch[1].includes('this.initializeSpeech()'),
        'AICompanion constructor must not eagerly invoke initializeSpeech()'
    );
});

function createMemoryStorage() {
    const store = new Map();
    return {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, val) => store.set(key, String(val)),
        removeItem: (key) => store.delete(key),
        clear: () => store.clear()
    };
}

class MockElement {
    constructor(tagName = 'div', id = '') {
        this.tagName = tagName.toUpperCase();
        this.id = id;
        this.className = '';
        this.style = {
            setProperty(name, value) {
                this[name] = value;
            }
        };
        this.dataset = {};
        this.attributes = new Map();
        this.children = [];
        this.parentNode = null;
        this.textContent = '';
        this._innerHTML = '';
        this.value = '';
        this.checked = false;
        this.disabled = false;
        this.listeners = new Map();
        const self = this;
        this.classList = {
            _set() {
                return new Set(self.className.split(/\s+/).filter(Boolean));
            },
            _sync(set) {
                self.className = Array.from(set).join(' ');
            },
            add(...tokens) {
                const set = this._set();
                tokens.forEach((token) => token && set.add(token));
                this._sync(set);
            },
            remove(...tokens) {
                const set = this._set();
                tokens.forEach((token) => set.delete(token));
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
        };
    }

    get innerHTML() {
        return this._innerHTML;
    }

    set innerHTML(html) {
        this._innerHTML = String(html);
        if (html === '') {
            this.children = [];
        }
    }

    setAttribute(name, value) {
        this.attributes.set(name, String(value));
        if (name === 'id') this.id = String(value);
        if (name === 'class') this.className = String(value);
        if (name.startsWith('data-')) {
            const camel = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
            this.dataset[camel] = String(value);
        }
    }

    getAttribute(name) {
        if (name === 'data-theme' && this.dataset.theme !== undefined) return this.dataset.theme;
        return this.attributes.has(name) ? this.attributes.get(name) : null;
    }

    appendChild(child) {
        child.parentNode = this;
        this.children.push(child);
        return child;
    }

    prepend(child) {
        child.parentNode = this;
        this.children.unshift(child);
        return child;
    }

    remove() {
        if (!this.parentNode) return;
        this.parentNode.children = this.parentNode.children.filter((node) => node !== this);
        this.parentNode = null;
    }

    addEventListener(type, handler) {
        const list = this.listeners.get(type) || [];
        list.push(handler);
        this.listeners.set(type, list);
    }

    dispatch(type, eventInit = {}) {
        const event = {
            type,
            target: this,
            preventDefault() {
                this.defaultPrevented = true;
            },
            ...eventInit
        };
        for (const handler of this.listeners.get(type) || []) {
            handler(event);
        }
        return event;
    }

    closest(selector) {
        if (selector.startsWith('.') && this.classList.contains(selector.slice(1))) {
            return this;
        }
        return this.parentNode?.closest ? this.parentNode.closest(selector) : null;
    }

    matches(selector) {
        if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
        if (selector.startsWith('#')) return this.id === selector.slice(1);
        if (selector.startsWith('[') && selector.endsWith(']')) {
            const attr = selector.slice(1, -1);
            return this.attributes.has(attr);
        }
        return false;
    }

    querySelectorAll(selector) {
        const results = [];
        const visit = (node) => {
            for (const child of node.children) {
                if (child.matches(selector)) results.push(child);
                visit(child);
            }
        };
        visit(this);
        return results;
    }

    querySelector(selector) {
        return this.querySelectorAll(selector)[0] || null;
    }
}

function installWorkbenchDomEnv(t) {
    const prevDoc = globalThis.document;
    const prevStorage = globalThis.localStorage;
    const prevRaf = globalThis.requestAnimationFrame;

    const storage = createMemoryStorage();
    const byId = new Map();
    const root = new MockElement('html');
    const body = new MockElement('body');
    root.appendChild(body);

    const register = (el) => {
        if (el.id) byId.set(el.id, el);
        body.appendChild(el);
        return el;
    };

    globalThis.localStorage = storage;
    globalThis.requestAnimationFrame = (cb) => cb();
    globalThis.document = {
        documentElement: root,
        body,
        createElement: (tag) => new MockElement(tag),
        getElementById: (id) => byId.get(id) || null,
        querySelectorAll: (selector) => root.querySelectorAll(selector),
        querySelector: (selector) => root.querySelector(selector)
    };

    t.after(() => {
        if (prevDoc === undefined) delete globalThis.document;
        else globalThis.document = prevDoc;
        if (prevStorage === undefined) delete globalThis.localStorage;
        else globalThis.localStorage = prevStorage;
        if (prevRaf === undefined) delete globalThis.requestAnimationFrame;
        else globalThis.requestAnimationFrame = prevRaf;
    });

    return { storage, root, body, register };
}

test('AppearanceController interactively syncs panel state, themes, typography, and visibility toggles', async (t) => {
    const env = installWorkbenchDomEnv(t);
    const { AppearanceController } = await import('./appearanceController.js');

    const appearanceButton = env.register(new MockElement('button', 'appearanceButton'));
    const closeAppearancePanel = env.register(new MockElement('button', 'closeAppearancePanel'));
    const appearanceSidePanel = env.register(new MockElement('aside', 'appearanceSidePanel'));
    const chatWindow = env.register(new MockElement('div', 'chatWindow'));
    const appearanceThemeGallery = env.register(new MockElement('div', 'appearanceThemeGallery'));
    const oceanOption = new MockElement('button');
    oceanOption.className = 'theme-option';
    oceanOption.setAttribute('data-theme', 'ocean');
    const minimalOption = new MockElement('button');
    minimalOption.className = 'theme-option';
    minimalOption.setAttribute('data-theme', 'minimal');
    appearanceThemeGallery.appendChild(oceanOption);
    appearanceThemeGallery.appendChild(minimalOption);

    const appearanceAgentFontSize = env.register(new MockElement('input', 'appearanceAgentFontSize'));
    const appearanceAgentFontSizeValue = env.register(new MockElement('span', 'appearanceAgentFontSizeValue'));
    const appearanceShowUserMessagesToggle = env.register(new MockElement('input', 'appearanceShowUserMessagesToggle'));
    const fullWidthMessagesCheckbox = env.register(new MockElement('input', 'fullWidthMessagesCheckbox'));
    const languageSelect = env.register(new MockElement('select', 'languageSelect'));
    const homeTitle = env.register(new MockElement('h1'));
    homeTitle.className = 'home-title';

    let homeRenderedCount = 0;
    const appStub = {
        state: { currentTheme: 'default' },
        uiState: {
            leftPanelCollapsed: false,
            messageIconsEnabled: true,
            showUserMessages: true,
            showMetrics: true,
            autoHideMetadata: false,
            autoHideSidebar: false
        },
        elements: {
            appearanceButton,
            closeAppearancePanel,
            appearanceSidePanel,
            chatWindow,
            appearanceThemeGallery,
            appearanceAgentFontSize,
            appearanceAgentFontSizeValue,
            appearanceShowUserMessagesToggle,
            fullWidthMessagesCheckbox,
            languageSelect
        },
        renderHomeAgentCards() {
            homeRenderedCount += 1;
        }
    };

    const controller = new AppearanceController(appStub);
    controller.attachListeners();

    appearanceButton.dispatch('click');
    assert.equal(appearanceSidePanel.classList.contains('open'), true);
    assert.equal(appearanceButton.classList.contains('active'), true);

    appearanceThemeGallery.dispatch('click', { target: minimalOption });
    assert.equal(appStub.state.currentTheme, 'minimal');
    assert.equal(env.storage.getItem('selectedColorTheme'), 'minimal');
    assert.equal(minimalOption.classList.contains('active'), true);
    assert.match(env.root.style['--theme-background'], /#f7f7f7/);

    appearanceAgentFontSize.value = '18';
    appearanceAgentFontSize.dispatch('input', { target: appearanceAgentFontSize });
    assert.equal(env.root.style['--agent-chat-font-size'], '18px');
    assert.equal(appearanceAgentFontSizeValue.textContent, '18px');
    assert.equal(env.storage.getItem('agentChatFontSize'), '18');

    appearanceShowUserMessagesToggle.checked = false;
    appearanceShowUserMessagesToggle.dispatch('change', { target: appearanceShowUserMessagesToggle });
    assert.equal(appStub.uiState.showUserMessages, false);
    assert.equal(env.body.classList.contains('hide-user-messages'), true);

    fullWidthMessagesCheckbox.checked = true;
    fullWidthMessagesCheckbox.dispatch('change', { target: fullWidthMessagesCheckbox });
    assert.equal(chatWindow.classList.contains('full-width-messages'), true);

    languageSelect.value = 'zh';
    languageSelect.dispatch('change', { target: languageSelect });
    assert.equal(env.storage.getItem('appLanguage'), 'zh');
    assert.equal(homeRenderedCount, 1);

    closeAppearancePanel.dispatch('click');
    assert.equal(appearanceSidePanel.classList.contains('open'), false);
    assert.equal(appearanceButton.classList.contains('active'), false);
});

test('FileUploadController enforces 4 MB limit, escapes filenames in preview DOM, and manages upload button state', async (t) => {
    const env = installWorkbenchDomEnv(t);
    const { FileUploadController, MAX_FILE_SIZE } = await import('./fileUploadController.js');

    const filePreviewContainer = env.register(new MockElement('div', 'filePreviewContainer'));
    const filePreviewList = env.register(new MockElement('div', 'filePreviewList'));
    const uploadProgressBar = env.register(new MockElement('div', 'uploadProgressBar'));
    const uploadProgressFill = env.register(new MockElement('div', 'uploadProgressFill'));
    const uploadProgressText = env.register(new MockElement('span', 'uploadProgressText'));
    const sendButton = env.register(new MockElement('button', 'sendButton'));
    const chatWindow = env.register(new MockElement('div', 'chatWindow'));
    const fileInput = env.register(new MockElement('input', 'fileInput'));

    const errors = [];
    let uploadedPayload = null;
    const appStub = {
        selectedFiles: [],
        elements: {
            filePreviewContainer,
            uploadProgressBar,
            uploadProgressFill,
            uploadProgressText,
            sendButton,
            chatWindow,
            fileInput
        },
        showErrorMessage(msg) {
            errors.push(msg);
        },
        getConnectorForAgent() {
            return {
                async sendMessageWithFiles(text, files, onProgress) {
                    assert.equal(sendButton.disabled, true, 'sendButton must be disabled while upload is in flight');
                    onProgress(0.5);
                    assert.equal(uploadProgressFill.style.width, '50%');
                    uploadedPayload = { text, count: files.length };
                }
            };
        }
    };

    const controller = new FileUploadController(appStub);
    controller.attachListeners();

    chatWindow.dispatch('dragover');
    assert.equal(chatWindow.classList.contains('drag-over'), true);
    chatWindow.dispatch('dragleave');
    assert.equal(chatWindow.classList.contains('drag-over'), false);

    const unsafeNameFile = { name: '<img src=x onerror=alert(1)>.pdf', size: 2048 };
    const oversizedFile = { name: 'huge.bin', size: MAX_FILE_SIZE + 1024 };
    controller.acceptFiles([unsafeNameFile, oversizedFile]);

    assert.equal(appStub.selectedFiles.length, 1);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /huge\.bin/);
    assert.equal(filePreviewContainer.style.display, 'block');
    assert.equal(filePreviewList.children.length, 1);
    assert.ok(
        filePreviewList.children[0].innerHTML.includes('&lt;img src=x onerror=alert(1)&gt;.pdf'),
        'Preview markup must HTML-escape untrusted file names'
    );
    assert.ok(!filePreviewList.children[0].innerHTML.includes('<img src=x'));

    await controller.sendMessageWithFiles('check attachment', appStub.selectedFiles);
    assert.deepEqual(uploadedPayload, { text: 'check attachment', count: 1 });
    assert.equal(sendButton.disabled, false, 'sendButton must re-enable after upload completes');

    const removeBtn = filePreviewList.children[0].children[0];
    removeBtn.dispatch('click');
    assert.equal(appStub.selectedFiles.length, 0);
    assert.equal(filePreviewContainer.style.display, 'none');
});
