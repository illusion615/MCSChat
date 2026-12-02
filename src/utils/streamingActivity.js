/**
 * streamingActivity.js — shared Copilot Studio / Bot Framework streaming helpers
 * ---------------------------------------------------------------------------
 * Single source of truth for parsing and merging livestreaming activities.
 * Shared by every transport so the logic never drifts between copies:
 *   • DirectLineService      (DirectLine secret transport, WebSocket)
 *   • DirectEngineConnector  (Direct-to-Engine SSE transport)
 *   • examples/directline-streaming-test.html (standalone verification page)
 *
 * All functions are PURE — no state, no DOM — so each transport reuses them
 * without coupling. Behaviour was verified against real Copilot Studio captures
 * (DirectLine: id-less first chunk, cumulative payloads mislabeled "delta",
 * divergent fallback finals on the same streamId).
 */

/**
 * Extract livestreaming metadata from an activity.
 * Per BotFramework WebChat LIVESTREAMING.md, metadata may live in either
 * `channelData` or `entities[type="streaminfo"]` — both are equivalent.
 * `chunkType` ("delta" | "full") declares whether a streaming chunk's text is an
 * incremental fragment or the full text so far.
 * @param {Object} activity
 * @returns {{streamType: string|undefined, streamId: string|undefined, streamSequence: number|undefined, chunkType: string|undefined}}
 */
export function getStreamInfo(activity) {
    const cd = (activity && activity.channelData) || {};
    if (cd.streamType !== undefined || cd.streamId !== undefined || cd.streamSequence !== undefined) {
        return {
            streamType: cd.streamType,
            streamId: cd.streamId,
            streamSequence: cd.streamSequence,
            chunkType: cd.chunkType,
        };
    }
    const e = Array.isArray(activity && activity.entities)
        ? activity.entities.find(x => x && x.type === 'streaminfo')
        : null;
    if (e) {
        return {
            streamType: e.streamType,
            streamId: e.streamId,
            streamSequence: e.streamSequence,
            chunkType: e.chunkType,
        };
    }
    return { streamType: undefined, streamId: undefined, streamSequence: undefined, chunkType: undefined };
}

/**
 * Extract reasoning text carried by New Agent `/3p` activities.
 * Reasoning is independent from livestream metadata and may accompany any
 * activity type, so callers must inspect it before branching on streamType.
 * @param {Object} activity
 * @returns {string[]}
 */
export function getThoughtTexts(activity) {
    if (!Array.isArray(activity && activity.entities)) return [];
    return activity.entities
        .filter(entity => entity && entity.type === 'thought' && typeof entity.text === 'string' && entity.text.trim())
        .map(entity => entity.text);
}

/**
 * Extract structured tool-call lifecycle events from New Agent activities.
 * @param {Object} activity
 * @returns {Array<{id:string|undefined, name:string, status:string, durationMs:number|undefined}>}
 */
export function getToolCallEvents(activity) {
    if (!Array.isArray(activity && activity.entities)) return [];
    return activity.entities
        .filter(entity => entity && (entity.type === 'toolCall' || entity.type === 'https://schema.org/toolCall'))
        .map(entity => ({
            id: entity.tool_call_id || entity.toolCallId,
            name: entity.tool_display_name || entity.toolDisplayName || entity.tool_name || entity.toolName || 'Tool',
            status: entity.status || '',
            durationMs: entity.duration_ms || entity.durationMs,
        }));
}

/**
 * Length of the common leading prefix shared by two strings.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function commonPrefixLength(a, b) {
    const max = Math.min(a.length, b.length);
    let i = 0;
    while (i < max && a.charCodeAt(i) === b.charCodeAt(i)) i++;
    return i;
}

/**
 * Merge an incoming streaming chunk's text into the accumulated answer text.
 *
 * Two real-world encodings must both be supported:
 *   • DELTA      — the chunk carries only the NEW fragment (short).
 *   • CUMULATIVE — the chunk carries the full (often revised) text so far.
 *
 * DirectLine Copilot Studio frequently marks chunks `chunkType:"delta"` while
 * actually sending a revised cumulative payload, so the encoding cannot be
 * trusted blindly. A long incoming chunk that shares a substantial prefix with
 * the current text is treated as the new authoritative full text; otherwise the
 * fragment is appended.
 * @param {string} current  Accumulated text so far.
 * @param {string} incoming New chunk text.
 * @param {string} [chunkType]
 * @returns {string}
 */
