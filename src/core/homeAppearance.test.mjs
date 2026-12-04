import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../..');
const readRepoFile = (relPath) => readFileSync(resolve(repoRoot, relPath), 'utf8');

function createFakeElement(tagName, ownerDocument) {
    const listeners = new Map();
    const attributes = new Map();
    const classSet = new Set();
    const dataset = {};
    let classNameValue = '';

    const el = {
        tagName: String(tagName || 'div').toUpperCase(),
        ownerDocument,
        children: [],
        parentNode: null,
        style: {
            setProperty(prop, val) {
                this[prop] = val;
            }
        },
        dataset,
        tabIndex: -1,
        draggable: false,
        type: '',
        title: '',
        textContent: '',
        _innerHTML: '',
        get firstElementChild() {
            return this.children[0] || null;
        },
        get innerHTML() {
            return this._innerHTML;
        },
        set innerHTML(val) {
            this._innerHTML = String(val);
            this.children = [];
            const trimmed = this._innerHTML.trim();
            if (trimmed.startsWith('<svg')) {
                const svgEl = createFakeElement('svg', ownerDocument);
                const viewBoxMatch = trimmed.match(/viewBox="([^"]+)"/);
                if (viewBoxMatch) svgEl.setAttribute('viewBox', viewBoxMatch[1]);
                if (trimmed.includes('fill="currentColor"')) svgEl.setAttribute('fill', 'currentColor');
                const pathEl = createFakeElement('path', ownerDocument);
                pathEl.setAttribute('fill', 'currentColor');
                svgEl.appendChild(pathEl);
                this.appendChild(svgEl);
            }
        },
        get className() {
            return classNameValue;
        },
        set className(val) {
            classNameValue = String(val || '').trim();
            classSet.clear();
            for (const token of classNameValue.split(/\s+/).filter(Boolean)) {
                classSet.add(token);
            }
        },
        classList: {
            add(...tokens) {
                tokens.filter(Boolean).forEach((t) => classSet.add(t));
                classNameValue = Array.from(classSet).join(' ');
            },
            remove(...tokens) {
                tokens.forEach((t) => classSet.delete(t));
                classNameValue = Array.from(classSet).join(' ');
            },
            toggle(token, force) {
                const shouldAdd = force !== undefined ? Boolean(force) : !classSet.has(token);
                if (shouldAdd) classSet.add(token);
                else classSet.delete(token);
                classNameValue = Array.from(classSet).join(' ');
                return shouldAdd;
            },
            contains(token) {
                return classSet.has(token);
            }
        },
        setAttribute(name, val) {
            const strVal = String(val);
            attributes.set(name, strVal);
            if (name === 'class') {
                this.className = strVal;
            }
            if (name.startsWith('data-')) {
                const camel = name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
                dataset[camel] = strVal;
            }
        },
        getAttribute(name) {
            if (attributes.has(name)) return attributes.get(name);
            if (name.startsWith('data-')) {
                const camel = name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
                if (camel in dataset) return dataset[camel];
            }
            return null;
        },
        hasAttribute(name) {
            return attributes.has(name);
        },
        removeAttribute(name) {
            attributes.delete(name);
        },
        appendChild(child) {
            if (child && typeof child === 'object') {
                child.parentNode = this;
                this.children.push(child);
            }
            return child;
        },
        prepend(child) {
            if (child && typeof child === 'object') {
                child.parentNode = this;
                this.children.unshift(child);
            }
        },
        remove() {
            if (this.parentNode) {
                this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
                this.parentNode = null;
            }
        },
        addEventListener(type, handler) {
            if (!listeners.has(type)) listeners.set(type, []);
            listeners.get(type).push(handler);
        },
        dispatch(type, extra = {}) {
            let propagationStopped = false;
            let defaultPrevented = false;
            const event = {
                type,
                target: extra.target || this,
                currentTarget: this,
                stopPropagation() {
                    propagationStopped = true;
                },
                preventDefault() {
                    defaultPrevented = true;
                },
                ...extra
            };
            for (const fn of listeners.get(type) || []) {
                fn(event);
            }
            if (!propagationStopped && this.parentNode && typeof this.parentNode.dispatch === 'function') {
                this.parentNode.dispatch(type, { ...extra, target: event.target });
            }
            return { propagationStopped, defaultPrevented };
        },
        querySelectorAll(selector) {
            const tokens = selector.split(',').map((s) => s.trim()).filter(Boolean);
            const matches = [];
            const matchAttr = (node, tok) => {
                if (!tok.startsWith('[') || !tok.endsWith(']')) return false;
                const inner = tok.slice(1, -1);
                const eqIdx = inner.indexOf('=');
                if (eqIdx === -1) return node.hasAttribute?.(inner);
                const attrName = inner.slice(0, eqIdx).trim();
                const attrVal = inner.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
                return node.getAttribute?.(attrName) === attrVal;
            };
            const visit = (node) => {
                for (const child of node.children || []) {
                    const matched = tokens.some((tok) => {
                        if (tok.startsWith('.')) return child.classList?.contains(tok.slice(1));
                        if (tok.startsWith('#')) return child.id === tok.slice(1);
                        if (tok.startsWith('[')) return matchAttr(child, tok);
                        return child.tagName?.toLowerCase() === tok.toLowerCase();
                    });
                    if (matched) matches.push(child);
                    visit(child);
                }
            };
            visit(this);
            return matches;
        },
        querySelector(selector) {
            return this.querySelectorAll(selector)[0] || null;
        }
    };
    return el;
}

