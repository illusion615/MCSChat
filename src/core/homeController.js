/**
 * HomeController
 * Extracted from Application controller to isolate Agent Hub home page management,
 * drag-and-drop card ordering, website agent embedding, splash connection overlay,
 * and agent create/edit/delete overlays.
 */

import { agentManager } from '../managers/agentManager.js';
import { sessionManager } from '../managers/sessionManager.js';
import { directLineService } from '../components/directline/DirectLineService.js';
import { directEngineConnector } from '../components/directline/DirectEngineConnector.js';
import { localRouterConnector } from '../components/directline/LocalRouterConnector.js';
import { messageRenderer } from '../ui/messageRenderer.js';
import { Icon } from '../components/svg-icon-manager/index.js';
import { Utils } from '../utils/helpers.js';
import { i18n } from '../utils/i18n.js';

function createCardIconButton({ className, label, iconName, onClick }) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `icon-button home-agent-action-btn ${className}`;
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.appendChild(Icon.create(iconName, { size: '16px', color: 'currentColor' }));
    btn.addEventListener('click', (e) => {
        e.stopPropagation();
        onClick();
    });
    return btn;
}

function attachCardKeyboardActivation(element, onActivate) {
    element.tabIndex = 0;
    element.setAttribute('role', 'button');
    element.addEventListener('keydown', (e) => {
        if (e.target !== element) return;
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onActivate();
        }
    });
}

export class HomeController {
    /**
     * @param {import('./application.js').Application} app
     */
    constructor(app) {
        this.app = app;
        this._websiteContent = null;
    }

    /**
     * Show the Home page with agent cards
     */
    showHomePage() {
        const homePage = document.getElementById('homePage');
        if (!homePage) return;

        homePage.style.display = 'flex';
        this.app.mobileUtils?.forceCloseDrawers?.();

        document.querySelectorAll('[data-nav-action="backToHome"]').forEach((btn) => {
            btn.style.display = 'none';
        });

        this.renderHomeAgentCards();
        console.log('[HomeController] Home page displayed');
    }

    /**
     * Hide the Home page and show the main app
     */
    hideHomePage() {
        const homePage = document.getElementById('homePage');
        if (homePage) homePage.style.display = 'none';

        document.querySelectorAll('[data-nav-action="backToHome"]').forEach((btn) => {
            btn.style.display = 'flex';
        });
    }

    /**
     * Get saved card order from localStorage, sorted with new agents appended at end
     * @param {string[]} agentIds
     * @returns {string[]}
     */
    getOrderedAgentIds(agentIds) {
        try {
            const saved = JSON.parse(localStorage.getItem('homeCardOrder') || '[]');
            if (!Array.isArray(saved)) return agentIds;
            const ordered = saved.filter(id => agentIds.includes(id));
            const newIds = agentIds.filter(id => !ordered.includes(id));
            return [...ordered, ...newIds];
        } catch (error) {
            console.warn('[HomeController] Corrupted homeCardOrder in localStorage, resetting order:', error?.message || error);
            localStorage.removeItem('homeCardOrder');
            return agentIds;
        }
    }

    /**
     * Save card order to localStorage
     * @param {HTMLElement} grid
     */
    saveCardOrder(grid) {
        const ids = Array.from(grid.querySelectorAll('.home-agent-card'))
            .map(card => card.dataset.agentId)
            .filter(Boolean);
        localStorage.setItem('homeCardOrder', JSON.stringify(ids));
    }

