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
    const e = Array.isArray(activity && activity.entities)
        ? activity.entities.find(x => x && x.type === 'streaminfo')
        : null;
    if (
        cd.streamType !== undefined
        || cd.streamId !== undefined
        || cd.streamSequence !== undefined
        || cd.chunkType !== undefined
        || e
    ) {
        return {
            streamType: cd.streamType !== undefined ? cd.streamType : (e ? e.streamType : undefined),
            streamId: cd.streamId !== undefined ? cd.streamId : (e ? e.streamId : undefined),
            streamSequence: cd.streamSequence !== undefined ? cd.streamSequence : (e ? e.streamSequence : undefined),
            chunkType: cd.chunkType !== undefined ? cd.chunkType : (e ? e.chunkType : undefined),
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
    let sawExplicitTrace = false;
    let sawGenerativeStream = false;
    let informativeStepCount = 0;
    const informativeStages = new Set();
    let streamingChunkCount = 0;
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
        const s = getStreamInfo(act);
        const actText = typeof act.text === 'string' ? act.text.trim() : '';

        // 1. Live D2E `/3p` entities: thought & toolCall
        const thoughts = getThoughtTexts(act);
        if (thoughts.length > 0) {
            sawHarnessSignal = true;
            sawExplicitTrace = true;
            hasAiActivity = true;
            if (!inThinkingBlock) {
                loops += 1;
                inThinkingBlock = true;
            }
        }
        const entityTools = getToolCallEvents(act);
        if (entityTools.length > 0) {
            sawHarnessSignal = true;
            sawExplicitTrace = true;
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

        // 2. Livestreaming progress (`informative`) and chunk (`streaming`/`final`) signals
        // Classic D2E (`dataverse-backed`) emits `type="typing"` with `streamType="informative"`
        // (which drives the UI's `Worked for Xs` panel) and `streamType="streaming"` chunks,
        // while the terminal `message` may omit `streamType="final"`.
        if (s.streamType === 'informative') {
            sawGenerativeStream = true;
            informativeStepCount += 1;
            if (actText) informativeStages.add(actText.toLowerCase());
        } else if (
            s.streamType === 'streaming'
            || (s.streamType !== 'final' && (s.streamSequence !== undefined || (type === 'typing' && actText.length > 0)))
        ) {
            sawGenerativeStream = true;
            streamingChunkCount += 1;
        } else if (s.streamType === 'final') {
            sawGenerativeStream = true;
        }

        // 3. Copilot Harness & Standard Harness trace/event activities
        if (type === 'event' && name === 'ThinkingTrace') {
            sawHarnessSignal = true;
            sawExplicitTrace = true;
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
            sawExplicitTrace = true;
            hasAiActivity = true;
            inThinkingBlock = false;
            if (val && val.toolCallId) seenToolIds.add(`id:${val.toolCallId}`);
            if (val && val.filledParameters) {
                tokToolIn += estimateBilingualTokens(JSON.stringify(val.filledParameters));
            }
        } else if (type === 'event' && (name === 'ToolCallTrace:Completed' || name === 'ToolCallTrace')) {
            sawHarnessSignal = true;
            sawExplicitTrace = true;
            hasAiActivity = true;
            inThinkingBlock = false;
            if (val && val.toolCallId) seenToolIds.add(`id:${val.toolCallId}`);
            else if (name === 'ToolCallTrace:Completed') anonymousToolCount += 1;
            if (val && val.result !== undefined) {
                tokToolOut += estimateBilingualTokens(JSON.stringify(val.result));
            }
        } else if (type === 'event' && name === 'HookCallTrace:Completed') {
            sawHarnessSignal = true;
            sawExplicitTrace = true;
            hooksFlows += 1;
            if (val && val.output !== undefined) {
                tokToolOut += estimateBilingualTokens(JSON.stringify(val.output));
            }
        } else if (vtype === 'DynamicPlanStepTriggered' || name === 'DynamicPlanStepTriggered') {
            sawExplicitTrace = true;
            hasAiActivity = true;
            inThinkingBlock = false;
            const taskId = String((val && val.taskDialogId) || name || '');
            if (/workflow|flow/i.test(taskId)) hooksFlows += 1;
            else anonymousToolCount += 1;
        } else if (vtype === 'KnowledgeTraceData' || name === 'KnowledgeTraceData') {
            sawExplicitTrace = true;
            hasAiActivity = true;
            inThinkingBlock = false;
            const rawStr = JSON.stringify(val || {}).toLowerCase();
            if (rawStr.includes('tenantgraphgrounding') || rawStr.includes('graphgrounding')) {
                graphGroundings += 1;
            } else {
                genAnswers += 1;
            }
        } else if (type === 'message' && actText.length > 0) {
            inThinkingBlock = false;
        }
    }

    // In Standard/Classic mode, any `informative` progress stage or `streaming` chunk
    // indicates generative orchestration/knowledge synthesis rather than a 1.0 Cr static Classic reply.
    if (!sawHarnessSignal && sawGenerativeStream && genAnswers === 0 && graphGroundings === 0) {
        genAnswers = 1;
        hasAiActivity = true;
    }

    const tools = seenToolIds.size + anonymousToolCount;
    const tokUser = estimateBilingualTokens(userText);
    const tokAnswer = estimateBilingualTokens(answerText);
    const tokInNew = tokUser + tokToolOut;
    const tokThinking = reasoningText ? estimateBilingualTokens(reasoningText) : tokThinkingFromEvents;
    const tokOut = tokThinking + tokToolIn + tokAnswer;
    const hasHarness = sawHarnessSignal || loops > 0 || tokThinking > 0;

    let rawCredits;
    let mode;
    let classic = 0;
    let floorApplied = false;
    const rawComponents = [];

    if (hasHarness) {
        mode = 'M2-Harness';
        const cTools = tools * 5.0;
        const cHooks = hooksFlows * 0.13;
        const cTokens = (tokInNew * 1.5 + tokOut * 4.5) / 1000.0;
        const cLoops = loops * 3.0;
        const cBase = 2.0;
        rawCredits = cTools + cHooks + cTokens + cLoops + cBase;
        rawComponents.push(
            {
                id: 'tools',
                label: '工具调用 (Tools)',
                latexSymbol: '5 \\cdot N_{\\text{tool}}',
                quantity: `${tools} 次`,
                unitRate: '5.00 Cr / 次',
                credits: cTools,
                color: '#2563eb',
            },
            {
                id: 'loops',
                label: '推理循环 (Reasoning Loops)',
                latexSymbol: '3 \\cdot N_{\\text{loop}}',
                quantity: `${loops} 轮`,
                unitRate: '3.00 Cr / 轮',
                credits: cLoops,
                color: '#7c3aed',
            },
            {
                id: 'base',
                label: '基础轮次开销 (Base Turn)',
                latexSymbol: '2 \\cdot N_{\\text{turn}}',
                quantity: '1 轮',
                unitRate: '2.00 Cr / 轮',
                credits: cBase,
                color: '#0891b2',
            },
            {
                id: 'tokens',
                label: '可见 Token 计费 (Visible Tokens)',
                latexSymbol: '\\frac{1.5\\,T_{\\text{in}} + 4.5\\,T_{\\text{out}}}{1000}',
                quantity: `${Math.round(tokInNew)} in / ${Math.round(tokOut)} out`,
                unitRate: '1.5 / 4.5 Cr / 1k tok',
                credits: cTokens,
                color: '#16a34a',
            },
            {
                id: 'hooks',
                label: 'Hook / Flow 执行',
                latexSymbol: '0.13 \\cdot N_{\\text{hook}}',
                quantity: `${hooksFlows} 次`,
                unitRate: '0.13 Cr / 次',
                credits: cHooks,
                color: '#d97706',
            }
        );
    } else {
        mode = 'M1-Standard';
        classic = answerText && !hasAiActivity && genAnswers === 0 ? 1 : 0;
        const cClassic = classic * 1.0;
        const cGen = genAnswers * 2.0;
        const cTools = tools * 5.0;
        const cGraph = graphGroundings * 10.0;
        const cFlows = hooksFlows * 0.13;
        const sumBeforeFloor = cClassic + cGen + cTools + cGraph + cFlows;
        floorApplied = sumBeforeFloor < 1.0;
        rawCredits = Math.max(1.0, sumBeforeFloor);
        rawComponents.push(
            {
                id: 'graph',
                label: 'Tenant Graph Grounding',
                latexSymbol: '10 \\cdot N_{\\text{graph}}',
                quantity: `${graphGroundings} 次`,
                unitRate: '10.00 Cr / 次',
                credits: cGraph,
                color: '#9333ea',
            },
            {
                id: 'tools',
                label: 'Agent 工具动作 (Actions)',
                latexSymbol: '5 \\cdot N_{\\text{tool}}',
                quantity: `${tools} 次`,
                unitRate: '5.00 Cr / 次',
                credits: cTools,
                color: '#2563eb',
            },
            {
                id: 'gen',
                label: '生成式回答 (Generative)',
                latexSymbol: '2 \\cdot N_{\\text{gen}}',
                quantity: `${genAnswers} 次`,
                unitRate: '2.00 Cr / 次',
                credits: cGen,
                color: '#0891b2',
            },
            {
                id: 'classic',
                label: '经典应答 (Classic)',
                latexSymbol: '1 \\cdot N_{\\text{classic}}',
                quantity: `${classic} 次`,
                unitRate: '1.00 Cr / 次',
                credits: cClassic,
                color: '#16a34a',
            },
            {
                id: 'flows',
                label: 'Agent Flow 执行',
                latexSymbol: '0.13 \\cdot N_{\\text{flow}}',
                quantity: `${hooksFlows} 次`,
                unitRate: '0.13 Cr / 次',
                credits: cFlows,
                color: '#d97706',
            }
        );
        if (floorApplied) {
            rawComponents.push({
                id: 'floor',
                label: '最低计费保底 (Min Floor)',
                latexSymbol: '\\max(1, \\cdot)',
                quantity: '保底补差',
                unitRate: '≥ 1.00 Cr',
                credits: Math.max(0, 1.0 - sumBeforeFloor),
                color: '#64748b',
            });
        }
    }

    const denominator = rawCredits > 0 ? rawCredits : 1;
    const components = rawComponents.map((item) => {
        const scaled = Math.round(item.credits * alpha * 1000) / 1000;
        const sharePct = Math.round((item.credits / denominator) * 1000) / 10;
        return {
            ...item,
            rawCredits: Math.round(item.credits * 1000) / 1000,
            credits: scaled,
            sharePct,
        };
    });

    const estimatedCredits = Math.round(rawCredits * alpha * 100) / 100;
    const band = isWarm ? 0.35 : 0.5;
    const rangeLow = Math.max(0.1, Math.round(estimatedCredits * (1 - band) * 100) / 100);
    const rangeHigh = Math.round(estimatedCredits * (1 + band) * 100) / 100;
    const visibleTokens = Math.round(tokInNew + tokOut);
    const informativeSteps = informativeStages.size || informativeStepCount;
    const streamingChunks = streamingChunkCount;
    const traceStripped = !hasHarness && !sawExplicitTrace && (sawGenerativeStream || Boolean(answerText.trim()));

    const breakdownText = traceStripped
        ? `本轮近实时 Credit 预估 (${mode} · 客户端可观测下界): ≥ ~${estimatedCredits.toFixed(1)} Cr `
            + `(Classic D2E 实时流仅透出 ${informativeSteps} 个进度帧 / ${streamingChunks} 个流式分片，未透出后端 Action/Flow/Graph Trace；若含工具/检索/Flow 实际账单通常约 7–20+ Cr) · `
            + `${visibleTokens} vis tokens · 点击查看详情`
        : `本轮近实时 Credit 预估 (${mode}): ~${estimatedCredits.toFixed(1)} Cr `
            + `(参考区间 ${rangeLow.toFixed(1)}–${rangeHigh.toFixed(1)} Cr) · `
            + `${loops} loops · ${tools} tools · ${visibleTokens} vis tokens`
            + (hooksFlows > 0 ? ` · ${hooksFlows} flows/hooks` : '')
            + ` · 点击查看公式与占比详情`;

    return {
        mode,
        rawCredits: Math.round(rawCredits * 100) / 100,
        estimatedCredits,
        rangeLow,
        rangeHigh,
        alpha,
        isWarm,
        bandPct: Math.round(band * 100),
        floorApplied,
        traceStripped,
        sawExplicitTrace,
        sawGenerativeStream,
        informativeSteps,
        streamingChunks,
        loops,
        tools,
        hooksFlows,
        classic,
        genAnswers,
        graphGroundings,
        visibleTokens,
        tokens: {
            inNew: Math.round(tokInNew),
            out: Math.round(tokOut),
            user: Math.round(tokUser),
            toolOut: Math.round(tokToolOut),
            thinking: Math.round(tokThinking),
            toolIn: Math.round(tokToolIn),
            answer: Math.round(tokAnswer),
        },
        components,
        breakdownText,
    };
}

/**
 * Build a Markdown + LaTeX explanation for a turn's Credit estimate.
 * Intended for interactive inspection popovers with KaTeX + Markdown rendering.
 *
 * @param {ReturnType<typeof estimateTurnCredits>} est
 * @returns {string}
 */
export function buildCreditExplanationMarkdown(est) {
    if (!est || !Number.isFinite(est.estimatedCredits)) {
        return '暂无本轮 Credit 预估数据。';
    }

    const comps = Array.isArray(est.components) ? est.components : [];
    const t = est.tokens || { inNew: 0, out: 0, user: 0, toolOut: 0, thinking: 0, toolIn: 0, answer: 0 };
    const alpha = Number.isFinite(est.alpha) ? est.alpha : 1.0;
    const alphaNote = Math.abs(alpha - 1.0) > 1e-6 ? ` × 校准系数 $\\tilde{\\alpha} = ${alpha.toFixed(3)}$` : '';

    const formulaBlock = est.mode === 'M2-Harness'
        ? [
            '$$',
            '\\begin{aligned}',
            '\\widehat{C}_{\\text{M2}} &= 5\\,N_{\\text{tool}} + 0.13\\,N_{\\text{hook}} + \\frac{1.5\\,T_{\\text{in}} + 4.5\\,T_{\\text{out}}}{1000} + 3\\,N_{\\text{loop}} + 2\\,N_{\\text{turn}} \\\\',
            `&= 5 \\times ${est.tools} + 0.13 \\times ${est.hooksFlows} + \\frac{1.5 \\times ${t.inNew} + 4.5 \\times ${t.out}}{1000} + 3 \\times ${est.loops} + 2 \\times 1 \\\\`,
            `&= ${est.rawCredits.toFixed(2)}\\text{ Cr}` + (Math.abs(alpha - 1.0) > 1e-6 ? ` \\xrightarrow{\\times\\,${alpha.toFixed(3)}} ${est.estimatedCredits.toFixed(2)}\\text{ Cr}` : ''),
            '\\end{aligned}',
            '$$',
        ].join('\n')
        : [
            '$$',
            '\\begin{aligned}',
            '\\widehat{C}_{\\text{M1}} &= \\max\\!\\left(1,\\; 1\\,N_{\\text{classic}} + 2\\,N_{\\text{gen}} + 5\\,N_{\\text{tool}} + 10\\,N_{\\text{graph}} + 0.13\\,N_{\\text{flow}}\\right) \\\\',
            `&= \\max\\!\\left(1,\\; 1 \\times ${est.classic || 0} + 2 \\times ${est.genAnswers || 0} + 5 \\times ${est.tools} + 10 \\times ${est.graphGroundings || 0} + 0.13 \\times ${est.hooksFlows}\\right) \\\\`,
            `&= ${est.rawCredits.toFixed(2)}\\text{ Cr}` + (Math.abs(alpha - 1.0) > 1e-6 ? ` \\xrightarrow{\\times\\,${alpha.toFixed(3)}} ${est.estimatedCredits.toFixed(2)}\\text{ Cr}` : ''),
            '\\end{aligned}',
            '$$',
        ].join('\n');

    const tableRows = comps.map((c) => {
        const pct = `${c.sharePct.toFixed(1)}%`;
        const val = `${c.credits.toFixed(2)} Cr`;
        return `| ${c.label} | $${c.latexSymbol}$ | ${c.quantity} | ${c.unitRate} | **${val}** | **${pct}** |`;
    });

    const tokenSection = est.mode === 'M2-Harness'
        ? [
            '### 可见 Token 估算明细',
            '',
            '双语 Token 近似公式：$T \\approx \\dfrac{N_{\\text{CJK}}}{1.5} + \\dfrac{N_{\\text{other}}}{4.0}$',
            '',
            `- **输入侧 $T_{\\text{in}} = ${t.inNew}$ tok**：用户提问 \`${t.user}\` + 工具返回结果 \`${t.toolOut}\``,
            `- **输出侧 $T_{\\text{out}} = ${t.out}$ tok**：推理思维链 \`${t.thinking}\` + 工具入参 \`${t.toolIn}\` + 最终回答 \`${t.answer}\``,
        ].join('\n')
        : [
            '### 观测到的流式信号与协议边界（为什么低于 ~15–20 Cr？）',
            '',
            `- **当前计费模式**：未检测到 Copilot Harness 推理事件（\`ThinkingTrace\` / \`thought\`），自动采用 **Standard Harness 费率卡 (\`M1-Standard\`)**。`,
            `- **本轮实时 SSE 可见帧**：进度阶段帧 \`streamType="informative"\` **\`${est.informativeSteps || 0}\` 个**（驱动页面 \`✓ Worked for Xs\`）、流式分片 \`streamType="streaming"\` **\`${est.streamingChunks || 0}\` 帧**、服务端编排 Trace 事件 **\`${est.sawExplicitTrace ? '已捕获' : '0 帧（Classic D2E 未透出）'}\`**。`,
            `- **可见文本折算**：约 \`${est.visibleTokens}\` tokens（输入 \`${t.inNew}\` / 输出 \`${t.out}\`），在 \`M1-Standard\` 中作为参考信息，不重复叠加 Token 计费。`,
            ...(est.traceStripped
                ? [
                    '',
                    '> **⚠️ 客户端可观测下界说明（Classic D2E vs. New Copilot / Dataverse `~15–20 Cr`）**：',
                    '> 1. **为何不再是 `1.00 Cr`**：本轮包含 `informative` 工作进度帧或 `streaming` 流式回答分片，已识别为 **生成式回答（`2.00 Cr`）**，不再误判为静态经典应答（`1.00 Cr`）。',
                    '> 2. **为何仍低于 `~15–20 Cr`（协议裁剪边界）**：Classic Agent 走 `/copilotstudio/dataverse-backed/...` 实时 SSE 时，**服务端不向客户端透出 `DynamicPlanStepTriggered`（工具动作 `5.00 Cr/次`、Agent Flow `0.13 Cr/步`）与 `KnowledgeTraceData`（Tenant Graph 接地 `10.00 Cr/次`）等内部编排 Trace**。因此前端只能给出**可观测下界 `≥ ~2.00 Cr`**；若后台在十余秒 `Worked` 期间实际执行了 Agent Flow + 知识库/Graph 检索，Dataverse `conversationtranscript` 事后落盘或 PPAC 账单通常为 $2 + 5 + 10 + 0.13\\times N \\approx 17\\text{–}20\\text{ Cr}$。',
                    '> 3. **对比 New Copilot (`/3p`, `M2-Harness`)**：New Copilot 走 `/agenticruntime/3p` 协议，在实时 SSE 中直接下发 `thought`（`3.00 Cr/轮`）与 `toolCall`（`5.00 Cr/次`）实体及基础轮次（`2.00 Cr`），因此单轮实时预估可直接显示 `~10–20 Cr`。',
                ]
                : []),
        ].join('\n');

    const headlineBlock = est.traceStripped
        ? `> **预估结果（客户端可观测下界）**：**\`≥ ~${est.estimatedCredits.toFixed(2)} Cr\`**（当前仅凭实时 SSE 可见帧计入生成式回答下界；若后台含隐藏 Action / Flow / Graph 检索，实际账单通常约 **\`7.00 – 20.00+ Cr\`**）`
        : `> **预估结果**：**\`~${est.estimatedCredits.toFixed(2)} Cr\`**（${est.isWarm ? '历史校准暖态 ±35%' : '冷启动 ±50%'}参考区间：**\`${est.rangeLow.toFixed(2)} – ${est.rangeHigh.toFixed(2)} Cr\`**）`;

    return [
        `### 计算模型与本轮代入（\`${est.mode}\`${est.traceStripped ? ' · 可观测下界' : ''}${alphaNote}）`,
        '',
        formulaBlock,
        '',
        headlineBlock,
        '',
        '### 各要素 Credit 预估构成与占比',
        '',
        '| 计费要素 | 公式项 | 本轮观测值 | 参考单价 | 预估 Credit | 占比 |',
        '|---|---|---|---|---:|---:|',
        ...tableRows,
        '',
        tokenSection,
        '',
        '### 财务核销边界说明',
        '',
        '- Direct-to-Engine (D2E) 流式响应**不直接返回**服务端计费 Token 或官方扣费 Credit；本弹窗基于本轮实时 SSE 事件与 79 组生产切片回测模型实时估算（与 Copilot Studio Preview 右下角提示类似）。',
        '- 隐式系统提示词与未透出的缓存命中无法从客户端完全观测，**正式结算与部门分账请以次日 PPAC `BillingDetailsPerEnvironment` / `FeatureDetailsPerResource` 权威账单为准**。',
    ].join('\n');
}

/**
 * Aggregate per-turn Credit estimates across a single conversation into a
 * session-level summary with component totals and shares.
 *
 * @param {Array<{ turnId?: string|number, question?: string, estimate: ReturnType<typeof estimateTurnCredits> }>} turnEntries
 */
export function summarizeConversationCredits(turnEntries = []) {
    const valid = (Array.isArray(turnEntries) ? turnEntries : []).filter(
        (entry) => entry && entry.estimate && Number.isFinite(entry.estimate.estimatedCredits)
    );

    let totalCredits = 0;
    let totalRangeLow = 0;
    let totalRangeHigh = 0;
    let totalTools = 0;
    let totalLoops = 0;
    let totalHooksFlows = 0;
    let totalVisibleTokens = 0;
    const modes = new Set();
    const compMap = new Map();

    for (const entry of valid) {
        const est = entry.estimate;
        totalCredits += est.estimatedCredits;
        totalRangeLow += Number.isFinite(est.rangeLow) ? est.rangeLow : est.estimatedCredits * 0.5;
        totalRangeHigh += Number.isFinite(est.rangeHigh) ? est.rangeHigh : est.estimatedCredits * 1.5;
        totalTools += est.tools || 0;
        totalLoops += est.loops || 0;
        totalHooksFlows += est.hooksFlows || 0;
        totalVisibleTokens += est.visibleTokens || 0;
        if (est.mode) modes.add(est.mode);

        for (const c of Array.isArray(est.components) ? est.components : []) {
            const key = c.id || c.label;
            const prev = compMap.get(key) || {
                id: c.id || key,
                label: c.label || key,
                latexSymbol: c.latexSymbol || '',
                color: c.color || '#2563eb',
                credits: 0,
            };
            prev.credits += Number(c.credits || 0);
            compMap.set(key, prev);
        }
    }

    const roundedTotal = Math.round(totalCredits * 100) / 100;
    const denominator = totalCredits > 0 ? totalCredits : 1;
    const components = Array.from(compMap.values())
        .map((c) => ({
            ...c,
            credits: Math.round(c.credits * 1000) / 1000,
            sharePct: totalCredits > 0 ? Math.round((c.credits / denominator) * 1000) / 10 : 0,
        }))
        .sort((a, b) => b.credits - a.credits);

    const modeLabel = modes.size === 0
        ? 'No Turns'
        : modes.size === 1
            ? Array.from(modes)[0]
            : 'Mixed (M1+M2)';
    const hasTraceStripped = valid.some((entry) => Boolean(entry.estimate.traceStripped));

    return {
        turnCount: valid.length,
        mode: modeLabel,
        hasTraceStripped,
        estimatedCredits: roundedTotal,
        rangeLow: Math.round(totalRangeLow * 100) / 100,
        rangeHigh: Math.round(totalRangeHigh * 100) / 100,
        bandPct: roundedTotal > 0
            ? Math.round(((totalRangeHigh - roundedTotal) / roundedTotal) * 100)
            : 50,
        tools: totalTools,
        loops: totalLoops,
        hooksFlows: totalHooksFlows,
        visibleTokens: Math.round(totalVisibleTokens),
        components,
        turns: valid.map((entry, idx) => ({
            index: idx + 1,
            question: entry.question ? String(entry.question) : '(开场/卡片交互)',
            estimate: entry.estimate,
            sharePct: totalCredits > 0
                ? Math.round((entry.estimate.estimatedCredits / totalCredits) * 1000) / 10
                : 0,
        })),
    };
}

/**
 * Build a Markdown + LaTeX explanation for a conversation's cumulative Credit estimate.
 *
 * @param {ReturnType<typeof summarizeConversationCredits>} summary
 * @param {{ conversationId?: string|null, userLabel?: string }} [meta]
 * @returns {string}
 */
export function buildConversationCreditExplanationMarkdown(summary, meta = {}) {
    if (!summary || !summary.turnCount) {
        return [
            '### 本次 Conversation 累计 Credit 预估',
            '',
            '当前会话尚未产生带 Credit 预估的回复轮次。发送消息后，页面会自动将每轮 `Est.` 累加到 Header 总计中，并可在此查看各要素与逐轮占比明细。',
        ].join('\n');
    }

    const escCell = (text) => String(text || '')
        .replace(/\|/g, '\\|')
        .replace(/\r?\n/g, ' ')
        .trim();
    const truncate = (text, max = 36) => {
        const clean = escCell(text);
        return clean.length > max ? `${clean.slice(0, max)}…` : clean;
    };

    const sumTerms = summary.turns.length <= 8
        ? summary.turns.map((t) => t.estimate.estimatedCredits.toFixed(2)).join(' + ')
        : `${summary.turns.slice(0, 4).map((t) => t.estimate.estimatedCredits.toFixed(2)).join(' + ')} + \\cdots + ${summary.turns[summary.turns.length - 1].estimate.estimatedCredits.toFixed(2)}`;

    const formulaBlock = [
        '$$',
        '\\begin{aligned}',
        `\\widehat{C}_{\\text{conv}} &= \\sum_{i=1}^{${summary.turnCount}} \\widehat{C}_{i} \\\\`,
        `&= ${sumTerms} \\\\`,
        `&= ${summary.estimatedCredits.toFixed(2)}\\text{ Cr}`,
        '\\end{aligned}',
        '$$',
    ].join('\n');

    const compRows = summary.components.map(
        (c) => `| ${c.label} | **${c.credits.toFixed(2)} Cr** | **${c.sharePct.toFixed(1)}%** |`
    );

    const turnRows = summary.turns.map((t) => {
        const e = t.estimate;
        const turnCrLabel = e.traceStripped
            ? `**≥ ${e.estimatedCredits.toFixed(2)} Cr** (下界)`
            : `**${e.estimatedCredits.toFixed(2)} Cr**`;
        return `| #${t.index} | ${truncate(t.question)} | \`${e.mode}\` | ${e.tools} / ${e.loops} / ${e.visibleTokens} | ${turnCrLabel} | ${t.sharePct.toFixed(1)}% |`;
    });

    const contextLine = [
        meta.userLabel ? `当前用户：**\`${escCell(meta.userLabel)}\`**` : null,
        meta.conversationId ? `会话 ID：**\`${escCell(meta.conversationId)}\`**` : null,
        `累计轮次：**${summary.turnCount} 轮**`,
    ].filter(Boolean).join(' · ');

    const convHeadline = summary.hasTraceStripped
        ? `> **会话预估总计（含 Classic 可观测下界）**：**\`≥ ~${summary.estimatedCredits.toFixed(2)} Cr\`**（Classic D2E 不透出服务端 Action/Flow/Graph 编排 Trace，当前仅汇总客户端可见下界 · 累计 \`${summary.tools}\` tools / \`${summary.loops}\` loops / \`${summary.visibleTokens}\` vis tokens）`
        : `> **会话预估总计**：**\`~${summary.estimatedCredits.toFixed(2)} Cr\`**（参考区间：**\`${summary.rangeLow.toFixed(2)} – ${summary.rangeHigh.toFixed(2)} Cr\`** · 累计 \`${summary.tools}\` tools / \`${summary.loops}\` loops / \`${summary.visibleTokens}\` vis tokens）`;

    return [
        '### 本次 Conversation 累计 Credit 预估公式',
        '',
        contextLine,
        '',
        formulaBlock,
        '',
        convHeadline,
        '',
        '### 各计费要素累计占比',
        '',
        '| 计费要素 | 累计预估 Credit | 占本会话比例 |',
        '|---|---:|---:|',
        ...compRows,
        '',
        '### 逐轮花销明细',
        '',
        '| 轮次 | 提问摘要 | 模型 | Tools / Loops / Tok | 单轮预估 | 占比 |',
        '|---:|---|---|---|---:|---:|',
        ...turnRows,
        '',
        '### 核销口径提示',
        '',
        '- 本会话总计严格等于当前会话内各轮气泡底部 `Est.` 预估值之和；点击 **+ New conversation** 或切换 Agent 后自动归零。',
        ...(summary.hasTraceStripped
            ? ['- **Classic D2E 下界提示**：`M1-Standard` 轮次在 Classic D2E 实时流中不透出后台 `Agent Flow` / `Action` / `Graph Grounding` Trace 事件，因此表中 `≥ 2.00 Cr` 为客户端可观测下界（若后台执行了工具或图谱检索，Dataverse `conversationtranscript` / PPAC 实际结算通常为 `~7–20+ Cr/轮`）。']
            : []),
        '- 正式部门分账与个人归因请以次日 PPAC 账单与 `cc_externalsessionmap` 对账结果为准。',
    ].join('\n');
}
