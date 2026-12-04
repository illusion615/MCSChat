/**
 * TurnWorkPanel
 * ---------------------------------------------------------------------------
 * High-cohesion view submodule for per-turn reasoning transcripts, structured
 * tool-call execution stages, and informative progress steps positioned
 * immediately above the assistant's reply bubble in `#chatWindow`.
 *
 * Directly reuses `mergeReasoningText` from `src/utils/streamingActivity.js`
 * as the single source of truth, and sanitizes all external text via
 * `textContent` (zero raw HTML injection).
 *
 * @version 1.0.0
 */

import { mergeReasoningText } from '../utils/streamingActivity.js';
import { i18n } from '../utils/i18n.js';

function normalizeStageKey(text) {
    return String(text || '')
        .toLowerCase()
        .replace(/\.{3}$|…$/g, '')
        .replace(/^(calling|running|loading)\s+/i, '')
        .replace(/\s+(completed|complete|finished|succeeded)\.?$/i, '')
        .trim();
}

export class TurnWorkPanel {
    /**
     * @param {Object} [options]
     * @param {() => HTMLElement|null} [options.getChatWindow]
     */
    constructor({ getChatWindow } = {}) {
        this._getChatWindow = getChatWindow || (() => document.getElementById('chatWindow'));
        this._turnSeq = 0;
        this._activeTurn = null;
    }

    /**
     * Begin tracking a fresh user-initiated or greeting turn.
     * @param {string} [userText]
     * @param {{isHarness?: boolean}} [meta]
     */
    beginTurn(userText = '', meta = {}) {
        this._activeTurn = {
            id: ++this._turnSeq,
            startedAt: Date.now(),
            userText: String(userText || ''),
            isHarness: Boolean(meta.isHarness),
            reasoningText: '',
            stages: new Map(),
            activities: [],
            concluded: false,
            panel: null,
            titleEl: null,
            indicatorEl: null,
            reasoningBlock: null,
            reasoningLabelEl: null,
            reasoningTextEl: null,
            stagesEl: null,
            manualDisclosure: false,
        };
        return this._activeTurn;
    }

    getActiveTurn() {
        return this._activeTurn || this.beginTurn('');
    }

    reset() {
        this._activeTurn = null;
    }

    recordActivity(activity) {
        if (!activity || typeof activity !== 'object') return;
        const turn = this.getActiveTurn();
        turn.activities.push(activity);
    }

    _ensureMounted(turn) {
        if (turn.panel) return turn;
        const chatWindow = this._getChatWindow();
        if (!chatWindow) return turn;

        const doc = chatWindow.ownerDocument || document;
        const container = doc.createElement('div');
        container.className = 'messageContainer botMessage turn-work-container';

        const panel = doc.createElement('details');
        panel.className = 'turn-work-panel';
        panel.open = true;
        panel.setAttribute('aria-label', i18n.t('work.ariaLabel'));

        const summary = doc.createElement('summary');
        summary.className = 'turn-work-summary';

        const indicator = doc.createElement('span');
        indicator.className = 'turn-work-indicator';
        indicator.setAttribute('aria-hidden', 'true');

        const title = doc.createElement('span');
        title.className = 'turn-work-title';
        title.textContent = i18n.t('work.working');

        const chevron = doc.createElement('span');
        chevron.className = 'turn-work-chevron';
        chevron.setAttribute('aria-hidden', 'true');
        chevron.textContent = '›';

        summary.appendChild(indicator);
        summary.appendChild(title);
        summary.appendChild(chevron);
        summary.addEventListener('click', () => {
            turn.manualDisclosure = true;
        });

        const body = doc.createElement('div');
        body.className = 'turn-work-body';

        const reasoningBlock = doc.createElement('div');
        reasoningBlock.className = 'turn-work-reasoning';
        reasoningBlock.hidden = true;

        const reasoningLabel = doc.createElement('div');
        reasoningLabel.className = 'turn-work-label';
        reasoningLabel.textContent = i18n.t('work.reasoning');

        const reasoningText = doc.createElement('p');
        reasoningText.className = 'turn-work-reasoning-text';

        reasoningBlock.appendChild(reasoningLabel);
        reasoningBlock.appendChild(reasoningText);

        const stagesEl = doc.createElement('div');
        stagesEl.className = 'turn-work-stages';
        stagesEl.hidden = true;

        body.appendChild(reasoningBlock);
        body.appendChild(stagesEl);

        panel.appendChild(summary);
        panel.appendChild(body);
        container.appendChild(panel);

        // If an answer bubble for this turn was already appended, insert above it
        if (turn.anchorContainer && turn.anchorContainer.parentNode === chatWindow) {
            chatWindow.insertBefore(container, turn.anchorContainer);
        } else {
            chatWindow.appendChild(container);
        }

        turn.container = container;
        turn.panel = panel;
        turn.titleEl = title;
        turn.indicatorEl = indicator;
        turn.reasoningBlock = reasoningBlock;
        turn.reasoningLabelEl = reasoningLabel;
        turn.reasoningTextEl = reasoningText;
        turn.stagesEl = stagesEl;
        return turn;
    }

    /**
     * Anchor the active turn's work panel immediately above a rendered bot reply container.
     * @param {HTMLElement} messageContainer
     */
    anchorBeforeReply(messageContainer) {
        if (!messageContainer || !this._activeTurn) return;
        const turn = this._activeTurn;
        turn.anchorContainer = messageContainer;
        if (turn.container && messageContainer.parentNode && turn.container.parentNode === messageContainer.parentNode) {
            // Ensure container precedes messageContainer in DOM order
            const siblings = Array.from(messageContainer.parentNode.children || []);
            const workIdx = siblings.indexOf(turn.container);
            const msgIdx = siblings.indexOf(messageContainer);
            if (workIdx > msgIdx && msgIdx >= 0) {
                messageContainer.parentNode.insertBefore(turn.container, messageContainer);
            }
        }
    }