    /**
     * Set up drag-and-drop handlers on the agent card grid
     * @param {HTMLElement} grid
     */
    setupCardDragAndDrop(grid) {
        let draggedCard = null;

        grid.addEventListener('dragstart', (e) => {
            const card = e.target.closest('.home-agent-card');
            if (!card) return;
            draggedCard = card;
            card.classList.add('home-card-dragging');
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', card.dataset.agentId);
        });

        grid.addEventListener('dragend', (e) => {
            const card = e.target.closest('.home-agent-card');
            if (card) card.classList.remove('home-card-dragging');
            grid.querySelectorAll('.home-card-drag-over').forEach(el => el.classList.remove('home-card-drag-over'));
            draggedCard = null;
        });

        grid.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            const target = e.target.closest('.home-agent-card');
            if (!target || target === draggedCard) return;
            grid.querySelectorAll('.home-card-drag-over').forEach(el => el.classList.remove('home-card-drag-over'));
            target.classList.add('home-card-drag-over');
        });

        grid.addEventListener('dragleave', (e) => {
            const target = e.target.closest('.home-agent-card');
            if (target) target.classList.remove('home-card-drag-over');
        });

        grid.addEventListener('drop', (e) => {
            e.preventDefault();
            const target = e.target.closest('.home-agent-card');
            if (!target || !draggedCard || target === draggedCard) return;
            target.classList.remove('home-card-drag-over');

            const cards = Array.from(grid.querySelectorAll('.home-agent-card'));
            const dragIdx = cards.indexOf(draggedCard);
            const dropIdx = cards.indexOf(target);
            if (dragIdx < dropIdx) {
                target.after(draggedCard);
            } else {
                target.before(draggedCard);
            }

            this.saveCardOrder(grid);
        });
    }

    /**
     * Render agent cards on the Home page
     */
    renderHomeAgentCards() {
        const grid = document.getElementById('homeAgentGrid');
        if (!grid) return;

        const agents = agentManager.getAllAgents();
        const agentIds = this.getOrderedAgentIds(Object.keys(agents));

        grid.innerHTML = '';

        agentIds.forEach(agentId => {
            const agent = agents[agentId];
            const stats = this.computeAgentStats(agentId);
            const hasParams = agentManager.agentHasInitParams(agentId);
            const isWebsite = agent.agentType === 'website';

            const card = document.createElement('div');
            card.className = 'home-agent-card';
            card.draggable = true;
            card.dataset.agentId = agentId;
            card.setAttribute('aria-label', agent.name);
            attachCardKeyboardActivation(card, () => this.onHomeAgentCardClick(agentId));
            const descriptionHtml = agent.description
                ? `<p class="home-agent-card-description">${Utils.escapeHtml(agent.description)}</p>`
                : '';
            let statusLabel = i18n.t('home.ready');
            if (isWebsite) {
                statusLabel = i18n.t('home.website');
            } else if (agent.agentType === 'localrouter') {
                statusLabel = i18n.t('home.localRouter');
            } else if (agent.agentType === 'directengine') {
                statusLabel = (agent.directEngine?.runtimeMode === 'new' || agent.directEngine?.runtimeFamily === 'agentic3p')
                    ? i18n.t('home.d2eNew')
                    : i18n.t('home.d2eClassic');
            }
            const paramsHtml = (!isWebsite && hasParams) ? `<span class="home-agent-params-badge">${agent.initParams.length} ${i18n.t('home.params')}</span>` : '';
            card.innerHTML = `
                <h3 class="home-agent-card-name">${Utils.escapeHtml(agent.name)}</h3>
                <div class="home-agent-card-status">
                    <span class="status-dot${isWebsite ? ' status-dot-website' : ''}"></span>
                    <span>${statusLabel}</span>
                    ${paramsHtml}
                </div>
                ${descriptionHtml}
                <div class="home-agent-card-stats">
                    <div class="home-agent-stat">
                        <span class="home-agent-stat-value">${stats.sessionCount}</span>
                        <span class="home-agent-stat-label">${i18n.t('home.conversations')}</span>
                    </div>
                    <div class="home-agent-stat">
                        <span class="home-agent-stat-value">${stats.totalDuration}</span>
                        <span class="home-agent-stat-label">${i18n.t('home.totalTime')}</span>
                    </div>
                    <div class="home-agent-stat">
                        <span class="home-agent-stat-value">${stats.messageCount}</span>
                        <span class="home-agent-stat-label">${i18n.t('home.messages')}</span>
                    </div>
                    <div class="home-agent-stat">
                        <span class="home-agent-stat-value">${stats.lastInteraction}</span>
                        <span class="home-agent-stat-label">${i18n.t('home.lastActive')}</span>
                    </div>
                </div>
            `;

            card.appendChild(createCardIconButton({
                className: 'home-agent-settings-btn',
                label: i18n.t('home.editAgent', { name: agent.name }),
                iconName: 'settings',
                onClick: () => this.showAgentEditOverlay(agentId)
            }));
            card.appendChild(createCardIconButton({
                className: 'home-agent-delete-btn',
                label: i18n.t('home.deleteAgent', { name: agent.name }),
                iconName: 'delete',
                onClick: () => this.showDeleteAgentOverlay(agentId, agent.name)
            }));

            card.addEventListener('click', () => this.onHomeAgentCardClick(agentId));
            grid.appendChild(card);
        });

        const addCard = document.createElement('div');
        addCard.className = 'home-add-card';
        const addLabel = i18n.t('home.addAgent');
        addCard.setAttribute('aria-label', addLabel);
        attachCardKeyboardActivation(addCard, () => this.showAddAgentOverlay());
        addCard.innerHTML = `
            <div class="home-add-icon" aria-hidden="true">+</div>
            <div class="home-add-label">${addLabel}</div>
        `;
        addCard.addEventListener('click', () => this.showAddAgentOverlay());
        grid.appendChild(addCard);

        this.setupCardDragAndDrop(grid);
    }

    /**
     * Request leaving the current conversation back to the Agent Hub Home page
     */
    requestBackToHome() {
        this.app.mobileUtils?.forceCloseDrawers?.();
        const currentAgent = this.app.state?.currentAgent;
        if ((currentAgent && currentAgent.agentType === 'website') || !this.app.state?.isConnected) {
            this.cleanupWebsiteAgent();
            if (this.app.state) this.app.state.isConnected = false;
            this.showHomePage();
            return;
        }
        this.showLeaveConfirmOverlay();
    }

    /**
     * Show confirmation overlay before leaving to home page
     */
    showLeaveConfirmOverlay() {
        let overlay = document.getElementById('leaveConfirmOverlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'leaveConfirmOverlay';
            overlay.className = 'init-params-overlay';
            document.body.appendChild(overlay);
        }

        overlay.innerHTML = `
            <div class="init-params-card">
                <h3>${i18n.t('leave.title')}</h3>
                <p class="init-params-desc">${i18n.t('leave.message')}</p>
                <div class="init-params-actions">
                    <button type="button" id="leaveConfirmCancelBtn" class="btn btn-secondary">${i18n.t('leave.cancel')}</button>
                    <button type="button" id="leaveConfirmOkBtn" class="btn btn-primary">${i18n.t('leave.confirm')}</button>
                </div>
            </div>
        `;
        overlay.style.display = 'flex';

        const cancelBtn = overlay.querySelector('#leaveConfirmCancelBtn');
        const okBtn = overlay.querySelector('#leaveConfirmOkBtn');
        const cleanup = () => { overlay.style.display = 'none'; };

        cancelBtn.onclick = cleanup;
        okBtn.onclick = () => {
            cleanup();
            this.cleanupWebsiteAgent();
            directLineService.disconnect();
            directEngineConnector.disconnect();
            localRouterConnector.disconnect();
            this.app.state.isConnected = false;
            this.showHomePage();
        };
    }

    /**
     * Show delete agent confirmation overlay
     * @param {string} agentId
     * @param {string} agentName
     */
    showDeleteAgentOverlay(agentId, agentName) {
        let overlay = document.getElementById('deleteAgentOverlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'deleteAgentOverlay';
            overlay.className = 'init-params-overlay';
            overlay.innerHTML = `
                <div class="init-params-card">
                    <h3>${i18n.t('delete.title')}</h3>
                    <p class="init-params-desc">${i18n.t('delete.message')}</p>
                    <p class="delete-agent-name-display"></p>
                    <div class="form-group">
                        <input type="text" id="deleteAgentConfirmInput" placeholder="${i18n.t('delete.placeholder')}" />
                    </div>
                    <div class="init-params-actions">
                        <button type="button" id="deleteAgentCancelBtn" class="btn btn-secondary">${i18n.t('delete.cancel')}</button>
                        <button type="button" id="deleteAgentConfirmBtn" class="btn btn-danger" disabled>${i18n.t('delete.confirm')}</button>
                    </div>
                </div>
            `;
            document.body.appendChild(overlay);
        }

        const nameDisplay = overlay.querySelector('.delete-agent-name-display');
        const confirmInput = overlay.querySelector('#deleteAgentConfirmInput');
        const confirmBtn = overlay.querySelector('#deleteAgentConfirmBtn');
        const cancelBtn = overlay.querySelector('#deleteAgentCancelBtn');

        nameDisplay.textContent = agentName;
        confirmInput.value = '';
        overlay.style.display = 'flex';

        const newConfirmBtn = confirmBtn.cloneNode(true);
        confirmBtn.parentNode.replaceChild(newConfirmBtn, confirmBtn);
        const newCancelBtn = cancelBtn.cloneNode(true);
        cancelBtn.parentNode.replaceChild(newCancelBtn, cancelBtn);
        const newConfirmInput = confirmInput.cloneNode(true);
        confirmInput.parentNode.replaceChild(newConfirmInput, confirmInput);

        newConfirmBtn.disabled = true;
        newConfirmInput.addEventListener('input', () => {
            newConfirmBtn.disabled = newConfirmInput.value.trim() !== agentName;
        });

        newCancelBtn.addEventListener('click', () => {
            overlay.style.display = 'none';
        });

        newConfirmBtn.addEventListener('click', async () => {
            if (newConfirmInput.value.trim() !== agentName) return;
            await agentManager.deleteAgent(agentId);
            localStorage.removeItem(`agentStats_${agentId}`);
            overlay.style.display = 'none';
            this.renderHomeAgentCards();
        });
    }

    /**
     * Compute stats for an agent from stored usage data
     * @param {string} agentId
     */
    computeAgentStats(agentId) {
        const stats = Utils.safeParseLocalStorage(`agentStats_${agentId}`, null, 'object');
        if (stats) {
            return {
                sessionCount: stats.sessionCount || 0,
                messageCount: stats.messageCount || 0,
                totalDuration: this.formatDurationShort(stats.totalDurationMs || 0),
                lastInteraction: stats.lastInteractionTs ? this.formatRelativeTime(stats.lastInteractionTs) : 'Never'
            };
        }

        return {
            sessionCount: 0,
            messageCount: 0,
            totalDuration: '0m',
            lastInteraction: 'Never'
        };
    }

    /**
     * Update stored stats for the current agent
     */
    updateCurrentAgentStats() {
        const agent = agentManager.getCurrentAgent();
        if (!agent) return;

        const key = `agentStats_${agent.id}`;
        const stats = Utils.safeParseLocalStorage(key, {}, 'object') || {};

        stats.messageCount = (stats.messageCount || 0) + 1;
        stats.lastInteractionTs = Date.now();

        const currentSession = localStorage.getItem('currentSession');
        if (currentSession && stats.lastSessionId !== currentSession) {
            stats.sessionCount = (stats.sessionCount || 0) + 1;
            stats.lastSessionId = currentSession;
            stats.sessionStartTs = Date.now();
        }

        if (stats.sessionStartTs) {
            stats.totalDurationMs = (stats.totalDurationMs || 0) + (Date.now() - (stats.lastDurationCheckTs || stats.sessionStartTs));
            stats.lastDurationCheckTs = Date.now();
        }

        localStorage.setItem(key, JSON.stringify(stats));
    }

    formatDurationShort(ms) {
        if (ms < 60000) return '<1m';
        const minutes = Math.floor(ms / 60000);
        if (minutes < 60) return `${minutes}m`;
        const hours = Math.floor(minutes / 60);
        if (hours < 24) return `${hours}h ${minutes % 60}m`;
        const days = Math.floor(hours / 24);
        return `${days}d`;
    }

    formatRelativeTime(ts) {
        const diff = Date.now() - ts;
        if (diff < 60000) return i18n.t('stats.justNow');
        if (diff < 3600000) return i18n.t('stats.minutesAgo', { n: Math.floor(diff / 60000) });
        if (diff < 86400000) return i18n.t('stats.hoursAgo', { n: Math.floor(diff / 3600000) });
        if (diff < 604800000) return i18n.t('stats.daysAgo', { n: Math.floor(diff / 86400000) });
        return new Date(ts).toLocaleDateString();
    }

    /**
     * Handle click on a Home page agent card
     */
    onHomeAgentCardClick(agentId) {
        const agent = agentManager.agents[agentId];
        if (!agent) return;

        if (agent.agentType === 'website') {
            this.openWebsiteAgent(agentId, agent);
            return;
        }

        const hasParams = agentManager.agentHasInitParams(agentId);
        this.showAgentSplashOverlay(agentId, hasParams);
    }

    /**
     * Open a website-type agent by embedding its URL in the chat area
     */
    openWebsiteAgent(agentId, agent) {
        if (!agent.websiteUrl) return;

        agentManager.setCurrentAgent(agentId);
        this.app.state.currentAgent = agent;
        this.app.state.isConnected = true;

        this.hideHomePage();
        this.app.updateAgentStatus('connected', agent.name);

        const chatWindow = document.getElementById('chatWindow');
        const inputContainer = document.getElementById('inputContainer');
        const suggestedActions = document.getElementById('suggestedActionsContainer');

        if (inputContainer) inputContainer.style.display = 'none';
        if (suggestedActions) suggestedActions.style.display = 'none';

        if (chatWindow) {
            chatWindow.innerHTML = '';
            chatWindow.classList.add('website-agent-mode');

            const iframe = document.createElement('iframe');
            iframe.className = 'website-agent-frame';
            iframe.src = agent.websiteUrl;
            iframe.title = agent.name;
            iframe.setAttribute('allow', 'accelerometer; gyroscope; autoplay; clipboard-write; encrypted-media; fullscreen');

            iframe.addEventListener('load', () => {
                this.extractWebsiteContent(iframe, agent);
            });

            chatWindow.appendChild(iframe);
        }
    }

    async extractWebsiteContent(iframe, agent) {
        let textContent = '';
        let pageTitle = '';
        const extractionDiagnostics = [];

        try {
            const doc = iframe.contentDocument || iframe.contentWindow?.document;
            if (doc && doc.body) {
                pageTitle = doc.title || '';
                textContent = doc.body.innerText || '';
            }
        } catch (error) {
            extractionDiagnostics.push(`iframe:${error?.name || 'CrossOriginBlocked'}`);
        }

        const fetchExtractedHtml = async (targetUrl, fetchOptions, sourceLabel) => {
            try {
                const resp = await fetch(targetUrl, fetchOptions);
                if (!resp.ok) {
                    extractionDiagnostics.push(`${sourceLabel}:http_${resp.status}`);
                    return null;
                }
                return this.parseHtmlToText(await resp.text());
            } catch (error) {
                extractionDiagnostics.push(`${sourceLabel}:${error?.name || 'FetchFailed'}`);
                return null;
            }
        };

        if (!textContent && agent.websiteUrl) {
            const uniqueBases = [...new Set([window.location.origin, 'http://localhost:8080'])];
            for (const base of uniqueBases) {
                const proxyUrl = `${base}/api/proxy?url=${encodeURIComponent(agent.websiteUrl)}`;
                const result = await fetchExtractedHtml(proxyUrl, { signal: AbortSignal.timeout(5000) }, `proxy(${base})`);
                if (result?.text) {
                    pageTitle = result.title;
                    textContent = result.text;
                    break;
                }
            }
        }

        if (!textContent && agent.websiteUrl) {
            const result = await fetchExtractedHtml(agent.websiteUrl, { mode: 'cors' }, 'direct_cors');
            if (result?.text) {
                pageTitle = result.title;
                textContent = result.text;
            }
        }

        if (!textContent && agent.websiteUrl && extractionDiagnostics.length > 0) {
            console.debug('[HomeController] Website content extraction fell back to empty body:', {
                url: agent.websiteUrl,
                attempts: extractionDiagnostics
            });
        }

        this._websiteContent = {
            url: agent.websiteUrl,
            title: pageTitle || agent.name,
            text: textContent,
            extractedAt: new Date().toISOString()
        };

        window.dispatchEvent(new CustomEvent('websiteContentExtracted', {
            detail: this._websiteContent
        }));
    }

    parseHtmlToText(html) {
        const parser = new DOMParser();
        const doc = parser.parseFromString(html, 'text/html');
        const title = doc.title || '';
        doc.querySelectorAll('script, style, noscript').forEach(el => el.remove());
        const text = doc.body?.innerText || '';
        return { title, text };
    }

    getWebsiteContent() {
        return this._websiteContent || null;
    }

    cleanupWebsiteAgent() {
        const chatWindow = document.getElementById('chatWindow');
        const inputContainer = document.getElementById('inputContainer');
        const suggestedActions = document.getElementById('suggestedActionsContainer');

        if (chatWindow) {
            chatWindow.classList.remove('website-agent-mode');
            const iframe = chatWindow.querySelector('.website-agent-frame');
            if (iframe) {
                iframe.src = 'about:blank';
                iframe.remove();
            }
        }

        if (inputContainer) inputContainer.style.display = '';
        if (suggestedActions) suggestedActions.style.display = '';

        this._websiteContent = null;
    }

    /**
     * Show the Agent Splash overlay (params + progress)
     */
    showAgentSplashOverlay(agentId, hasParams) {
        const overlay = document.getElementById('agentSplashOverlay');
        const paramsSection = document.getElementById('agentSplashParams');
        const progressSection = document.getElementById('agentSplashProgress');
        const actionsSection = document.getElementById('agentSplashActions');
        const cancelProgressSection = document.getElementById('agentSplashCancelProgress');
        const startBtn = document.getElementById('agentSplashStartBtn');
        const cancelBtn = document.getElementById('agentSplashCancelBtn');
        const cancelProgressBtn = document.getElementById('agentSplashCancelProgressBtn');
        const titleEl = document.getElementById('agentSplashTitle');
        if (!overlay) return;

        const agent = agentManager.agents[agentId];
        titleEl.textContent = agent?.name || agentId;

        progressSection.style.display = 'none';
        actionsSection.style.display = 'flex';
        cancelProgressSection.style.display = 'none';
        paramsSection.style.display = '';

        if (hasParams) {
            const params = agentManager.getInitParams(agentId);
            paramsSection.innerHTML = `
                <p class="params-description">This agent requires the following information before starting.</p>
                ${params.map(p => `
                    <div class="form-group">
                        <label for="splash_${p.name}">${Utils.escapeHtml(p.displayName)}:</label>
                        <input type="text" id="splash_${p.name}" name="${Utils.escapeHtml(p.name)}"
                               placeholder="Enter ${Utils.escapeHtml(p.displayName)}" required />
                    </div>
                `).join('')}
            `;
            startBtn.textContent = 'Start Session';
        } else {
            paramsSection.innerHTML = '';
            paramsSection.style.display = 'none';
            actionsSection.style.display = 'none';
        }

        overlay.style.display = 'flex';

        const newStartBtn = startBtn.cloneNode(true);
        startBtn.parentNode.replaceChild(newStartBtn, startBtn);
        const newCancelBtn = cancelBtn.cloneNode(true);
        cancelBtn.parentNode.replaceChild(newCancelBtn, cancelBtn);
        const newCancelProgressBtn = cancelProgressBtn.cloneNode(true);
        cancelProgressBtn.parentNode.replaceChild(newCancelProgressBtn, cancelProgressBtn);

        let connectionAborted = false;

        newCancelBtn.addEventListener('click', () => {
            overlay.style.display = 'none';
        });

        newCancelProgressBtn.addEventListener('click', () => {
            connectionAborted = true;
            directLineService.disconnect();
            directEngineConnector.disconnect();
            localRouterConnector.disconnect();
            this.app.state.isConnected = false;
            progressSection.style.display = 'none';
            cancelProgressSection.style.display = 'none';
            paramsSection.style.display = '';
            actionsSection.style.display = 'flex';
            document.getElementById('agentSplashStatus').textContent = 'Connecting...';
            this.showHomePage();
        });

        newStartBtn.addEventListener('click', async () => {
            await this.doAgentConnect(agentId, agent, hasParams, overlay, paramsSection, progressSection, actionsSection, cancelProgressSection, newCancelProgressBtn, () => connectionAborted);
        });

        if (!hasParams) {
            setTimeout(() => {
                this.doAgentConnect(agentId, agent, false, overlay, paramsSection, progressSection, actionsSection, cancelProgressSection, newCancelProgressBtn, () => connectionAborted);
            }, 100);
        }
    }

    async doAgentConnect(agentId, agent, hasParams, overlay, paramsSection, progressSection, actionsSection, cancelProgressSection, cancelProgressBtn, isAborted) {
        if (isAborted()) return;

        const connector = this.app.getConnectorForAgent(agent);

        if (hasParams) {
            const inputs = paramsSection.querySelectorAll('input[required]');
            let valid = true;
            inputs.forEach(input => {
                if (!input.value.trim()) { input.classList.add('input-error'); valid = false; }
                else { input.classList.remove('input-error'); }
            });
            if (!valid) return;

            const context = {};
            inputs.forEach(input => { context[input.name] = input.value.trim(); });
            connector.setInitContext(context);
        }

        actionsSection.style.display = 'none';
        paramsSection.style.display = 'none';
        progressSection.style.display = 'block';
        cancelProgressSection.style.display = 'flex';
        const statusEl = document.getElementById('agentSplashStatus');
        statusEl.textContent = 'Connecting to ' + agent.name + '...';
        statusEl.classList.remove('breathing');

        try {
            await agentManager.setCurrentAgent(agentId);

            messageRenderer.clearMessages();
            messageRenderer.setTargetWindow('chatWindow');

            const connectPayload = agent.agentType === 'directengine'
                ? (agent.directEngine || {})
                : agent.agentType === 'localrouter'
                    ? (agent.localRouter || {})
                    : agent.secret;
            const success = await connector.connect(connectPayload);
            if (isAborted()) return;

            if (success) {
                statusEl.textContent = 'Initializing conversation, please wait...';
                statusEl.classList.add('breathing');
                this.app.state.isConnected = true;
                this.app.state.currentAgent = agent;

                sessionManager.setCurrentAgentId(agentId);
                this.app.initializeSession();
                this.app.updateAgentStatus('connected', agent.name);

                const dismissSplash = () => {
                    if (isAborted()) return;
                    connector.off('message', dismissSplash);
                    connector.off('greetingTimeout', dismissSplash);

                    overlay.style.transition = 'opacity 0.4s ease';
                    overlay.style.opacity = '0';

                    const homePage = document.getElementById('homePage');
                    if (homePage && homePage.style.display !== 'none') {
                        homePage.style.transition = 'opacity 0.4s ease';
                        homePage.style.opacity = '0';
                    }

                    setTimeout(() => {
                        overlay.style.display = 'none';
                        overlay.style.opacity = '';
                        overlay.style.transition = '';
                        this.hideHomePage();
                        if (homePage) {
                            homePage.style.opacity = '';
                            homePage.style.transition = '';
                        }
                    }, 400);
                };
                connector.on('message', dismissSplash);
                connector.on('greetingTimeout', dismissSplash);

                setTimeout(() => {
                    if (overlay.style.display !== 'none') {
                        connector.off('message', dismissSplash);
                        connector.off('greetingTimeout', dismissSplash);
                        overlay.style.display = 'none';
                        this.hideHomePage();
                    }
                }, 15000);
            } else {
                statusEl.textContent = 'Connection failed. Please try again.';
                statusEl.classList.remove('breathing');
                cancelProgressBtn.textContent = 'Back';
                this.showHomePage();
            }
        } catch (error) {
            if (isAborted()) return;
            statusEl.textContent = 'Error: ' + error.message;
            statusEl.classList.remove('breathing');
            cancelProgressBtn.textContent = 'Back';
            this.showHomePage();
        }
    }

    /**
     * Show Agent Edit/Add overlay
     * @param {string|null} agentId
     */
    showAgentEditOverlay(agentId = null) {
        const overlay = document.getElementById('agentEditOverlay');
        const titleEl = document.getElementById('agentEditTitle');
        const nameInput = document.getElementById('agentEditName');
        const secretInput = document.getElementById('agentEditSecret');
        const descriptionInput = document.getElementById('agentEditDescription');
        const paramsList = document.getElementById('agentEditParamsList');
        const addParamBtn = document.getElementById('agentEditAddParamBtn');
        const saveBtn = document.getElementById('agentEditSaveBtn');
        const cancelBtn = document.getElementById('agentEditCancelBtn');
        const typeSelect = document.getElementById('agentEditType');
        const secretGroup = document.getElementById('agentEditSecretGroup');
        const urlGroup = document.getElementById('agentEditUrlGroup');
        const urlInput = document.getElementById('agentEditUrl');
        const paramsSection = document.getElementById('agentEditParamsSection');
        if (!overlay) return;

        const isEdit = agentId !== null;
        const agent = isEdit ? agentManager.agents[agentId] : null;

        titleEl.textContent = isEdit ? 'Edit Agent' : 'Add New Agent';
        nameInput.value = isEdit ? agent.name : '';
        secretInput.value = isEdit ? agent.secret : '';
        if (descriptionInput) {
            descriptionInput.value = isEdit ? (agent.description || '') : '';
        }

        const agentType = isEdit ? (agent.agentType || 'copilot') : 'copilot';
        if (typeSelect) typeSelect.value = agentType;
        if (urlInput) urlInput.value = isEdit ? (agent.websiteUrl || '') : '';

        const d2eGroup = document.getElementById('agentEditD2EGroup');
        const d2eRuntimeMode = document.getElementById('agentEditD2ERuntimeMode');
        const d2eAppClientId = document.getElementById('agentEditAppClientId');
        const d2eTenantId = document.getElementById('agentEditTenantId');
        const d2eEnvironmentId = document.getElementById('agentEditEnvironmentId');
        const d2eSchemaName = document.getElementById('agentEditSchemaName');
        const d2e = isEdit ? (agent.directEngine || {}) : {};
        if (d2eRuntimeMode) {
            d2eRuntimeMode.value = (d2e.runtimeMode === 'new' || d2e.runtimeFamily === 'agentic3p') ? 'new' : 'classic';
        }
        if (d2eAppClientId) d2eAppClientId.value = d2e.appClientId || '';
        if (d2eTenantId) d2eTenantId.value = d2e.tenantId || '';
        if (d2eEnvironmentId) d2eEnvironmentId.value = d2e.environmentId || '';
        if (d2eSchemaName) d2eSchemaName.value = d2e.schemaName || '';

        const routerGroup = document.getElementById('agentEditRouterGroup');
        const routerBaseUrl = document.getElementById('agentEditRouterBaseUrl');
        const routerApiKey = document.getElementById('agentEditRouterApiKey');
        const routerAgentId = document.getElementById('agentEditRouterAgentId');
        const routerCfg = isEdit ? (agent.localRouter || {}) : {};
        if (routerBaseUrl) routerBaseUrl.value = routerCfg.baseUrl || 'http://127.0.0.1:8090';
        if (routerApiKey) routerApiKey.value = routerCfg.apiKey || '';
        if (routerAgentId) routerAgentId.value = routerCfg.agentId || 'knowledge-new';

        const updateTypeFields = (type) => {
            const isCopilot = type === 'copilot';
            const isDirectEngine = type === 'directengine';
            const isLocalRouter = type === 'localrouter';
            const isWebsite = type === 'website';
            if (secretGroup) secretGroup.style.display = isCopilot ? '' : 'none';
            if (d2eGroup) d2eGroup.style.display = isDirectEngine ? '' : 'none';
            if (routerGroup) routerGroup.style.display = isLocalRouter ? '' : 'none';
            if (urlGroup) urlGroup.style.display = isWebsite ? '' : 'none';
            if (paramsSection) paramsSection.style.display = (isCopilot || isDirectEngine || isLocalRouter) ? '' : 'none';
            if (secretInput) secretInput.required = isCopilot;
        };
        updateTypeFields(agentType);

        if (typeSelect) {
            const newTypeSelect = typeSelect.cloneNode(true);
            typeSelect.parentNode.replaceChild(newTypeSelect, typeSelect);
            newTypeSelect.value = agentType;
            newTypeSelect.addEventListener('change', (e) => updateTypeFields(e.target.value));
        }

        const params = isEdit ? agentManager.getInitParams(agentId) : [];
        this.renderEditParams(paramsList, params);

        overlay.style.display = 'flex';

        const newAddParamBtn = addParamBtn.cloneNode(true);
        addParamBtn.parentNode.replaceChild(newAddParamBtn, addParamBtn);
        const newSaveBtn = saveBtn.cloneNode(true);
        saveBtn.parentNode.replaceChild(newSaveBtn, saveBtn);
        const newCancelBtn = cancelBtn.cloneNode(true);
        cancelBtn.parentNode.replaceChild(newCancelBtn, cancelBtn);

        newAddParamBtn.addEventListener('click', () => {
            paramsList.appendChild(this.createParamRow('', ''));
        });

        newCancelBtn.addEventListener('click', () => {
            overlay.style.display = 'none';
        });

        newSaveBtn.addEventListener('click', async () => {
            const name = nameInput.value.trim();
            const currentType = document.getElementById('agentEditType')?.value || 'copilot';
            const secret = secretInput.value.trim();
            const websiteUrl = document.getElementById('agentEditUrl')?.value.trim() || '';

            const runtimeMode = document.getElementById('agentEditD2ERuntimeMode')?.value === 'new' ? 'new' : 'classic';
            const d2eConfig = {
                appClientId: document.getElementById('agentEditAppClientId')?.value.trim() || '',
                tenantId: document.getElementById('agentEditTenantId')?.value.trim() || '',
                environmentId: document.getElementById('agentEditEnvironmentId')?.value.trim() || '',
                schemaName: document.getElementById('agentEditSchemaName')?.value.trim() || '',
                runtimeMode,
                runtimeFamily: runtimeMode === 'new' ? 'agentic3p' : 'classic',
            };

            const localRouterConfig = {
                baseUrl: document.getElementById('agentEditRouterBaseUrl')?.value.trim() || 'http://127.0.0.1:8090',
                apiKey: document.getElementById('agentEditRouterApiKey')?.value.trim() || '',
                agentId: document.getElementById('agentEditRouterAgentId')?.value.trim() || 'knowledge-new',
            };

            if (!name) return;
            if (currentType === 'copilot' && !secret) return;
            if (currentType === 'website' && !websiteUrl) return;
            if (currentType === 'directengine') {
                if (!d2eConfig.appClientId || !d2eConfig.tenantId || !d2eConfig.environmentId || !d2eConfig.schemaName) {
                    return;
                }
            }
            if (currentType === 'localrouter' && !localRouterConfig.baseUrl) {
                return;
            }

            const rows = paramsList.querySelectorAll('.param-row');
            const initParams = [];
            if (currentType === 'copilot' || currentType === 'directengine' || currentType === 'localrouter') {
                rows.forEach(row => {
                    const key = row.querySelector('.param-key-input')?.value.trim();
                    const display = row.querySelector('.param-display-input')?.value.trim();
                    if (key) initParams.push({ name: key, displayName: display || key });
                });
            }

            const savedId = await agentManager.addOrUpdateAgent(agentId, name, currentType === 'copilot' ? secret : '');
            agentManager.agents[savedId].initParams = initParams;
            agentManager.agents[savedId].agentType = currentType;
            agentManager.agents[savedId].websiteUrl = currentType === 'website' ? websiteUrl : '';
            agentManager.agents[savedId].directEngine = currentType === 'directengine' ? d2eConfig : null;
            agentManager.agents[savedId].localRouter = currentType === 'localrouter' ? localRouterConfig : null;
            const descEl = document.getElementById('agentEditDescription');
            if (descEl) {
                agentManager.agents[savedId].description = descEl.value.trim().substring(0, 200);
            }
            agentManager.agents[savedId].updatedAt = new Date().toISOString();
            await agentManager.saveAgents();

            overlay.style.display = 'none';
            this.renderHomeAgentCards();
        });
    }

    showAddAgentOverlay() {
        this.showAgentEditOverlay(null);
    }

    renderEditParams(container, params) {
        container.innerHTML = '';
        params.forEach(p => {
            container.appendChild(this.createParamRow(p.name, p.displayName));
        });
    }

    createParamRow(key, displayName) {
        const row = document.createElement('div');
        row.className = 'param-row';
        row.innerHTML = `
            <input type="text" class="param-key-input" value="${Utils.escapeHtml(key)}" placeholder="Parameter key" />
            <input type="text" class="param-display-input" value="${Utils.escapeHtml(displayName)}" placeholder="Display name" />
            <button type="button" class="agent-btn agent-btn-delete param-remove-btn" title="Remove">×</button>
        `;
        row.querySelector('.param-remove-btn').addEventListener('click', () => row.remove());
        return row;
    }
}
