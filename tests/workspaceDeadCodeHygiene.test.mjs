import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');

function collectFiles(dirPath, out = []) {
    for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
        const full = join(dirPath, entry.name);
        if (entry.isDirectory()) {
            collectFiles(full, out);
        } else if (entry.isFile()) {
            out.push(full);
        }
    }
    return out;
}

test('src/ contains zero 0-byte empty shell files and zero retired queue/logger/storage/mockup artifacts', () => {
    const srcDir = resolve(repoRoot, 'src');
    const allSrcFiles = collectFiles(srcDir);
    const zeroByteFiles = allSrcFiles
        .filter((filePath) => statSync(filePath).size === 0)
        .map((filePath) => filePath.slice(repoRoot.length + 1));

    assert.deepEqual(zeroByteFiles, [], 'src/ must not contain 0-byte placeholder files');

    const retiredPaths = [
        'src/components/chat/UnifiedMessageQueue.js',
        'src/core/messageQueue.js',
        'src/core/messageRendererAdapter.js',
        'src/services/loggingManager.js',
        'src/utils/safeLocalStorage.js',
        'src/utils/localStorageGuard.js',
        'src/utils/cssLoader.js',
        'src/utils/performanceMonitor.js',
        'src/ui/splashScreen.js',
        'src/components/citationPreview/CitationPreviewPanel.js',
        'src/components/citationPreview/CitationPreviewPanel.css',
        'src/examples/adaptiveCardUsage.js',
        'src/components/svg-icon-manager/icons/IconHelpers.js',
        'src/ui/messageStyleManager.js',
        'src/ui/iconInitializer.js',
        'src/ui/loggingUIManager.js',
        'src/utils/svgIcons.js',
        'src/styles/modals.css',
        'src/styles/critical.css',
        'src/styles/layout.css',
        'src/styles/components.css',
        'src/components/svg-icon-manager/icons/index.js',
        'src/components/chat/figma mockup'
    ];

    for (const rel of retiredPaths) {
        assert.equal(existsSync(resolve(repoRoot, rel)), false, `Retired artifact ${rel} must not remain under src/`);
    }

    assert.equal(
        existsSync(resolve(repoRoot, 'docs/design-archive/figma-mockup/Unified Chat Component.zip')),
        true,
        'Figma mockup archive bundle must be preserved under docs/design-archive/figma-mockup/'
    );
    assert.equal(
        existsSync(resolve(repoRoot, 'docs/design-archive/figma-mockup/README.md')),
        true,
        'Figma mockup archive README must exist'
    );
});

test('LocalStorageProtection.initialize cleans corrupted entries, malformed scoped JSON, and guards runtime setItem/getItem', async () => {
    const store = new Map([
        ['badObj', '[object Object]'],
        ['badUndef', 'undefined'],
        ['aiCompanion_broken', '{corrupted-json'],
        ['aiCompanion_valid', '{"theme":"dark"}'],
        ['plainStringKey', 'hello']
    ]);

    const prevLocalStorage = globalThis.localStorage;
    const prevWindow = globalThis.window;

    globalThis.localStorage = {
        get length() {
            return store.size;
        },
        key(index) {
            return Array.from(store.keys())[index] ?? null;
        },
        getItem(key) {
            return store.has(key) ? store.get(key) : null;
        },
        setItem(key, value) {
            store.set(key, String(value));
        },
        removeItem(key) {
            store.delete(key);
        }
    };
    globalThis.window = {
        addEventListener() {}
    };

    try {
        const { LocalStorageProtection } = await import('../src/utils/localStorageProtection.js');
        LocalStorageProtection.initialized = false;
        LocalStorageProtection.corruptionKeys.clear();

        LocalStorageProtection.initialize();

        assert.equal(store.has('badObj'), false, '[object Object] must be purged on startup');
        assert.equal(store.has('badUndef'), false, 'literal "undefined" must be purged on startup');
        assert.equal(store.has('aiCompanion_broken'), false, 'malformed JSON in scoped key must be purged on startup');
        assert.equal(store.get('aiCompanion_valid'), '{"theme":"dark"}');
        assert.equal(store.get('plainStringKey'), 'hello');

        // Guarded setItem converts plain objects to JSON instead of "[object Object]"
        globalThis.localStorage.setItem('newConfig', { enabled: true });
        assert.equal(store.get('newConfig'), '{"enabled":true}');

        // Guarded setItem blocks explicit "[object Array]" corruption string
        globalThis.localStorage.setItem('blockedKey', '[object Array]');
        assert.equal(store.has('blockedKey'), false);
    } finally {
        globalThis.localStorage = prevLocalStorage;
        globalThis.window = prevWindow;
    }
});

