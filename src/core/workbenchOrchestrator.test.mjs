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
