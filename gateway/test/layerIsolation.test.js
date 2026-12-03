import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
    getStreamInfo,
    getThoughtTexts,
    getToolCallEvents,
    mergeAgenticSnapshot,
} from '../src/shared/streamingActivity.js';
import { IconLibrary } from '../../src/components/svg-icon-manager/lib/IconLibrary.js';
import { Icons, getAvailableIcons } from '../../src/components/svg-icon-manager/unified-index.js';

test('gateway shared streamingActivity and base IconLibrary maintain strict downward layer isolation', async () => {
    const gatewaySharedSource = await readFile(new URL('../src/shared/streamingActivity.js', import.meta.url), 'utf8');
    const iconLibrarySource = await readFile(new URL('../../src/components/svg-icon-manager/lib/IconLibrary.js', import.meta.url), 'utf8');

    assert.equal(/\b(?:import|export)\b[^'"]*['"]\.\.\//.test(gatewaySharedSource), false);
    assert.equal(/\b(?:import|export)\b[^'"]*['"]\.\.\//.test(iconLibrarySource), false);

    assert.deepEqual(
        getStreamInfo({ entities: [{ type: 'streaminfo', streamType: 'streaming', streamId: 's1', streamSequence: 3, chunkType: 'delta' }] }),
        { streamType: 'streaming', streamId: 's1', streamSequence: 3, chunkType: 'delta' }
    );
    assert.deepEqual(getThoughtTexts({ entities: [{ type: 'thought', text: 'plan step' }, { type: 'thought', text: '   ' }] }), ['plan step']);
    assert.deepEqual(
        getToolCallEvents({ entities: [{ type: 'https://schema.org/toolCall', toolCallId: 't1', toolDisplayName: 'Search', status: 'completed', durationMs: 42 }] }),
        [{ id: 't1', name: 'Search', status: 'completed', durationMs: 42 }]
    );
    assert.equal(mergeAgenticSnapshot('hello', ' world', 'delta'), 'hello world');
    assert.equal(mergeAgenticSnapshot('draft', 'revised answer', 'full'), 'revised answer');

    const isolatedLib = new IconLibrary();
    assert.deepEqual(isolatedLib.getIconNames(), []);
    isolatedLib.seedCollection({ sample: '<svg width="16" height="16" viewBox="0 0 16 16"><path d="M0 0h16v16H0z"/></svg>' }, () => 'core');
    assert.equal(isolatedLib.hasIcon('sample'), true);
    assert.equal(isolatedLib.getIconMetadata('sample')?.category, 'core');

    const seededNames = getAvailableIcons();
    assert.equal(Array.isArray(seededNames) && seededNames.includes('newChat'), true);
    assert.equal(Icons.hasIcon('aiCompanion'), true);
});
