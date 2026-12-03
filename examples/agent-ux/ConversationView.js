import { mergeReasoningText } from '../../src/utils/streamingActivity.js';

export class ConversationView {
    constructor(history) {
        this.markdown = globalThis.marked;
        this.purifier = globalThis.DOMPurify;
        if (typeof this.markdown?.parse !== 'function' || typeof this.purifier?.sanitize !== 'function' || this.purifier.isSupported === false) {
            throw new Error('Local Markdown libraries failed to load. Check lib/marked.min.js and lib/purify.min.js.');
        }
        this.history = history;
        this.turn = null;
        this.nodes = new WeakMap();
    }

    isFollowing() {
        return this.history.scrollHeight - this.history.scrollTop - this.history.clientHeight <= 48;
    }

    scrollToLatest() {
        this.history.scrollTop = this.history.scrollHeight;
    }

    clear() {
        this.history.replaceChildren();
        this.turn = null;
        this.nodes = new WeakMap();
    }

    beginTurn(text) {
        this.createBubble('user', text, this.history);
        this.createTurn(true);
        this.scrollToLatest();
    }

    createElement(tag, className, text) {
        const element = this.history.ownerDocument.createElement(tag);
        element.className = className;
        if (text !== undefined) element.textContent = text;
        return element;
    }

    createBubble(role, text, parent) {
        const node = this.createElement('article', `message ${role}`);
        node.setAttribute('aria-label', role === 'user' ? 'User message' : 'Agent message');
        const body = this.createElement(role === 'agent' ? 'div' : 'p', 'message-text', text);
        const status = this.createElement('small', 'message-status');
        status.hidden = true;
        node.append(body, status);
        parent.append(node);
        return { node, body, status };
    }

    markdownSnapshot(text) {
        let fence = null;
        for (const line of text.split(/\r?\n/)) {
            const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
            if (!match) continue;
            if (fence === null) {
                if (match[1][0] === '`' && match[2].includes('`')) continue;
                fence = match[1];
            } else if (match[1][0] === fence[0] && match[1].length >= fence.length && !match[2].trim()) {
                fence = null;
            }
        }
        // Close only the parser snapshot; never alter the streamed source text.
        return fence ? `${text}${text.endsWith('\n') ? '' : '\n'}${fence}` : text;
    }

    renderAnswer(body, text, complete) {
        const html = this.markdown.parse(this.markdownSnapshot(text), { gfm: true, breaks: true });
        if (typeof html !== 'string') throw new Error('The Markdown parser did not return synchronous HTML.');
        body.innerHTML = this.purifier.sanitize(html, {
            ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'del', 'blockquote', 'ul', 'ol', 'li', 'pre', 'code',
                'a', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td'],
            ALLOWED_ATTR: ['href', 'title', 'start', 'colspan', 'rowspan', 'align'],
            ALLOW_ARIA_ATTR: false,
            ALLOW_DATA_ATTR: false,
        }).trim();
        if (!body.hasChildNodes()) body.textContent = '[No supported Markdown content to display.]';
        for (const link of body.querySelectorAll('a')) {
            if (!complete) {
                link.removeAttribute('href');
                link.setAttribute('aria-disabled', 'true');
            } else if (link.hasAttribute('href') && !link.getAttribute('href').startsWith('#')) {
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
            }
        }
        for (const table of body.querySelectorAll('table')) {
            const wrapper = this.createElement('div', 'message-table');
            wrapper.tabIndex = 0;
            wrapper.setAttribute('role', 'region');
            wrapper.setAttribute('aria-label', 'Scrollable answer table');
            table.replaceWith(wrapper);
            wrapper.append(table);
        }
    }

    createTurn(pending) {
        const element = this.createElement('section', 'turn');
        const work = this.createElement('details', 'work');
        work.setAttribute('aria-label', 'Agent execution progress');
        work.dataset.phase = 'waiting';
        work.open = true;
        work.hidden = !pending;
        const summary = this.createElement('summary', 'work-summary');
        const title = this.createElement('span', 'work-title', 'Working...');
        title.setAttribute('role', 'status');
        summary.append(title);
        const status = this.createElement('p', 'work-status', 'Waiting for the Agent...');
        const reasoning = this.createElement('p', 'work-thoughts');
        reasoning.setAttribute('aria-label', 'Agent-provided thoughts');
        reasoning.hidden = true;
        const tools = this.createElement('ul', 'work-tools');
        tools.hidden = true;
        work.append(summary, status, reasoning, tools);
        element.append(work);
        this.history.append(element);
        const turn = {
            element, work, title, status, reasoning, tools,
            startedAt: performance.now(), progressEndedAt: null, hasDetails: false,
            answerStarted: false, manualDisclosure: false, reasoningText: '', entries: new Map(), toolRows: new Map(),
        };
        summary.addEventListener('click', () => { turn.manualDisclosure = true; });
        this.turn = turn;
        return turn;
    }

