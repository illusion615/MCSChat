import { Utils } from '../../../utils/helpers.js';

const ALLOWED_TAGS = [
  'p', 'br', 'strong', 'em', 'del', 'blockquote', 'ul', 'ol', 'li', 'pre', 'code',
  'a', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td'
];

const ALLOWED_ATTR = ['href', 'title', 'start', 'colspan', 'rowspan', 'align'];
const SAFE_LINK_PROTOCOL_RE = /^(?:https?:|mailto:|#)/i;

/**
 * Close an unclosed Markdown code fence on a parser snapshot without mutating source text.
 * Matches the lightweight ConversationView streaming fence snapshot contract.
 * @param {string} text
 * @returns {string}
 */
export function markdownSnapshot(text) {
  const raw = String(text ?? '');
  let fence = null;
  for (const line of raw.split(/\r?\n/)) {
    const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!match) continue;
    if (fence === null) {
      if (match[1][0] === '`' && match[2].includes('`')) continue;
      fence = match[1];
    } else if (match[1][0] === fence[0] && match[1].length >= fence.length && !match[2].trim()) {
      fence = null;
    }
  }
  return fence ? `${raw}${raw.endsWith('\n') ? '' : '\n'}${fence}` : raw;
}

function formatInlineMarkdown(escapedLine, complete) {
  const codeSpans = [];
  let out = escapedLine.replace(/`([^`]+)`/g, (_m, code) => {
    const idx = codeSpans.push(`<code>${code}</code>`) - 1;
    return `\u0000CODE_${idx}\u0000`;
  });

  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, rawHref) => {
    const decodedHref = rawHref
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#039;/g, "'");
    if (!SAFE_LINK_PROTOCOL_RE.test(decodedHref)) {
      return `<a>${label}</a>`;
    }
    const safeHref = Utils.escapeHtml(decodedHref);
    if (!complete) {
      return `<a aria-disabled="true">${label}</a>`;
    }
    if (decodedHref.startsWith('#')) {
      return `<a href="${safeHref}">${label}</a>`;
    }
    return `<a href="${safeHref}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });

  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>');
  out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>');

  return out.replace(/\u0000CODE_(\d+)\u0000/g, (_m, i) => codeSpans[Number(i)] || '');
}

function renderBuiltInSafeMarkdown(snapshotText, complete) {
  const lines = snapshotText.split(/\r?\n/);
  const blocks = [];
  let inFence = null;
  let codeLines = [];
  let listType = null;
  let listItems = [];

  const flushList = () => {
    if (!listType || !listItems.length) return;
    const cls = listType === 'ul' ? ' class="md-list"' : '';
    blocks.push(`<${listType}${cls}>${listItems.join('')}</${listType}>`);
    listType = null;
    listItems = [];
  };

  for (const line of lines) {
    const fenceMatch = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fenceMatch) {
      if (inFence === null) {
        if (!(fenceMatch[1][0] === '`' && fenceMatch[2].includes('`'))) {
          flushList();
          inFence = fenceMatch[1];
          codeLines = [];
          continue;
        }
      } else if (
        fenceMatch[1][0] === inFence[0] &&
        fenceMatch[1].length >= inFence.length &&
        !fenceMatch[2].trim()
      ) {
        blocks.push(`<pre><code>${Utils.escapeHtml(codeLines.join('\n'))}</code></pre>`);
        inFence = null;
        codeLines = [];
        continue;
      }
    }

    if (inFence !== null) {
      codeLines.push(line);
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) {
      flushList();
      continue;
    }

    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushList();
      blocks.push('<hr>');
      continue;
    }

    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      flushList();
      const level = headingMatch[1].length;
      blocks.push(`<h${level}>${formatInlineMarkdown(Utils.escapeHtml(headingMatch[2]), complete)}</h${level}>`);
      continue;
    }

    const ulMatch = /^[-*+]\s+(.+)$/.exec(trimmed);
    if (ulMatch) {
      if (listType && listType !== 'ul') flushList();
      listType = 'ul';
      listItems.push(`<li>${formatInlineMarkdown(Utils.escapeHtml(ulMatch[1]), complete)}</li>`);
      continue;
    }

    const olMatch = /^\d+\.\s+(.+)$/.exec(trimmed);
    if (olMatch) {
      if (listType && listType !== 'ol') flushList();
      listType = 'ol';
      listItems.push(`<li>${formatInlineMarkdown(Utils.escapeHtml(olMatch[1]), complete)}</li>`);
      continue;
    }

    const quoteMatch = /^>\s?(.*)$/.exec(trimmed);
    if (quoteMatch) {
      flushList();
      blocks.push(`<blockquote><p>${formatInlineMarkdown(Utils.escapeHtml(quoteMatch[1]), complete)}</p></blockquote>`);
      continue;
    }

    flushList();
    blocks.push(`<p>${formatInlineMarkdown(Utils.escapeHtml(line), complete)}</p>`);
  }

  flushList();
  if (inFence !== null) {
    blocks.push(`<pre><code>${Utils.escapeHtml(codeLines.join('\n'))}</code></pre>`);
  }
  return blocks.join('');
}