test('HomeController renders visible accessible card action buttons and keyboard activation without hover-only opacity:0', async () => {
    const homeCss = readRepoFile('css/components/home.css');
    const actionBlockMatch = homeCss.match(/\.home-agent-action-btn,[\s\S]*?\.home-agent-settings-btn\s*\{([\s\S]*?)\}/);
    assert.ok(actionBlockMatch, 'home.css must define unified .home-agent-action-btn/.home-agent-delete-btn/.home-agent-settings-btn rule');
    assert.ok(!/opacity\s*:\s*0\s*;/.test(actionBlockMatch[1]), 'Card action buttons must not default to opacity: 0');
    assert.ok(homeCss.includes('.home-agent-card:focus-within .home-agent-delete-btn'), 'Card action buttons must support :focus-within');
    assert.ok(homeCss.includes('@media (hover: none), (pointer: coarse)'), 'Card action buttons must support touch/coarse-pointer viewports');

    const storage = new Map([['appLanguage', 'en']]);
    const prevGlobals = {
        window: globalThis.window,
        document: globalThis.document,
        localStorage: globalThis.localStorage,
        navigator: globalThis.navigator
    };

    const elementsById = new Map();
    const docRoot = createFakeElement('html', null);
    const body = createFakeElement('body', null);
    const grid = createFakeElement('div', null);
    elementsById.set('homeAgentGrid', grid);

    const fakeDocument = {
        documentElement: docRoot,
        body,
        createElement: (tag) => createFakeElement(tag, fakeDocument),
        createElementNS: (_ns, tag) => createFakeElement(tag, fakeDocument),
        getElementById: (id) => elementsById.get(id) || null,
        querySelectorAll: (sel) => body.querySelectorAll(sel),
        querySelector: (sel) => body.querySelector(sel),
        addEventListener() {}
    };
    body.appendChild(grid);

    globalThis.localStorage = {
        getItem: (k) => (storage.has(k) ? storage.get(k) : null),
        setItem: (k, v) => storage.set(k, String(v)),
        removeItem: (k) => storage.delete(k)
    };
    globalThis.window = {
        location: { origin: 'http://localhost:8080' },
        addEventListener() {},
        dispatchEvent() {}
    };
    globalThis.document = fakeDocument;
    Object.defineProperty(globalThis, 'navigator', {
        value: { userAgent: 'node-test', language: 'en-US' },
        configurable: true
    });

    try {
        const [{ HomeController }, { agentManager }, { i18n }] = await Promise.all([
            import('./homeController.js'),
            import('../managers/agentManager.js'),
            import('../utils/i18n.js')
        ]);

        agentManager.agents = {
            agent_alpha: {
                id: 'agent_alpha',
                name: 'Support Bot',
                agentType: 'copilot',
                description: 'Customer support assistant',
                initParams: []
            }
        };

        const interactions = [];
        const controller = new HomeController({ state: {} });
        controller.showAgentEditOverlay = (id) => interactions.push(['edit', id]);
        controller.showDeleteAgentOverlay = (id, name) => interactions.push(['delete', id, name]);
        controller.onHomeAgentCardClick = (id) => interactions.push(['open', id]);
        controller.showAddAgentOverlay = () => interactions.push(['add']);

        i18n.setLanguage('en');
        controller.renderHomeAgentCards();

        assert.equal(grid.children.length, 2, 'Grid should render one agent card plus Add Agent card');
        const [agentCard, addCard] = grid.children;
        assert.equal(agentCard.getAttribute('role'), 'button');
        assert.equal(agentCard.tabIndex, 0);
        assert.equal(addCard.getAttribute('role'), 'button');
        assert.equal(addCard.tabIndex, 0);

        const settingsBtn = agentCard.querySelector('.home-agent-settings-btn');
        const deleteBtn = agentCard.querySelector('.home-agent-delete-btn');
        assert.ok(settingsBtn && deleteBtn, 'Agent card must include settings and delete buttons');
        assert.equal(settingsBtn.getAttribute('aria-label'), 'Edit agent Support Bot');
        assert.equal(deleteBtn.getAttribute('aria-label'), 'Delete agent Support Bot');
        assert.ok(settingsBtn.classList.contains('icon-button'), 'Settings button should reuse .icon-button');
        assert.ok(deleteBtn.classList.contains('icon-button'), 'Delete button should reuse .icon-button');
        assert.equal(settingsBtn.children.length, 1, 'Settings button should contain standardized SVG icon');
        assert.equal(deleteBtn.children.length, 1, 'Delete button should contain standardized SVG icon');

        settingsBtn.dispatch('click');
        deleteBtn.dispatch('click');
        assert.deepEqual(interactions, [
            ['edit', 'agent_alpha'],
            ['delete', 'agent_alpha', 'Support Bot']
        ], 'Clicking edit/delete buttons must not bubble to card launch');

        agentCard.dispatch('keydown', { key: 'Enter' });
        addCard.dispatch('keydown', { key: ' ' });
        assert.deepEqual(interactions.slice(2), [
            ['open', 'agent_alpha'],
            ['add']
        ], 'Enter/Space on cards must activate launch and add-agent overlays');

        i18n.setLanguage('zh');
        controller.renderHomeAgentCards();
        const zhCard = grid.children[0];
        assert.equal(zhCard.querySelector('.home-agent-settings-btn').getAttribute('aria-label'), '编辑智能体 Support Bot');
        assert.equal(zhCard.querySelector('.home-agent-delete-btn').getAttribute('aria-label'), '删除智能体 Support Bot');
    } finally {
        globalThis.window = prevGlobals.window;
        globalThis.document = prevGlobals.document;
        globalThis.localStorage = prevGlobals.localStorage;
        if (prevGlobals.navigator !== undefined) {
            Object.defineProperty(globalThis, 'navigator', {
                value: prevGlobals.navigator,
                configurable: true
            });
        }
    }
});