test('versionRegistry and aboutSection reference only active runtime modules', async () => {
    const { MODULE_VERSIONS } = await import('../src/core/versionRegistry.js');
    for (const retiredModule of ['MessageQueue', 'MessageRendererAdapter', 'CitationPreviewPanel']) {
        assert.equal(
            Object.prototype.hasOwnProperty.call(MODULE_VERSIONS, retiredModule),
            false,
            `MODULE_VERSIONS must not list retired module ${retiredModule}`
        );
    }
    assert.equal(MODULE_VERSIONS.Application, '2.1.0');
    assert.equal(MODULE_VERSIONS.LocalStorageProtection, '1.0.0');
});

test('assets.json and docs/navigation.json align with archived Figma mockup paths and registered batch-30/31 & agent-ux docs', async () => {
    const { readFileSync } = await import('node:fs');
    const assets = JSON.parse(readFileSync(resolve(repoRoot, '.project-data/delivery-board/assets.json'), 'utf8'));
    const nav = JSON.parse(readFileSync(resolve(repoRoot, 'docs/navigation.json'), 'utf8'));

    const navPaths = new Set();
    const collectNav = (nodes) => {
        for (const node of nodes || []) {
            if (node.path) navPaths.add(node.path);
            if (node.children) collectNav(node.children);
        }
    };
    collectNav(nav.nodes);

    for (const expectedDoc of [
        'docs/design-archive/figma-mockup/README.md',
        'docs/design-archive/figma-mockup/Attributions.md',
        'examples/agent-ux/README.md',
        'docs/iterations/batch-30-sample-onboarding/checklist.md',
        'docs/iterations/batch-30-sample-onboarding/design.md',
        'docs/iterations/batch-30-sample-onboarding/requirements.md',
        'docs/iterations/batch-31-harness-examples/checklist.md',
        'docs/iterations/batch-31-harness-examples/design.md',
        'docs/iterations/batch-31-harness-examples/requirements.md'
    ]) {
        assert.equal(navPaths.has(expectedDoc), true, `${expectedDoc} must be registered in docs/navigation.json`);
    }

    for (const compId of ['rich-message-renderer', 'interactive-card-citation-ui']) {
        const comp = assets.components.find((c) => c.id === compId);
        assert.ok(comp, `Component ${compId} must exist in assets.json`);
        assert.equal(comp.doc_paths.includes('docs/design-archive/figma-mockup/README.md'), true);
        assert.equal(comp.doc_paths.includes('docs/design-archive/figma-mockup/Attributions.md'), true);
        assert.equal(
            comp.doc_paths.some((p) => p.includes('src/components/chat/figma mockup')),
            false,
            `${compId} doc_paths must not reference retired src/components/chat/figma mockup path`
        );
    }

    assert.equal(
        assets.documents.some((p) => p.includes('src/components/chat/figma mockup')),
        false,
        'assets.json documents must not reference retired src/components/chat/figma mockup path'
    );

    const rootReadme = readFileSync(resolve(repoRoot, 'README.md'), 'utf8');
    assert.doesNotMatch(
        rootReadme,
        /\]\(examples\/agent-ux\/index\.html\?example=/,
        'README.md relative links must not attach query strings to static file paths'
    );

    const edgePairs = new Set((assets.edges || []).map((e) => `${e.from}->${e.to}`));
    for (const staleEdge of [
        'ai-companion-qa-engine->local-dev-proxies-supervisor',
        'router-turn-lifecycle-core->router-ndjson-evidence-archive',
        'streaming-diagnostics-admin-ui->d2e-router-http-gateway'
    ]) {
        assert.equal(edgePairs.has(staleEdge), false, `Unbacked architecture edge ${staleEdge} must be purged`);
    }
    assert.equal(
        edgePairs.has('d2e-router-http-gateway->router-ndjson-evidence-archive'),
        true,
        'RepoMap-proven edge d2e-router-http-gateway->router-ndjson-evidence-archive must be declared'
    );

    assert.equal(
        existsSync(resolve(repoRoot, 'src/components/chat/ui/MessageRenderer.js')),
        true,
        'src/components/chat/ui/MessageRenderer.js must exist to resolve UnifiedChat.js relative import'
    );
});