function resolveDocument(nodeOrDoc) {
  if (nodeOrDoc && typeof nodeOrDoc.createElement === 'function') {
    return nodeOrDoc;
  }
  return nodeOrDoc?.ownerDocument || document;
}

/**
 * Standalone safe message renderer for <unified-chat>.
 * Reuses the verified safe Markdown + streaming link/table rules from ConversationView
 * when local marked + DOMPurify are loaded, with an escaped built-in fallback for zero-dependency embeds.
 */
export class MessageRenderer {
  /**
   * Render assistant Markdown content into a message-text container safely.
   * @param {HTMLElement} targetEl
   * @param {string} rawText
   * @param {{ complete?: boolean }} [options]
   */
  static renderSafeContent(targetEl, rawText, options = {}) {
    if (!targetEl) return;
    const complete = options.complete !== false;
    const source = String(rawText ?? '');
    targetEl.dataset.rawText = source;

    if (!source) {
      targetEl.textContent = '';
      return;
    }

    const snapshot = markdownSnapshot(source);
    const markdown = globalThis.marked;
    const purifier = globalThis.DOMPurify;
    const canUseSanitizedMarkdown = (
      typeof markdown?.parse === 'function' &&
      typeof purifier?.sanitize === 'function' &&
      purifier.isSupported !== false
    );

    if (canUseSanitizedMarkdown) {
      const parsed = markdown.parse(snapshot, { gfm: true, breaks: true });
      if (typeof parsed !== 'string') {
        throw new Error('The Markdown parser did not return synchronous HTML.');
      }
      const sanitized = purifier.sanitize(parsed, {
        ALLOWED_TAGS,
        ALLOWED_ATTR,
        ALLOW_ARIA_ATTR: false,
        ALLOW_DATA_ATTR: false,
      }).trim();
      targetEl.innerHTML = sanitized;
      if (typeof targetEl.hasChildNodes === 'function' ? !targetEl.hasChildNodes() : !sanitized) {
        targetEl.textContent = '[No supported Markdown content to display.]';
        return;
      }
    } else {
      targetEl.innerHTML = renderBuiltInSafeMarkdown(snapshot, complete);
    }

    const d = resolveDocument(targetEl);
    if (typeof targetEl.querySelectorAll === 'function') {
      for (const link of targetEl.querySelectorAll('a')) {
        const href = link.getAttribute?.('href') || '';
        if (!complete || (href && !SAFE_LINK_PROTOCOL_RE.test(href))) {
          link.removeAttribute?.('href');
          if (!complete) link.setAttribute?.('aria-disabled', 'true');
        } else if (href && !href.startsWith('#')) {
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.setAttribute?.('target', '_blank');
          link.setAttribute?.('rel', 'noopener noreferrer');
        }
      }
      for (const table of targetEl.querySelectorAll('table')) {
        if (table.parentNode?.classList?.contains?.('message-table')) continue;
        const wrapper = d.createElement('div');
        wrapper.className = 'message-table';
        wrapper.tabIndex = 0;
        wrapper.setAttribute('role', 'region');
        wrapper.setAttribute('aria-label', 'Scrollable answer table');
        if (typeof table.replaceWith === 'function') {
          table.replaceWith(wrapper);
          wrapper.appendChild(table);
        }
      }
    }
  }