export function mergeStreamingText(current, incoming, chunkType) {
    if (!incoming) return current;
    if (!current || incoming === current) return incoming;
    if (incoming.startsWith(current)) return incoming;        // pure cumulative growth
    const overlap = commonPrefixLength(current, incoming);
    if (incoming.length > 80 && current.length > 80 && overlap > 20) return incoming; // revised cumulative
    return current + incoming;                                // true delta / unknown → append
}

/**
 * Reduce a New Agent `/agenticruntime/3p` answer activity.
 * The runtime emits cumulative snapshots that may revise an earlier prefix.
 * Only an explicit delta is appended; every other payload replaces the prior
 * snapshot as the authoritative answer-so-far.
 * @param {string} current
 * @param {string} incoming
 * @param {string} [chunkType]
 * @returns {string}
 */
export function mergeAgenticSnapshot(current, incoming, chunkType) {
    if (!incoming) return current;
    if (chunkType === 'delta') return current + incoming;
    return incoming;
}

/**
 * Merge New Agent thought text into one turn-level reasoning transcript.
 * Thought entities have no stable identifier or sequence and may arrive as a
 * cumulative snapshot, a revised snapshot, an overlapping fragment, or a new
 * fragment. This reducer preserves one readable transcript rather than exposing
 * transport chunks as independent checklist items.
 * @param {string} current
 * @param {string} incoming
 * @returns {string}
 */
export function mergeReasoningText(current, incoming, chunkType) {
    if (typeof incoming !== 'string' || !incoming.trim()) return String(current || '');
    if (chunkType === 'delta') return String(current || '') + incoming;
    if (chunkType === 'replace' || chunkType === 'full') return incoming.trim();
    const previous = String(current || '').trim();
    const next = incoming.trim();
    if (!previous || previous === next) return next;
    if (previous.includes(next)) return previous;
    if (next.includes(previous)) return next;

    const prefix = commonPrefixLength(previous, next);
    const revisionThreshold = Math.min(24, Math.floor(Math.min(previous.length, next.length) * 0.35));
    if (prefix >= Math.max(8, revisionThreshold)) return next;

    const overlapLimit = Math.min(previous.length, next.length);
    for (let overlap = overlapLimit; overlap >= 3; overlap--) {
        if (previous.endsWith(next.slice(0, overlap))) {
            return previous + next.slice(overlap);
        }
    }

    const separator = /\s$/.test(previous) || /^[\s,.;:!?)]/.test(next) ? '' : ' ';
    return previous + separator + next;
}

/**
 * Detect whether a stream's `final` text is a DIVERGENT fallback that would mask
 * an already-streamed answer.
 *
 * Verified scenario: the server streams a substantial answer (e.g. 165 chunks →
 * 949 chars), then concludes the SAME streamId with a short, unrelated fallback
 * message (e.g. "I'm sorry…" / "Escalating…", ~70 chars). Overwriting the bubble
 * with that final would erase the real answer. When this returns true, callers
 * should keep the streamed answer and render the fallback separately.
 * @param {string} streamedText The text accumulated from streaming chunks.
 * @param {string} finalText    The concluding `final` activity text.
 * @returns {boolean}
 */
export function isDivergentFallbackFinal(streamedText, finalText) {
    if (!streamedText || !finalText) return false;
    const overlap = commonPrefixLength(streamedText, finalText);
    return (finalText.length + 100 < streamedText.length) && overlap < 40;
}

/**
 * Bilingual character-to-token proxy (zero external tokenizer dependency):
 * ~1.5 chars/token for CJK characters and ~4.0 chars/token for ASCII/Latin text.
 * @param {string} text
 * @returns {number}
 */
export function estimateBilingualTokens(text) {
    if (typeof text !== 'string' || !text) return 0;
    const cjkMatches = text.match(/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/g);
    const cjk = cjkMatches ? cjkMatches.length : 0;
    const other = Math.max(0, text.length - cjk);
    return cjk / 1.5 + other / 4.0;
}

