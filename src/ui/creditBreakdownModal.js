/**
 * CreditBreakdownModal
 * ---------------------------------------------------------------------------
 * High-cohesion view submodule for:
 *   1. Per-turn real-time Copilot Credit estimation & inline metadata badge
 *   2. Session-level cumulative Credit header badge & delegated user identity pill
 *   3. Interactive Credit Breakdown Popover with visual share bar, sanitized
 *      Markdown + KaTeX mathematical formula rendering, and one-click copy.
 *
 * Directly reuses `estimateTurnCredits`, `summarizeConversationCredits`,
 * `buildCreditExplanationMarkdown`, and `buildConversationCreditExplanationMarkdown`
 * from `src/utils/streamingActivity.js` as the single source of truth.
 *
 * All untrusted/dynamic text is inserted via `textContent` or sanitized through
 * `DOMPurify.sanitize` / `Utils.escapeHtml`.
 *
 * @version 1.0.0
 */

import {
    buildConversationCreditExplanationMarkdown,
    buildCreditExplanationMarkdown,
    estimateTurnCredits,
    summarizeConversationCredits,
} from '../utils/streamingActivity.js';
import { Utils } from '../utils/helpers.js';
import { Icon } from '../components/svg-icon-manager/index.js';
import { i18n } from '../utils/i18n.js';

function tidyMarkdown(text) {
    const lines = String(text || '').split('\n');
    const isListItem = (l) => /^[ \t]*(?:[-*+]|\d+[.)])\s+/.test(l);
    const out = [];
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.trim() === '') {
            let p = out.length - 1;
            while (p >= 0 && out[p].trim() === '') p--;
            let n = i + 1;
            while (n < lines.length && lines[n].trim() === '') n++;
            const prev = p >= 0 ? out[p] : '';
            const next = n < lines.length ? lines[n] : '';
            if (isListItem(prev) && isListItem(next)) continue;
            if (out.length && out[out.length - 1].trim() === '') continue;
        }
        out.push(line);
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Safely render Markdown containing LaTeX math (`$$...$$`, `\[...\]`, `\(...\)`, `$...$`)
 * into `container`. Extracts math before `marked.parse`, sanitizes HTML with `DOMPurify`,
 * and renders TeX via `katex.render` (or safe `<code>` text fallback when KaTeX is absent).
 * @param {HTMLElement} container
 * @param {string} markdownSource
 */