  /**
   * Render a semantic message node for <unified-chat>.
   * @param {Document|ShadowRoot} doc
   * @param {{ role: 'user'|'assistant'|'system', text: string, timestamp?: string }} message
   * @param {Object} [options]
   * @returns {HTMLElement}
   */
  static renderMessage(doc, message, options = {}) {
    const d = resolveDocument(doc);
    const {
      showAvatars = true,
      userAvatarNode = null,
      assistantAvatarNode = null,
      showTimestamp = true,
      audioIconNode = null,
      copyIconNode = null,
      suggestions = undefined,
      domains = undefined,
      userLayout = 'bubble',
      assistantLayout = 'default',
      duration = undefined,
      enableCopy = true,
      enableSpeak = true,
      complete = true,
    } = options;

    const role = message?.role || 'assistant';
    const isUser = role === 'user';
    const isAssistant = role === 'assistant';
    const isSystem = role === 'system';

    const messageContainer = d.createElement('message-container');
    messageContainer.setAttribute('type', isUser ? 'user' : (isAssistant ? 'assistant' : 'system'));
    messageContainer.setAttribute(
      'aria-label',
      isUser ? 'User message' : (isAssistant ? 'Assistant message' : 'System message')
    );
    if (isUser && userLayout) {
      messageContainer.setAttribute('data-layout', userLayout);
    }
    if (isAssistant && assistantLayout) {
      messageContainer.setAttribute('data-layout', assistantLayout);
    }

    const shouldRenderUserAvatar = isUser && showAvatars && userLayout !== 'pill-no-avatar' && userAvatarNode;
    const shouldRenderAssistantAvatar = isAssistant && showAvatars && assistantLayout !== 'no-avatar' && assistantAvatarNode;
    if (shouldRenderUserAvatar || shouldRenderAssistantAvatar) {
      const avatarWrap = d.createElement('avatar-container');
      const host = d.createElement(isUser ? 'user-avatar' : 'assistant-avatar');
      host.appendChild(isUser ? userAvatarNode : assistantAvatarNode);
      avatarWrap.appendChild(host);
      messageContainer.appendChild(avatarWrap);
    }

    const messageBubble = d.createElement('message-bubble');
    messageBubble.setAttribute('alignment', 'vertical');

    const content = d.createElement('message-content');
    const textEl = d.createElement('message-text');
    const rawText = String(message?.text ?? '');

    if (isAssistant) {
      MessageRenderer.renderSafeContent(textEl, rawText, { complete });
    } else {
      textEl.dataset.rawText = rawText;
      textEl.textContent = rawText;
    }

    content.appendChild(textEl);
    messageBubble.appendChild(content);

    if (isSystem) {
      if (showTimestamp) {
        const metadata = d.createElement('message-metadata');
        const ts = d.createElement('timestamp');
        ts.textContent = message?.timestamp || new Date().toLocaleTimeString();
        metadata.appendChild(ts);
        messageBubble.appendChild(metadata);
      }
      messageContainer.appendChild(messageBubble);
      return messageContainer;
    }

    if (isAssistant && Array.isArray(suggestions) && suggestions.length > 0) {
      const sa = d.createElement('suggested-actions');
      suggestions.forEach((label) => {
        const btn = d.createElement('suggestion-button');
        btn.setAttribute('role', 'button');
        btn.setAttribute('tabindex', '0');
        btn.textContent = String(label ?? '');
        sa.appendChild(btn);
      });
      messageBubble.appendChild(sa);
    }

    if (isAssistant && Array.isArray(domains) && domains.length > 0) {
      const sa = d.createElement('suggested-actions');
      sa.classList.add('domain-grid');
      domains.forEach((label) => {
        const btn = d.createElement('domain-button');
        btn.setAttribute('role', 'button');
        btn.setAttribute('tabindex', '0');
        btn.textContent = String(label ?? '');
        sa.appendChild(btn);
      });
      messageBubble.appendChild(sa);
    }

    const metadata = d.createElement('message-metadata');
    if (showTimestamp) {
      const ts = d.createElement('timestamp');
      ts.textContent = message?.timestamp || new Date().toLocaleTimeString();
      metadata.appendChild(ts);
    }

    if (typeof duration === 'number' && Number.isFinite(duration)) {
      const badge = d.createElement('duration-badge');
      badge.textContent = `${duration}s`;
      metadata.appendChild(badge);
    }

    if (enableCopy) {
      const copyBtn = d.createElement('copy-button');
      copyBtn.setAttribute('role', 'button');
      copyBtn.setAttribute('tabindex', '0');
      copyBtn.setAttribute('aria-label', 'Copy message');
      copyBtn.title = 'Copy message';
      if (copyIconNode) {
        copyBtn.appendChild(copyIconNode);
      } else {
        copyBtn.textContent = 'Copy';
      }
      metadata.appendChild(copyBtn);
    }

    if (isAssistant && enableSpeak) {
      const speakBtn = d.createElement('speaker-button');
      speakBtn.setAttribute('role', 'button');
      speakBtn.setAttribute('tabindex', '0');
      speakBtn.setAttribute('aria-label', 'Read message aloud');
      speakBtn.title = 'Read message aloud';
      speakBtn.setAttribute('data-state', 'stopped');
      metadata.appendChild(speakBtn);

      const progress = d.createElement('speaker-progress');
      progress.style.setProperty('--value', '0%');
      progress.style.display = 'none';
      metadata.appendChild(progress);
    }

    if (isAssistant && audioIconNode) {
      const audioBtn = d.createElement('audio-button');
      audioBtn.setAttribute('role', 'button');
      audioBtn.setAttribute('tabindex', '0');
      audioBtn.setAttribute('aria-label', 'Audio');
      audioBtn.appendChild(audioIconNode);
      metadata.appendChild(audioBtn);
    }

    if (metadata.children?.length || metadata.childNodes?.length) {
      messageBubble.appendChild(metadata);
    }
    messageContainer.appendChild(messageBubble);
    return messageContainer;
  }
}