/**
 * Estimate near-real-time per-turn Copilot Credit consumption from a turn's D2E
 * activity stream, aligned with the empirically backtested M1 (Standard Harness)
 * and M2 (Copilot Harness / Reasoning) formulas:
 *   - M1 (Standard): max(1, 1*classic + 2*gen + 5*tools + 10*graph + 0.13*flows)
 *   - M2 (Harness) : 5*tools + 0.13*hooksFlows + (1.5*tokInNew + 4.5*tokOut)/1000
 *                    + 3.0*loops + 2.0*turns
 *
 * Supports both live D2E `/3p` entity payloads (`entities[type="thought"|"toolCall"]`)
 * and Dataverse/Harness trace events (`ThinkingTrace`, `ToolCallTrace:Completed`,
 * `HookCallTrace:Completed`, `DynamicPlanStepTriggered`, `KnowledgeTraceData`).
 *
 * @param {Object} input
 * @param {string} [input.userText]
 * @param {string} [input.answerText]
 * @param {string} [input.reasoningText]
 * @param {Array<Object>} [input.activities]
 * @param {boolean} [input.isHarness]
 * @param {number} [input.alpha]
 * @param {boolean} [input.isWarm]
 */
export function estimateTurnCredits(input = {}) {
    const userText = typeof input.userText === 'string' ? input.userText : '';
    const answerText = typeof input.answerText === 'string' ? input.answerText : '';
    const reasoningText = typeof input.reasoningText === 'string' ? input.reasoningText : '';
    const activities = Array.isArray(input.activities) ? input.activities : [];
    const alpha = Number.isFinite(input.alpha) && input.alpha > 0 ? input.alpha : 1.0;
    const isWarm = Boolean(input.isWarm);

    let loops = 0;
    let inThinkingBlock = false;
    let sawHarnessSignal = Boolean(input.isHarness);
    let hasAiActivity = false;
    let hooksFlows = 0;
    let genAnswers = 0;
    let graphGroundings = 0;
    let tokToolIn = 0;
    let tokToolOut = 0;
    let tokThinkingFromEvents = 0;

    // Deduplicate tool invocations across started/completed lifecycle frames
    const seenToolIds = new Set();
    let anonymousToolCount = 0;

    for (const act of activities) {
        if (!act || typeof act !== 'object') continue;
        const type = String(act.type || '');
        const name = String(act.name || '');
        const vtype = String(act.valueType || '');
        const val = act.value && typeof act.value === 'object' ? act.value : null;

        // 1. Live D2E `/3p` entities: thought & toolCall
        const thoughts = getThoughtTexts(act);
        if (thoughts.length > 0) {
            sawHarnessSignal = true;
            hasAiActivity = true;
            if (!inThinkingBlock) {
                loops += 1;
                inThinkingBlock = true;
            }
        }
        const entityTools = getToolCallEvents(act);
        if (entityTools.length > 0) {
            sawHarnessSignal = true;
            hasAiActivity = true;
            inThinkingBlock = false;
            for (const tc of entityTools) {
                const key = tc.id ? `id:${tc.id}` : `name:${tc.name}`;
                seenToolIds.add(key);
            }
            if (Array.isArray(act.entities)) {
                for (const ent of act.entities) {
                    if (!ent || (ent.type !== 'toolCall' && ent.type !== 'https://schema.org/toolCall')) continue;
                    if (ent.filledParameters || ent.arguments || ent.input) {
                        tokToolIn += estimateBilingualTokens(JSON.stringify(ent.filledParameters || ent.arguments || ent.input));
                    }
                    if (ent.result || ent.output) {
                        tokToolOut += estimateBilingualTokens(JSON.stringify(ent.result || ent.output));
                    }
                }
            }
        }

        // 2. Copilot Harness & Standard Harness trace/event activities
        if (type === 'event' && name === 'ThinkingTrace') {
            sawHarnessSignal = true;
            hasAiActivity = true;
            if (!inThinkingBlock) {
                loops += 1;
                inThinkingBlock = true;
            }
            if (val && typeof val.thinkingText === 'string') {
                tokThinkingFromEvents += estimateBilingualTokens(val.thinkingText);
            }
        } else if (type === 'event' && name === 'ToolCallTrace:Started') {
            sawHarnessSignal = true;
            hasAiActivity = true;
            inThinkingBlock = false;
            if (val && val.toolCallId) seenToolIds.add(`id:${val.toolCallId}`);
            if (val && val.filledParameters) {
                tokToolIn += estimateBilingualTokens(JSON.stringify(val.filledParameters));
            }
        } else if (type === 'event' && (name === 'ToolCallTrace:Completed' || name === 'ToolCallTrace')) {
            sawHarnessSignal = true;
            hasAiActivity = true;
            inThinkingBlock = false;
            if (val && val.toolCallId) seenToolIds.add(`id:${val.toolCallId}`);
            else if (name === 'ToolCallTrace:Completed') anonymousToolCount += 1;
            if (val && val.result !== undefined) {
                tokToolOut += estimateBilingualTokens(JSON.stringify(val.result));
            }
        } else if (type === 'event' && name === 'HookCallTrace:Completed') {
            sawHarnessSignal = true;
            hooksFlows += 1;
            if (val && val.output !== undefined) {
                tokToolOut += estimateBilingualTokens(JSON.stringify(val.output));
            }
        } else if (vtype === 'DynamicPlanStepTriggered') {
            hasAiActivity = true;
            inThinkingBlock = false;
            const taskId = String((val && val.taskDialogId) || name || '');
            if (/workflow|flow/i.test(taskId)) hooksFlows += 1;
            else anonymousToolCount += 1;
        } else if (vtype === 'KnowledgeTraceData') {
            hasAiActivity = true;
            inThinkingBlock = false;
            const rawStr = JSON.stringify(val || {}).toLowerCase();
            if (rawStr.includes('tenantgraphgrounding') || rawStr.includes('graphgrounding')) {
                graphGroundings += 1;
            } else {
                genAnswers += 1;
            }
        } else if (type === 'message' && act.text) {
            inThinkingBlock = false;
            // Classic / Standard streaming informative steps with no explicit trace indicate generative answer
            const s = getStreamInfo(act);
            if (!sawHarnessSignal && (s.streamType === 'streaming' || s.streamType === 'final') && !hasAiActivity) {
                genAnswers = Math.max(genAnswers, 1);
            }
        }
    }

    const tools = seenToolIds.size + anonymousToolCount;
    const tokInNew = estimateBilingualTokens(userText) + tokToolOut;
    const tokThinking = reasoningText ? estimateBilingualTokens(reasoningText) : tokThinkingFromEvents;
    const tokOut = tokThinking + tokToolIn + estimateBilingualTokens(answerText);
    const hasHarness = sawHarnessSignal || loops > 0 || tokThinking > 0;

    let rawCredits;
    let mode;
    if (hasHarness) {
        mode = 'M2-Harness';
        rawCredits =
            tools * 5.0
            + hooksFlows * 0.13
            + (tokInNew * 1.5 + tokOut * 4.5) / 1000.0
            + loops * 3.0
            + 2.0;
    } else {
        mode = 'M1-Standard';
        const classic = answerText && !hasAiActivity && genAnswers === 0 ? 1 : 0;
        rawCredits = Math.max(
            1.0,
            classic * 1.0 + genAnswers * 2.0 + tools * 5.0 + graphGroundings * 10.0 + hooksFlows * 0.13
        );
    }

    const estimatedCredits = Math.round(rawCredits * alpha * 100) / 100;
    const band = isWarm ? 0.35 : 0.5;
    const rangeLow = Math.max(0.1, Math.round(estimatedCredits * (1 - band) * 100) / 100);
    const rangeHigh = Math.round(estimatedCredits * (1 + band) * 100) / 100;
    const visibleTokens = Math.round(tokInNew + tokOut);

    const breakdownText =
        `本轮近实时 Credit 预估 (${mode}): ~${estimatedCredits.toFixed(1)} Cr `
        + `(参考区间 ${rangeLow.toFixed(1)}–${rangeHigh.toFixed(1)} Cr) · `
        + `${loops} loops · ${tools} tools · ${visibleTokens} vis tokens`
        + (hooksFlows > 0 ? ` · ${hooksFlows} flows/hooks` : '')
        + ` · 权威账单次日以 PPAC 为准`;

    return {
        mode,
        rawCredits: Math.round(rawCredits * 100) / 100,
        estimatedCredits,
        rangeLow,
        rangeHigh,
        loops,
        tools,
        hooksFlows,
        visibleTokens,
        breakdownText,
    };
}