export function renderCreditMarkdownWithMath(container, markdownSource) {
    const doc = container.ownerDocument || document;
    const source = String(markdownSource || '');
    const codeTokens = [];
    const mathTokens = [];

    let work = source.replace(/```[\s\S]*?```|`[^`\n]+`/g, (match) => {
        const idx = codeTokens.length;
        codeTokens.push(match);
        return `@@CODE_TOKEN_${idx}@@`;
    });

    work = work.replace(/\$\$([\s\S]+?)\$\$/g, (_, tex) => {
        const idx = mathTokens.length;
        mathTokens.push({ tex: tex.trim(), displayMode: true });
        return `\n\n@@MATH_BLOCK_${idx}@@\n\n`;
    });
    work = work.replace(/\\\[([\s\S]+?)\\\]/g, (_, tex) => {
        const idx = mathTokens.length;
        mathTokens.push({ tex: tex.trim(), displayMode: true });
        return `\n\n@@MATH_BLOCK_${idx}@@\n\n`;
    });
    work = work.replace(/\\\((.+?)\\\)/g, (_, tex) => {
        const idx = mathTokens.length;
        mathTokens.push({ tex: tex.trim(), displayMode: false });
        return `@@MATH_INLINE_${idx}@@`;
    });
    work = work.replace(/(^|[^\\$])\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)/g, (_, prefix, tex) => {
        const idx = mathTokens.length;
        mathTokens.push({ tex: tex.trim(), displayMode: false });
        return `${prefix}@@MATH_INLINE_${idx}@@`;
    });

    work = work.replace(/@@CODE_TOKEN_(\d+)@@/g, (_, idx) => codeTokens[Number(idx)] ?? '');

    const markedLib = globalThis.marked;
    const purifyLib = globalThis.DOMPurify;
    const katexLib = globalThis.katex;

    if (markedLib && typeof markedLib.parse === 'function' && purifyLib && typeof purifyLib.sanitize === 'function') {
        try {
            let html = markedLib.parse(tidyMarkdown(work), { breaks: true, gfm: true });
            html = purifyLib.sanitize(html);
            html = html.replace(/<p>\s*@@MATH_BLOCK_(\d+)@@\s*<\/p>/g, '<div class="credit-katex-block" data-math-idx="$1"></div>');
            html = html.replace(/@@MATH_BLOCK_(\d+)@@/g, '<div class="credit-katex-block" data-math-idx="$1"></div>');
            html = html.replace(/@@MATH_INLINE_(\d+)@@/g, '<span class="credit-katex-inline" data-math-idx="$1"></span>');
            container.innerHTML = html;

            const slots = container.querySelectorAll('[data-math-idx]');
            slots.forEach((slot) => {
                const item = mathTokens[Number(slot.getAttribute('data-math-idx'))];
                if (!item) return;
                if (katexLib && typeof katexLib.render === 'function') {
                    try {
                        katexLib.render(item.tex, slot, { displayMode: item.displayMode, throwOnError: false });
                        return;
                    } catch (_) {
                        // Fall through to safe code fallback
                    }
                }
                const fallback = doc.createElement('code');
                fallback.textContent = item.displayMode ? `$$${item.tex}$$` : `$${item.tex}$`;
                slot.innerHTML = '';
                slot.appendChild(fallback);
            });
            return;
        } catch (err) {
            console.warn('[CreditBreakdownModal] Markdown+KaTeX render fallback:', err?.message || err);
        }
    }

    // Safe zero-dependency fallback when Marked/DOMPurify are unavailable (e.g. headless unit tests)
    const pre = doc.createElement('pre');
    pre.className = 'credit-md-fallback';
    pre.textContent = source;
    container.innerHTML = '';
    container.appendChild(pre);
}

async function copyClipboardText(text) {
    if (globalThis.navigator?.clipboard?.writeText) {
        await globalThis.navigator.clipboard.writeText(text);
        return true;
    }
    const doc = globalThis.document;
    if (!doc?.body) return false;
    const ta = doc.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    doc.body.appendChild(ta);
    ta.select?.();
    let ok = false;
    try {
        ok = Boolean(doc.execCommand?.('copy'));
    } catch (_) {
        ok = false;
    }
    ta.remove();
    return ok;
}

export class CreditBreakdownModal {
    constructor() {
        this._turnEntries = new Map();
        this._turnCounter = 0;
        this._conversationId = null;
        this._identity = null;
        this._activeMarkdown = '';
        this._backdrop = null;
        this._els = {};
        this._keyListenerAttached = false;
    }

    /**
     * Reset session-level credit ledger (on new conversation or agent switch).
     */
    resetSession() {
        this._turnEntries.clear();
        this._conversationId = null;
        this.syncHeaderBadges();
    }

    setConversationId(conversationId) {
        this._conversationId = conversationId || null;
    }

    /**
     * Update signed-in user / Router delegated identity badge in the chat header.
     * @param {Object|null} identity
     */
    setIdentity(identity) {
        this._identity = identity || null;
        this.syncHeaderBadges();
    }

    /**
     * Compute and record a turn's Credit estimate from turn context + answer text.
     * @param {Object} params
     * @param {string|number} [params.turnId]
     * @param {string} [params.userText]
     * @param {string} [params.answerText]
     * @param {string} [params.reasoningText]
     * @param {Array<Object>} [params.activities]
     * @param {boolean} [params.isHarness]
     */
    recordTurnEstimate({ turnId, userText = '', answerText = '', reasoningText = '', activities = [], isHarness = false }) {
        const est = estimateTurnCredits({
            userText,
            answerText,
            reasoningText,
            activities,
            isHarness,
        });
        const key = turnId ?? `turn-${++this._turnCounter}`;
        this._turnEntries.set(key, {
            turnId: key,
            question: userText || i18n.t('credit.greetingOrCard'),
            estimate: est,
        });
        this.syncHeaderBadges();
        return est;
    }

    getConversationSummary() {
        return summarizeConversationCredits(Array.from(this._turnEntries.values()));
    }

    /**
     * Create an interactive inline Credit badge button for a bot message metadata bar.
     * @param {ReturnType<typeof estimateTurnCredits>} est
     * @returns {HTMLButtonElement|null}
     */
    createTurnCreditBadge(est) {
        if (!est || !Number.isFinite(est.estimatedCredits)) return null;
        const doc = globalThis.document;
        if (!doc) return null;

        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = `metadata-credit-badge${est.traceStripped ? ' lower-bound' : ''}`;
        btn.setAttribute('aria-haspopup', 'dialog');
        btn.title = est.breakdownText || i18n.t('credit.clickForDetails');

        const prefixSpan = doc.createElement('span');
        prefixSpan.className = 'credit-est-label';
        prefixSpan.textContent = 'Est.';

        const valueSpan = doc.createElement('span');
        valueSpan.className = 'credit-est-value';
        const prefix = est.traceStripped ? '≥~' : '~';
        valueSpan.textContent = `${prefix}${est.estimatedCredits.toFixed(1)} Cr`;

        btn.appendChild(prefixSpan);
        btn.appendChild(valueSpan);

        if (est.traceStripped) {
            const boundSpan = doc.createElement('span');
            boundSpan.className = 'credit-est-bound';
            boundSpan.textContent = `(${i18n.t('credit.lowerBoundShort')})`;
            btn.appendChild(boundSpan);
        }

        const infoDot = doc.createElement('span');
        infoDot.className = 'credit-est-info';
        infoDot.setAttribute('aria-hidden', 'true');
        infoDot.textContent = 'ⓘ';
        btn.appendChild(infoDot);

        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.openTurnModal(est);
        });
        return btn;
    }

    /**
     * Synchronize the chat header's cumulative session credit badge and identity pill.
     */
    syncHeaderBadges() {
        const doc = globalThis.document;
        if (!doc) return;

        const creditBtn = doc.getElementById('sessionCreditBadgeBtn');
        const creditVal = doc.getElementById('sessionCreditBadgeValue');
        const creditTurns = doc.getElementById('sessionCreditBadgeTurns');
        const creditLabel = doc.getElementById('sessionCreditBadgeLabel');

        if (creditBtn) {
            if (!creditBtn._creditBound) {
                creditBtn._creditBound = true;
                creditBtn.addEventListener('click', () => this.openConversationModal());
            }
            const summary = this.getConversationSummary();
            const prefix = summary.hasTraceStripped ? '≥~' : '~';
            if (creditLabel) creditLabel.textContent = i18n.t('credit.sessionLabel');
            if (creditVal) creditVal.textContent = `${prefix}${summary.estimatedCredits.toFixed(1)} Cr`;
            if (creditTurns) creditTurns.textContent = i18n.t('credit.turnsCount', { count: summary.turnCount });
            creditBtn.title = summary.turnCount > 0
                ? (summary.hasTraceStripped
                    ? i18n.t('credit.sessionTooltipLowerBound', {
                        credits: summary.estimatedCredits.toFixed(2),
                        turns: summary.turnCount,
                    })
                    : i18n.t('credit.sessionTooltip', {
                        credits: summary.estimatedCredits.toFixed(2),
                        turns: summary.turnCount,
                        low: summary.rangeLow.toFixed(1),
                        high: summary.rangeHigh.toFixed(1),
                    }))
                : i18n.t('credit.sessionTooltipEmpty');
        }

        const identityBadge = doc.getElementById('agentIdentityBadge');
        const identityAvatar = doc.getElementById('agentIdentityAvatar');
        const identityName = doc.getElementById('agentIdentityName');
        if (identityBadge && identityAvatar && identityName) {
            if (this._identity && this._identity.label) {
                identityBadge.style.display = 'inline-flex';
                identityBadge.classList.toggle('online', Boolean(this._identity.connected));
                identityAvatar.textContent = this._identity.initials || '?';
                identityName.textContent = this._identity.label;
                identityBadge.title = this._identity.title || this._identity.label;
            } else {
                identityBadge.style.display = 'none';
                identityBadge.classList.remove('online');
            }
        }
    }

    _ensureModalDOM() {
        if (this._backdrop) return;
        const doc = globalThis.document;
        if (!doc?.body) return;

        let backdrop = doc.getElementById('creditBreakdownBackdrop');
        if (!backdrop) {
            const node = (tag, className = '', id = '', text = '') => {
                const el = doc.createElement(tag);
                if (className) el.className = className;
                if (id) el.id = id;
                if (text) el.textContent = text;
                return el;
            };

            backdrop = node('div', 'credit-modal-backdrop', 'creditBreakdownBackdrop');
            backdrop.setAttribute('role', 'dialog');
            backdrop.setAttribute('aria-modal', 'true');
            backdrop.setAttribute('aria-labelledby', 'creditModalTitle');

            const dialog = node('div', 'credit-modal-dialog');
            const head = node('div', 'credit-modal-head');
            const title = node('h3', 'credit-modal-title', 'creditModalTitle');
            const modePill = node('span', 'credit-modal-pill', 'creditModalMode');
            const totalPill = node('span', 'credit-modal-pill total', 'creditModalTotal');
            const spacer = node('span', 'credit-modal-spacer');
            const closeX = node('button', 'icon-button credit-modal-close-btn', 'creditModalCloseX');
            closeX.type = 'button';
            closeX.setAttribute('aria-label', i18n.t('appearance.close'));
            closeX.title = i18n.t('appearance.close');
            try { closeX.appendChild(Icon.create('close', { size: '16px', color: 'currentColor' })); }
            catch (_) { closeX.textContent = '✕'; }
            [title, modePill, totalPill, spacer, closeX].forEach((n) => head.appendChild(n));

            const body = node('div', 'credit-modal-body');
            const shareCard = node('div', 'credit-share-card', 'creditShareCard');
            const shareTitleRow = node('div', 'credit-share-title');
            shareTitleRow.appendChild(node('span', '', 'creditShareHeading', i18n.t('credit.shareHeading')));
            shareTitleRow.appendChild(node('span', 'credit-share-range', 'creditShareRange'));
            shareCard.appendChild(shareTitleRow);
            shareCard.appendChild(node('div', 'credit-share-bar', 'creditShareBar'));
            shareCard.appendChild(node('div', 'credit-share-legend', 'creditShareLegend'));
            body.appendChild(shareCard);
            body.appendChild(node('div', 'credit-modal-md', 'creditModalMarkdown'));

            const foot = node('div', 'credit-modal-foot');
            foot.appendChild(node('span', 'credit-modal-hint', 'creditModalHint', i18n.t('credit.modalHint')));
            const actions = node('div', 'credit-modal-actions');
            const copyBtn = node('button', 'btn btn-secondary btn-small credit-copy-btn', 'creditCopyMdBtn');
            copyBtn.type = 'button';
            const copyIconWrap = node('span', 'credit-copy-icon');
            try { copyIconWrap.appendChild(Icon.create('copy', { size: '14px', color: 'currentColor' })); }
            catch (_) { copyIconWrap.textContent = '⧉'; }
            const copyLabel = node('span', '', 'creditCopyMdLabel', i18n.t('credit.copyMarkdown'));
            copyBtn.appendChild(copyIconWrap);
            copyBtn.appendChild(copyLabel);
            const closeBtn = node('button', 'btn btn-primary btn-small', 'creditModalCloseBtn', i18n.t('appearance.close'));
            closeBtn.type = 'button';
            actions.appendChild(copyBtn);
            actions.appendChild(closeBtn);
            foot.appendChild(actions);

            [head, body, foot].forEach((n) => dialog.appendChild(n));
            backdrop.appendChild(dialog);
            doc.body.appendChild(backdrop);

            closeX.addEventListener('click', () => this.close());
            closeBtn.addEventListener('click', () => this.close());
            backdrop.addEventListener('click', (e) => {
                if (e.target === backdrop) this.close();
            });
            copyBtn.addEventListener('click', async () => {
                if (copyBtn.disabled) return;
                copyBtn.disabled = true;
                await copyClipboardText(this._activeMarkdown);
                copyLabel.textContent = i18n.t('credit.copied');
                setTimeout(() => {
                    copyLabel.textContent = i18n.t('credit.copyMarkdown');
                    copyBtn.disabled = false;
                }, 1200);
            });
        }

        this._backdrop = backdrop;
        this._els = {
            title: backdrop.querySelector('#creditModalTitle'),
            mode: backdrop.querySelector('#creditModalMode'),
            total: backdrop.querySelector('#creditModalTotal'),
            shareCard: backdrop.querySelector('#creditShareCard'),
            shareHeading: backdrop.querySelector('#creditShareHeading'),
            shareRange: backdrop.querySelector('#creditShareRange'),
            shareBar: backdrop.querySelector('#creditShareBar'),
            shareLegend: backdrop.querySelector('#creditShareLegend'),
            md: backdrop.querySelector('#creditModalMarkdown'),
            hint: backdrop.querySelector('#creditModalHint'),
            copyLabel: backdrop.querySelector('#creditCopyMdLabel'),
            closeBtn: backdrop.querySelector('#creditModalCloseBtn'),
        };

        if (!this._keyListenerAttached && typeof doc.addEventListener === 'function') {
            this._keyListenerAttached = true;
            doc.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && this._backdrop?.classList.contains('open')) {
                    this.close();
                }
            });
        }
    }

    _renderModal({ title, mode, estimatedCredits, rangeLow, rangeHigh, bandPct, traceStripped = false, components, markdown, showShareCard = true }) {
        this._ensureModalDOM();
        if (!this._backdrop) return;
        const doc = this._backdrop.ownerDocument || document;
        const { title: titleEl, mode: modeEl, total, shareCard, shareHeading, shareRange, shareBar, shareLegend, md, hint, copyLabel, closeBtn } = this._els;

        if (titleEl) titleEl.textContent = title;
        if (modeEl) modeEl.textContent = traceStripped ? `${mode} · ${i18n.t('credit.lowerBound')}` : mode;
        if (total) total.textContent = `${traceStripped ? '≥ ~' : '~'}${estimatedCredits.toFixed(2)} Cr`;
        if (shareHeading) shareHeading.textContent = i18n.t('credit.shareHeading');
        if (hint) hint.textContent = i18n.t('credit.modalHint');
        if (copyLabel) copyLabel.textContent = i18n.t('credit.copyMarkdown');
        if (closeBtn) closeBtn.textContent = i18n.t('appearance.close');

        if (shareCard) shareCard.style.display = showShareCard ? '' : 'none';
        if (shareRange) {
            shareRange.textContent = traceStripped
                ? i18n.t('credit.rangeLowerBound', { credits: estimatedCredits.toFixed(2) })
                : i18n.t('credit.rangeBand', {
                    low: Number(rangeLow || 0).toFixed(2),
                    high: Number(rangeHigh || 0).toFixed(2),
                    band: bandPct || 50,
                });
        }

        if (shareBar && shareLegend) {
            shareBar.innerHTML = '';
            shareLegend.innerHTML = '';
            const comps = Array.isArray(components) ? components : [];
            for (const c of comps) {
                if (c.sharePct > 0) {
                    const seg = doc.createElement('div');
                    seg.className = 'credit-share-seg';
                    seg.style.width = `${c.sharePct}%`;
                    seg.style.background = c.color || '#2563eb';
                    seg.title = `${Utils.escapeHtml(c.label)}: ${c.credits.toFixed(2)} Cr (${c.sharePct.toFixed(1)}%)`;
                    shareBar.appendChild(seg);
                }
                const item = doc.createElement('span');
                item.className = 'credit-share-item';
                const dot = doc.createElement('i');
                dot.className = 'credit-share-dot';
                dot.style.background = c.color || '#2563eb';
                const label = doc.createElement('span');
                label.textContent = `${c.label}: ${c.credits.toFixed(2)} Cr (${c.sharePct.toFixed(1)}%)`;
                if (c.credits <= 0) label.style.opacity = '0.55';
                item.appendChild(dot);
                item.appendChild(label);
                shareLegend.appendChild(item);
            }
        }

        this._activeMarkdown = markdown;
        if (md) renderCreditMarkdownWithMath(md, markdown);
        this._backdrop.classList.add('open');
    }

    openTurnModal(est) {
        if (!est || !Number.isFinite(est.estimatedCredits)) return;
        this._renderModal({
            title: i18n.t('credit.turnModalTitle'),
            mode: est.mode || 'M2-Harness',
            estimatedCredits: est.estimatedCredits,
            rangeLow: est.rangeLow,
            rangeHigh: est.rangeHigh,
            bandPct: est.bandPct || 50,
            traceStripped: Boolean(est.traceStripped),
            components: est.components,
            markdown: buildCreditExplanationMarkdown(est),
            showShareCard: true,
        });
    }

    openConversationModal() {
        const summary = this.getConversationSummary();
        this._renderModal({
            title: i18n.t('credit.sessionModalTitle', { turns: summary.turnCount }),
            mode: summary.mode,
            estimatedCredits: summary.estimatedCredits,
            rangeLow: summary.rangeLow,
            rangeHigh: summary.rangeHigh,
            bandPct: summary.bandPct || 50,
            traceStripped: Boolean(summary.hasTraceStripped),
            components: summary.components,
            markdown: buildConversationCreditExplanationMarkdown(summary, {
                conversationId: this._conversationId,
                userLabel: this._identity?.label || undefined,
            }),
            showShareCard: summary.turnCount > 0,
        });
    }

    close() {
        if (this._backdrop) {
            this._backdrop.classList.remove('open');
        }
    }
}

export const creditBreakdownModal = new CreditBreakdownModal();
