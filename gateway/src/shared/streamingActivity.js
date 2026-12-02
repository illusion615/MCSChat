/**
 * streamingActivity.js — Gateway-local pure streaming activity primitives
 * ---------------------------------------------------------------------------
 * Self-contained ESM module for `gateway/src/d2e/activityReducer.js` so the
 * local D2E Router stays completely decoupled from browser-layer `src/` paths.
 */

/**
 * Extract livestreaming metadata from a Bot Framework / Copilot Studio activity.
 * Metadata may live in either `channelData` or `entities[type="streaminfo"]`.
 * @param {Object} activity
 * @returns {{streamType: string|undefined, streamId: string|undefined, streamSequence: number|undefined, chunkType: string|undefined}}
 */
export function getStreamInfo(activity) {
    const channelData = (activity && activity.channelData) || {};
    if (
        channelData.streamType !== undefined
        || channelData.streamId !== undefined
        || channelData.streamSequence !== undefined
    ) {
        return {
            streamType: channelData.streamType,
            streamId: channelData.streamId,
            streamSequence: channelData.streamSequence,
            chunkType: channelData.chunkType,
        };
    }
    const streamEntity = Array.isArray(activity && activity.entities)
        ? activity.entities.find((entry) => entry && entry.type === 'streaminfo')
        : null;
    if (streamEntity) {
        return {
            streamType: streamEntity.streamType,
            streamId: streamEntity.streamId,
            streamSequence: streamEntity.streamSequence,
            chunkType: streamEntity.chunkType,
        };
    }
    return {
        streamType: undefined,
        streamId: undefined,
        streamSequence: undefined,
        chunkType: undefined,
    };
}

/**
 * Extract non-empty reasoning text segments carried by `/3p` thought entities.
 * @param {Object} activity
 * @returns {string[]}
 */
export function getThoughtTexts(activity) {
    if (!Array.isArray(activity && activity.entities)) return [];
    const results = [];
    for (const entity of activity.entities) {
        if (entity && entity.type === 'thought' && typeof entity.text === 'string' && entity.text.trim()) {
            results.push(entity.text);
        }
    }
    return results;
}

/**
 * Extract structured tool-call lifecycle events from New Agent activities.
 * @param {Object} activity
 * @returns {Array<{id: string|undefined, name: string, status: string, durationMs: number|undefined}>}
 */
export function getToolCallEvents(activity) {
    if (!Array.isArray(activity && activity.entities)) return [];
    const events = [];
    for (const entity of activity.entities) {
        if (!entity || (entity.type !== 'toolCall' && entity.type !== 'https://schema.org/toolCall')) {
            continue;
        }
        events.push({
            id: entity.tool_call_id || entity.toolCallId,
            name: entity.tool_display_name || entity.toolDisplayName || entity.tool_name || entity.toolName || 'Tool',
            status: entity.status || '',
            durationMs: entity.duration_ms || entity.durationMs,
        });
    }
    return events;
}

/**
 * Merge a New Agent `/agenticruntime/3p` answer snapshot or explicit delta.
 * @param {string} current
 * @param {string} incoming
 * @param {string} [chunkType]
 * @returns {string}
 */
export function mergeAgenticSnapshot(current, incoming, chunkType) {
    if (!incoming) return current;
    return chunkType === 'delta' ? `${current}${incoming}` : incoming;
}