    finishProgress(turn, phase = 'complete', answerVisible = true) {
        if (turn.progressEndedAt === null || phase !== 'complete') turn.progressEndedAt = performance.now();
        const seconds = ((turn.progressEndedAt - turn.startedAt) / 1000).toFixed(1);
        turn.work.dataset.phase = phase;
        turn.title.textContent = phase === 'failed' ? `Interrupted after ${seconds}s`
            : phase === 'cancelled' ? 'Reply withdrawn' : `Worked for ${seconds}s`;
        if (!turn.hasDetails) turn.status.textContent = 'No execution details were provided by the Agent.';
        if (phase === 'complete' && answerVisible && !turn.answerStarted) {
            turn.answerStarted = true;
            turn.manualDisclosure = false;
            turn.work.open = false;
        } else if (phase !== 'complete' && !turn.manualDisclosure) {
            turn.work.open = true;
        }
    }

    handle(name, value) {
        if (name === 'informative' && value.kind === 'thought') return;
        const follow = this.isFollowing();
        let turn = this.turn || this.createTurn(false);
        if (name === 'messageChunk' || name === 'message') {
            const keys = [value.meta?.streamRef, value.meta?.streamId, value.id].filter(key => key !== undefined && key !== null && key !== '');
            if (!keys.length) keys.push(value);
            let record = this.nodes.get(value) || keys.map(key => turn.entries.get(key)).find(Boolean);
            if (record?.cancelled || record?.turn.work.dataset.phase === 'failed') return;
            if (name === 'messageChunk' && record?.node.dataset.state === 'complete') return;
            const text = value.text || (value.attachments?.length
                ? '[Non-text content received. This sample displays text only.]' : '');
            if (!text.trim()) {
                if (name === 'message') this.handle('streamCancelled', value);
                return;
            }
            if (!record) {
                record = { ...this.createBubble('agent', '', turn.element), turn };
                record.node.dataset.state = 'pending';
            }
            this.nodes.set(value, record);
            turn = record.turn;
            for (const key of keys) {
                turn.entries.set(key, record);
            }
            const complete = name === 'message';
            this.renderAnswer(record.body, text, complete);
            record.node.dataset.state = complete ? 'complete' : 'streaming';
            record.node.setAttribute('aria-busy', String(!complete));
            record.status.textContent = complete ? '' : 'Receiving...';
            record.status.hidden = complete;
            const answerVisible = Boolean(record.body.textContent.trim() || record.body.querySelector('hr'));
            if (answerVisible || complete) this.finishProgress(turn, 'complete', answerVisible);
        } else if (name === 'streamCancelled') {
            const key = value.meta?.streamRef || value.meta?.streamId || value.id || value;
            const record = this.nodes.get(value) || turn.entries.get(key);
            if (record) {
                record.node.dataset.state = 'cancelled';
                record.node.setAttribute('aria-busy', 'false');
                record.node.remove();
                record.cancelled = true;
                // Retain identity aliases so late chunks cannot recreate a withdrawn answer.
                record.turn.entries.set(key, record);
                this.nodes.set(value, record);
                turn = record.turn;
            }
            this.finishProgress(turn, 'cancelled');
        } else if (name === 'reasoning' && value.text?.trim()) {
            turn.work.hidden = false;
            turn.hasDetails = true;
            turn.reasoningText = mergeReasoningText(turn.reasoningText, value.text, value.chunkType);
            turn.reasoning.textContent = turn.reasoningText;
            turn.reasoning.hidden = false;
            if (turn.status.textContent === 'Waiting for the Agent...') turn.status.hidden = true;
        } else if (name === 'toolCall') {
            turn.work.hidden = false;
            turn.hasDetails = true;
            const key = value.id || value.name;
            let row = turn.toolRows.get(key);
            if (!row) {
                row = this.createElement('li', 'work-tool');
                turn.toolRows.set(key, row);
                turn.tools.append(row);
            }
            row.dataset.status = (value.status || 'unknown').toLowerCase();
            row.textContent = `${value.name}: ${value.status || 'status not provided'}`;
            turn.tools.hidden = false;
            if (turn.status.textContent === 'Waiting for the Agent...') turn.status.hidden = true;
        } else if (name === 'informative' && value.text) {
            turn.work.hidden = false;
            turn.hasDetails = true;
            turn.status.textContent = value.text;
            turn.status.hidden = false;
        } else if (name === 'typing' && turn.progressEndedAt === null) {
            turn.work.hidden = false;
        }
        if (follow) this.scrollToLatest();
    }

    interrupt() {
        const follow = this.isFollowing();
        if (this.turn) {
            for (const { node, status } of new Set(this.turn.entries.values())) {
                if (!['streaming', 'pending'].includes(node.dataset.state)) continue;
                node.dataset.state = 'interrupted';
                node.setAttribute('aria-busy', 'false');
                if (!node.querySelector('.message-text').hasChildNodes()) {
                    node.remove();
                    continue;
                }
                status.textContent = 'Partial reply — not completed.';
                status.hidden = false;
            }
            this.finishProgress(this.turn, 'failed');
        }
        if (follow) this.scrollToLatest();
    }
}