test('AppearanceController synchronizes data-theme-tone for minimal/aurora light themes and dark themes', async () => {
    const variablesCss = readRepoFile('css/base/variables.css');
    const homeCss = readRepoFile('css/components/home.css');

    assert.ok(variablesCss.includes(':root[data-theme-tone="light"]'), 'variables.css must define light theme tone foreground tokens');
    assert.ok(homeCss.includes('var(--home-fg-primary'), 'home.css must bind home headings and add-card text to --home-fg-primary');
    assert.ok(!/\.home-header\s*\{[^}]*color\s*:\s*white/i.test(homeCss), '.home-header must not hardcode white text');
    assert.ok(!/\.home-add-card\s*\{[^}]*color\s*:\s*white/i.test(homeCss), '.home-add-card must not hardcode white text');

    const storage = new Map();
    const prevDocument = globalThis.document;
    const prevLocalStorage = globalThis.localStorage;

    const docRoot = createFakeElement('html', null);
    const gallery = createFakeElement('div', null);
    for (const theme of ['default', 'minimal', 'aurora', 'dark']) {
        const opt = createFakeElement('div', null);
        opt.className = 'theme-option';
        opt.setAttribute('data-theme', theme);
        gallery.appendChild(opt);
    }

    globalThis.document = {
        documentElement: docRoot,
        body: gallery,
        createElement: (tag) => createFakeElement(tag, globalThis.document),
        createElementNS: (_ns, tag) => createFakeElement(tag, globalThis.document),
        getElementById: () => null,
        querySelectorAll: (sel) => gallery.querySelectorAll(sel),
        querySelector: (sel) => gallery.querySelector(sel)
    };
    globalThis.localStorage = {
        getItem: (k) => (storage.has(k) ? storage.get(k) : null),
        setItem: (k, v) => storage.set(k, String(v)),
        removeItem: (k) => storage.delete(k)
    };

    try {
        const { AppearanceController, resolveThemePreset } = await import('./appearanceController.js');
        assert.equal(resolveThemePreset('minimal').tone, 'light');
        assert.equal(resolveThemePreset('aurora').tone, 'light');
        assert.equal(resolveThemePreset('cosmic').tone, 'dark');
        assert.equal(resolveThemePreset('unknown-theme').tone, 'dark');

        const appMock = { state: { currentTheme: 'default' }, elements: {} };
        const appearance = new AppearanceController(appMock);

        appearance.selectColorTheme('minimal');
        assert.equal(docRoot.dataset.themeTone, 'light');
        assert.equal(docRoot.dataset.colorTheme, 'minimal');
        assert.match(docRoot.style['--theme-background'], /#f7f7f7/);
        const minimalOpt = gallery.children.find((el) => el.getAttribute('data-theme') === 'minimal');
        assert.ok(minimalOpt.classList.contains('selected') && minimalOpt.classList.contains('active'));

        appearance.selectColorTheme('dark');
        assert.equal(docRoot.dataset.themeTone, 'dark');
        assert.equal(docRoot.dataset.colorTheme, 'dark');
        assert.ok(!minimalOpt.classList.contains('selected') && !minimalOpt.classList.contains('active'));
    } finally {
        globalThis.document = prevDocument;
        globalThis.localStorage = prevLocalStorage;
    }
});

test('Responsive shell layout eliminates narrow-screen Home left gap, aligns 769-900px sidebar offset, and elevates panels/modals above Home', () => {
    const indexHtml = readRepoFile('index.html');
    const variablesCss = readRepoFile('css/base/variables.css');
    const homeCss = readRepoFile('css/components/home.css');
    const desktopCss = readRepoFile('css/layout/desktop.css');
    const navCss = readRepoFile('css/components/navigation.css');
    const panelsCss = readRepoFile('css/components/panels.css');
    const modalsCss = readRepoFile('css/components/modals.css');
    const mobileCss = readRepoFile('css/responsive/mobile.css');

    // 1. Single shell offset & elevation tokens in variables.css
    assert.ok(variablesCss.includes('--shell-sidebar-offset: 48px;'), 'variables.css must define --shell-sidebar-offset');
    assert.ok(variablesCss.includes('--z-home-page: 1100;'), 'variables.css must elevate Home page above mobile header (1001)');
    assert.ok(variablesCss.includes('--z-appearance-panel: 10020;'), 'variables.css must elevate Appearance panel above Home & sideCommandBar');
    assert.ok(variablesCss.includes('--z-modal: 10030;'), 'variables.css must elevate modals above Appearance panel & Home');

    // 2. Home page uses --shell-sidebar-offset and resets to full-width left: 0 on <=768px
    assert.ok(homeCss.includes('left: var(--shell-sidebar-offset, 48px);'), 'home.css must anchor .home-page left edge to --shell-sidebar-offset');
    assert.ok(homeCss.includes('z-index: var(--z-home-page, 1100);'), 'home.css must use --z-home-page so #mobileHeader never bleeds through');
    assert.match(homeCss, /@media\s*\(max-width:\s*768px\)\s*\{[\s\S]*?\.home-page\s*\{[\s\S]*?left:\s*0;/, 'home.css must reset .home-page left: 0 at <=768px');

    // 3. Narrow desktop (769px~900px) preserves sidebar offset instead of forcing #container margin-left: 0 !important under #sideCommandBar
    assert.ok(desktopCss.includes('margin-left: var(--shell-sidebar-offset, 48px);'), 'desktop.css #container must use --shell-sidebar-offset');
    assert.ok(!/@media\s*\(max-width:\s*900px\)\s*\{[\s\S]*?margin-left:\s*0\s*!important/.test(desktopCss), 'desktop.css must not zero #container margin-left at 769-900px while #sideCommandBar is visible');
    assert.ok(desktopCss.includes('@media (min-width: 769px) and (max-width: 900px)'), 'desktop.css must scope narrow-desktop layout to 769px~900px');
    assert.ok(desktopCss.includes('@media (min-width: 769px)'), 'desktop.css must scope .leftPanelCollapsed #leftPanel { display: none } to desktop so mobile drawer works');

    // 4. Mobile CSS has no contradictory #container { margin-top: 0px; height: 100vh } override hiding chat header behind #mobileHeader,
    //    and explicitly clears desktop backdrop-filter on #container so fixed descendants (#mobileHeader, #leftPanel, #mobileOverlay) stay anchored to viewport
    assert.ok(!/margin-top:\s*0px;/.test(mobileCss), 'mobile.css must not reset #container margin-top to 0px below fixed #mobileHeader');
    const mobileContainerBlock = mobileCss.match(/@media\s+screen\s+and\s*\(max-width:\s*768px\)\s*\{[\s\S]*?#container\s*\{([\s\S]*?)\}/);
    assert.ok(mobileContainerBlock, 'mobile.css must define #container rule under @media screen and (max-width: 768px)');
    assert.match(mobileContainerBlock[1], /-webkit-backdrop-filter:\s*none;/, 'mobile.css #container must reset -webkit-backdrop-filter: none');
    assert.match(mobileContainerBlock[1], /(?:^|[^-])backdrop-filter:\s*none;/m, 'mobile.css #container must reset backdrop-filter: none');
    assert.ok(navCss.includes('.mobile-overlay'), 'navigation.css must style .mobile-overlay backdrop');
    assert.ok(panelsCss.includes('z-index: var(--z-appearance-panel, 10020);'), 'panels.css must elevate .appearance-side-panel above Home');
    assert.ok(modalsCss.includes('z-index: var(--z-modal, 10030);'), 'modals.css must elevate .modal above Home & Appearance panel');
    const themeOptionsBlocks = [...modalsCss.matchAll(/\.theme-options\s*\{([\s\S]*?)\}/g)];
    assert.ok(themeOptionsBlocks.length >= 1, 'modals.css must define .theme-options');
    for (const [, blockBody] of themeOptionsBlocks) {
        assert.ok(!/max-height\s*:/.test(blockBody), '.theme-options must not impose nested max-height clipping inside scrollable appearance panel');
    }

    // 5. HTML exposes complete data-nav-action triggers on Home narrow nav, mobile header, and desktop sideCommandBar
    for (const action of ['appearance', 'documentation', 'knowledgeHub', 'settings']) {
        const homeRe = new RegExp(`id="homeMobile[^"]+"[^>]*data-nav-action="${action}"`);
        const mobileRe = new RegExp(`id="mobile[^"]+"[^>]*data-nav-action="${action}"`);
        const sideRe = new RegExp(`class="side-command-btn"[^>]*data-nav-action="${action}"`);
        assert.match(indexHtml, homeRe, `Home mobile nav must include ${action} trigger`);
        assert.match(indexHtml, mobileRe, `Mobile chat header must include ${action} trigger`);
        assert.match(indexHtml, sideRe, `Desktop sideCommandBar must include ${action} trigger`);
    }
    assert.match(indexHtml, /id="mobileBackToHomeBtn"[^>]*data-nav-action="backToHome"/, 'Mobile header must include backToHome button');
    assert.match(indexHtml, /id="backToHomeButton"[^>]*data-nav-action="backToHome"/, 'Desktop sideCommandBar must include backToHome button');
});

test('Unified navigation dispatcher synchronizes Home/Chat backToHome visibility, multi-trigger Appearance state, drawer mutual exclusion, and Documentation routing', async () => {
    const prevGlobals = {
        window: globalThis.window,
        document: globalThis.document,
        localStorage: globalThis.localStorage,
        navigator: globalThis.navigator
    };

    const storage = new Map([['appLanguage', 'en']]);
    const elementsById = new Map();
    const docListeners = new Map();
    const docRoot = createFakeElement('html', null);
    const body = createFakeElement('body', null);
    docRoot.appendChild(body);

    const register = (tag, id, attrs = {}) => {
        const el = createFakeElement(tag, null);
        if (id) {
            el.id = id;
            el.setAttribute('id', id);
            elementsById.set(id, el);
        }
        for (const [k, v] of Object.entries(attrs)) {
            el.setAttribute(k, v);
        }
        body.appendChild(el);
        return el;
    };

    const homePage = register('div', 'homePage', { class: 'home-page' });
    homePage.style.display = 'flex';
    register('div', 'homeAgentGrid');

    const sideBack = register('button', 'backToHomeButton', { class: 'side-command-btn', 'data-nav-action': 'backToHome' });
    const mobileBack = register('button', 'mobileBackToHomeBtn', { class: 'mobile-action-btn', 'data-nav-action': 'backToHome' });
    const sideAppearance = register('button', 'appearanceButton', { class: 'side-command-btn', 'data-nav-action': 'appearance' });
    const homeAppearance = register('button', 'homeMobileAppearanceBtn', { class: 'home-mobile-nav-btn', 'data-nav-action': 'appearance' });
    const mobileAppearance = register('button', 'mobileAppearanceBtn', { class: 'mobile-action-btn', 'data-nav-action': 'appearance' });
    const homeDocs = register('button', 'homeMobileDocsBtn', { class: 'home-mobile-nav-btn', 'data-nav-action': 'documentation' });
    const sideDocs = register('button', 'documentationButton', { class: 'side-command-btn', 'data-nav-action': 'documentation' });
    const mobileKnowledge = register('button', 'mobileKnowledgeHubBtn', { class: 'mobile-action-btn', 'data-nav-action': 'knowledgeHub' });
    const homeSettings = register('button', 'homeMobileSettingsBtn', { class: 'home-mobile-nav-btn', 'data-nav-action': 'settings' });

    const appearanceSidePanel = register('aside', 'appearanceSidePanel', { class: 'appearance-side-panel' });
    const closeAppearancePanel = register('button', 'closeAppearancePanel');
    const setupModal = register('div', 'setupModal', { class: 'modal' });
    const leftPanel = register('div', 'leftPanel');
    const mobileOverlay = register('div', 'mobileOverlay', { class: 'mobile-overlay' });
    const mobileMenuToggle = register('button', 'mobileMenuToggle', { class: 'mobile-menu-btn' });
    const mobileAiToggle = register('button', 'mobileAiToggle', { class: 'mobile-action-btn' });
    const llmAnalysisPanel = register('div', 'llmAnalysisPanel');

    const openedTabs = [];
    globalThis.localStorage = {
        getItem: (k) => (storage.has(k) ? storage.get(k) : null),
        setItem: (k, v) => storage.set(k, String(v)),
        removeItem: (k) => storage.delete(k)
    };
    globalThis.document = {
        documentElement: docRoot,
        body,
        readyState: 'complete',
        createElement: (tag) => createFakeElement(tag, globalThis.document),
        createElementNS: (_ns, tag) => createFakeElement(tag, globalThis.document),
        getElementById: (id) => elementsById.get(id) || null,
        querySelectorAll: (sel) => docRoot.querySelectorAll(sel),
        querySelector: (sel) => docRoot.querySelector(sel),
        addEventListener(type, fn) {
            if (!docListeners.has(type)) docListeners.set(type, []);
            docListeners.get(type).push(fn);
        },
        removeEventListener() {}
    };
    globalThis.window = {
        innerWidth: 390,
        location: { origin: 'http://127.0.0.1:8080', href: 'http://127.0.0.1:8080/' },
        open: (url) => openedTabs.push(url),
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent() {}
    };
    Object.defineProperty(globalThis, 'navigator', {
        value: { userAgent: 'node-test', language: 'en-US' },
        configurable: true
    });

    try {
        const [{ HomeController }, { AppearanceController }, { MobileUtils }, { Application }] = await Promise.all([
            import('./homeController.js'),
            import('./appearanceController.js'),
            import('../utils/mobileUtils.js'),
            import('./application.js')
        ]);

        const mobile = new MobileUtils();
        assert.equal(mobile.isMobileLayout(), true);
        // AI Companion disabled by default -> mobileAiToggle stays hidden on narrow viewports
        assert.equal(mobileAiToggle.style.display, 'none');

        mobile.openMobileSidebar();
        assert.equal(leftPanel.classList.contains('mobile-open'), true);
        assert.equal(mobileOverlay.classList.contains('active'), true);

        let knowledgeOpened = 0;
        let sideBrowserOpened = 0;
        const appStub = {
            state: { isConnected: false, currentAgent: null, currentTheme: 'default' },
            uiState: {
                leftPanelCollapsed: false,
                messageIconsEnabled: true,
                showUserMessages: true,
                showMetrics: true,
                autoHideMetadata: false,
                autoHideSidebar: false
            },
            mobileUtils: mobile,
            loggingManager: { info() {} },
            messageRenderer: { openSideBrowser: () => { sideBrowserOpened += 1; } },
            elements: {
                appearanceButton: sideAppearance,
                appearanceSidePanel,
                closeAppearancePanel,
                setupModal
            },
            loadCurrentSettingsToModal() {},
            async ensureKnowledgeHub() {
                return { showModal() { knowledgeOpened += 1; } };
            }
        };
        appStub.homeController = new HomeController(appStub);
        appStub.appearanceController = new AppearanceController(appStub);
        appStub.attachNavigationActionListeners = Application.prototype.attachNavigationActionListeners;
        appStub.showSetupModal = Application.prototype.showSetupModal;
        appStub.openDocumentation = Application.prototype.openDocumentation;
        appStub.openKnowledgeHub = Application.prototype.openKnowledgeHub;

        appStub.appearanceController.attachListeners();
        appStub.attachNavigationActionListeners();

        // Opening Appearance from Home narrow bar closes mobile conversation drawer and marks all appearance triggers active
        homeAppearance.dispatch('click');
        assert.equal(appearanceSidePanel.classList.contains('open'), true);
        assert.equal(leftPanel.classList.contains('mobile-open'), false);
        assert.equal(sideAppearance.classList.contains('active'), true);
        assert.equal(homeAppearance.classList.contains('active'), true);
        assert.equal(mobileAppearance.classList.contains('active'), true);

        // Opening Settings from Home narrow bar closes Appearance panel so overlays never stack/collide
        homeSettings.dispatch('click');
        assert.equal(appearanceSidePanel.classList.contains('open'), false);
        assert.equal(setupModal.classList.contains('show'), true);

        // Opening Knowledge Hub from mobile header closes open drawers and opens Knowledge Hub modal
        mobile.openMobileSidebar();
        await appStub.openKnowledgeHub();
        assert.equal(leftPanel.classList.contains('mobile-open'), false);
        assert.equal(knowledgeOpened, 1);

        // Documentation opens in new tab on Home / narrow viewports, and in side browser on wide desktop chat view
        homeDocs.dispatch('click');
        assert.equal(openedTabs.length, 1);
        assert.equal(sideBrowserOpened, 0);

        appStub.homeController.hideHomePage();
        assert.equal(sideBack.style.display, 'flex');
        assert.equal(mobileBack.style.display, 'flex');

        globalThis.window.innerWidth = 1280;
        mobile.checkMobileState();
        sideDocs.dispatch('click');
        assert.equal(sideBrowserOpened, 1);

        // Returning to Home from mobileBackToHomeBtn when connected triggers leave confirmation overlay
        globalThis.window.innerWidth = 390;
        mobile.checkMobileState();
        appStub.state.isConnected = true;
        appStub.state.currentAgent = { id: 'bot1', name: 'Bot', agentType: 'copilot' };
        let leavePromptShown = false;
        appStub.homeController.showLeaveConfirmOverlay = () => { leavePromptShown = true; };
        mobileBack.dispatch('click');
        assert.equal(leavePromptShown, true);

        // Disconnected or website agent returns immediately to Home and hides both backToHome buttons
        appStub.state.isConnected = false;
        mobileBack.dispatch('click');
        assert.equal(homePage.style.display, 'flex');
        assert.equal(sideBack.style.display, 'none');
        assert.equal(mobileBack.style.display, 'none');
    } finally {
        globalThis.window = prevGlobals.window;
        globalThis.document = prevGlobals.document;
        globalThis.localStorage = prevGlobals.localStorage;
        if (prevGlobals.navigator !== undefined) {
            Object.defineProperty(globalThis, 'navigator', {
                value: prevGlobals.navigator,
                configurable: true
            });
        }
    }
});
