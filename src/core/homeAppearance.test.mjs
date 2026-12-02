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
            const visit = (node) => {
                for (const child of node.children || []) {
                    const matched = tokens.some((tok) => {
                        if (tok.startsWith('.')) return child.classList?.contains(tok.slice(1));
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