    /**
     * Append or revise reasoning thought text for the active turn.
     * @param {{text?: string, chunkType?: string}|string} payload
     */
    addReasoning(payload) {
        const text = typeof payload === 'string' ? payload : payload?.text;
        const chunkType = typeof payload === 'object' ? payload?.chunkType : undefined;
        if (typeof text !== 'string' || !text.trim()) return;

        const turn = this.getActiveTurn();
        turn.reasoningText = mergeReasoningText(turn.reasoningText, text, chunkType);
        if (!turn.reasoningText) return;

        this._ensureMounted(turn);
        if (!turn.reasoningBlock || !turn.reasoningTextEl) return;

        turn.reasoningLabelEl.textContent = i18n.t('work.reasoning');
        turn.reasoningBlock.hidden = false;
        turn.reasoningTextEl.textContent = turn.reasoningText;
        this._scrollChat();
    }

    /**
     * Upsert a tool execution stage or informative progress step.
     * @param {{key?: string, text: string, status?: string, durationMs?: number}} stageInput
     */
    upsertStage({ key, text, status, durationMs }) {
        const cleanText = String(text || '').trim();
        if (!cleanText) return;

        const turn = this.getActiveTurn();
        if (turn.concluded) return;

        this._ensureMounted(turn);
        if (!turn.stagesEl) return;
        const doc = turn.stagesEl.ownerDocument || document;
        turn.stagesEl.hidden = false;

        const stageKey = key || normalizeStageKey(cleanText) || cleanText;
        let stage = turn.stages.get(stageKey);
        if (!stage && !key) {
            const normalized = normalizeStageKey(cleanText);
            stage = Array.from(turn.stages.values()).find(
                (item) => normalizeStageKey(item.baseLabel) === normalized
            );
        }

        if (!stage) {
            for (const existing of turn.stages.values()) {
                if (existing.status === 'active') {
                    existing.status = 'done';
                    existing.el.className = 'turn-work-stage done';
                    existing.mark.textContent = '✓';
                }
            }
            const el = doc.createElement('div');
            const mark = doc.createElement('span');
            mark.className = 'turn-work-stage-mark';
            mark.setAttribute('aria-hidden', 'true');
            const label = doc.createElement('span');
            label.className = 'turn-work-stage-label';
            el.appendChild(mark);
            el.appendChild(label);
            el.setAttribute('data-stage-key', stageKey);
            turn.stagesEl.appendChild(el);
            stage = { el, mark, label, baseLabel: cleanText, status: 'active' };
            turn.stages.set(stageKey, stage);
        }

        const isCompleted = turn.concluded
            || /completed|complete|finished|succeeded|done/i.test(String(status || cleanText));
        const isFailed = /failed|error|cancelled|canceled/i.test(String(status || ''));

        stage.status = isFailed ? 'failed' : (isCompleted ? 'done' : 'active');
        stage.el.className = `turn-work-stage ${stage.status}`;
        stage.mark.textContent = stage.status === 'done' ? '✓' : (stage.status === 'failed' ? '✕' : '');
        const hasDuration = Number.isFinite(durationMs) && durationMs > 0;
        stage.label.textContent = hasDuration
            ? `${cleanText} · ${(durationMs / 1000).toFixed(1)}s`
            : cleanText;
        this._scrollChat();
    }

    addToolCall(toolCall) {
        if (!toolCall) return;
        const name = toolCall.name || 'Tool';
        this.upsertStage({
            key: `tool:${toolCall.id || name}`,
            text: name,
            status: toolCall.status,
            durationMs: toolCall.durationMs,
        });
    }

    addInformative(info) {
        if (!info || info.kind === 'thought') return;
        const text = typeof info === 'string' ? info : info.text;
        if (!text || !String(text).trim()) return;
        this.upsertStage({ text: String(text).trim(), status: String(text).trim() });
    }

    /**
     * Conclude and auto-collapse the active turn's work panel when answer content arrives
     * or when the turn terminates.
     * @param {'complete'|'cancelled'|'failed'} [outcome='complete']
     */
    conclude(outcome = 'complete') {
        const turn = this._activeTurn;
        if (!turn || turn.concluded) return turn;
        turn.concluded = true;

        for (const stage of turn.stages.values()) {
            if (stage.status === 'active') {
                stage.status = outcome === 'failed' ? 'failed' : 'done';
                stage.el.className = `turn-work-stage ${stage.status}`;
                stage.mark.textContent = stage.status === 'done' ? '✓' : '✕';
            }
        }

        if (turn.panel) {
            const elapsedSec = Math.max(0.1, (Date.now() - turn.startedAt) / 1000).toFixed(1);
            turn.panel.classList.add('done');
            if (outcome === 'failed') turn.panel.classList.add('failed');
            turn.indicatorEl.textContent = outcome === 'failed' ? '!' : '✓';
            if (outcome === 'cancelled') {
                turn.titleEl.textContent = i18n.t('work.cancelled');
            } else if (outcome === 'failed') {
                turn.titleEl.textContent = i18n.t('work.interrupted', { seconds: elapsedSec });
            } else {
                turn.titleEl.textContent = i18n.t('work.workedFor', { seconds: elapsedSec });
            }
            if (outcome === 'complete' && !turn.manualDisclosure) {
                turn.panel.open = false;
            }
        }
        return turn;
    }

    _scrollChat() {
        const chatWindow = this._getChatWindow();
        if (chatWindow) {
            chatWindow.scrollTop = chatWindow.scrollHeight;
        }
    }
}

export const turnWorkPanel = new TurnWorkPanel();
