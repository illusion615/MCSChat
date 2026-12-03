/**
 * AI Companion Module
 * Coordinates AI-powered conversation analysis, title generation, LLM streaming,
 * and sub-controllers (CompanionThinkingController, CompanionKPIService,
 * CompanionSpeechController, ModelRegistry, AutoQAEngine).
 *
 * Version: 3.2.0
 */

import { DOMUtils } from '../utils/domUtils.js';
import { Utils } from '../utils/helpers.js';
import { SecureStorage } from '../utils/secureStorage.js';
import { speechEngine } from '../services/speechEngine.js';
import { messageRenderer } from '../ui/messageRenderer.js';
import { promptManager } from './promptManager.js';
import { AutoQAEngine } from './autoQAEngine.js';
import { ModelRegistry } from './modelRegistry.js';
import { CompanionSpeechController } from './companionSpeechController.js';
import { CompanionThinkingController } from './companionThinkingController.js';
import { CompanionKPIService } from './companionKPIService.js';

const AI_COMPANION_VERSION = '3.2.0';
console.log(`🤖 [AICompanion] Version ${AI_COMPANION_VERSION} loaded`);

function updateButtonIcon(button, iconName) {
    if (!button || !window.Icon?.create) return;
    const iconElement = window.Icon.create(iconName, {
        size: '18px',
        color: 'currentColor',
        fillMode: iconName === 'user' ? 'outline' : 'auto'
    });
    button.innerHTML = '';
    button.appendChild(iconElement);
}

export class AICompanion {
    constructor() {
        this.isEnabled = false;
        this.currentProvider = 'openai';
        this.titleUpdateTimeout = null;
        this.currentConversationTitle = 'Agent Conversation';
        this.conversationContext = [];

        this.cleanCorruptedLocalStorage();

        // Thinking simulation state (managed by CompanionThinkingController)
        this.currentThinkingMessage = null;
        this.isThinkingSimulationActive = false;
        this.shouldEndThinkingNaturally = false;
        this.thinkingCompletionPromise = null;
        this.thinkingCompletionResolve = null;
        this.currentThinkingDiv = null;
        this.currentThinkingContent = '';
        this.thinkingPromptIndex = 0;
        this.currentUserMessage = null;

        this.lastKPIAnalysisContext = '';
        this.isQuickActionInProgress = false;

        this.kpiData = {
            accuracy: 0,
            helpfulness: 0,
            completeness: 0,
            humanlikeness: 0,
            efficiency: 0,
            consumption: 0,
            changes: 0,
            trend: 'stable'
        };
        this.previousKpiData = { ...this.kpiData };
        this.lastHLSEvaluation = null;

        this.timeTracking = {
            conversationStart: null,
            lastUserMessage: null,
            responseTime: null,
            totalConversationTime: 0,
            messageCount: 0,
            avgResponseTime: 0
        };

        // Extracted domain sub-controllers
        this.autoQAEngine = new AutoQAEngine(this);
        this.autoQA = this.autoQAEngine;
        this.modelRegistry = new ModelRegistry(this);
        this.speechController = new CompanionSpeechController(this);
        this.thinkingController = new CompanionThinkingController(this);
        this.kpiService = new CompanionKPIService(this);

        this.tokenTracking = {
            conversationTokens: 0,
            modelTokens: this.modelRegistry.loadModelTokens(),
            currentConversationId: null
        };

        this.kpiOptimization = {
            lastLLMCallTime: 0,
            debounceDelay: 2000,
            isLLMAnalysisInProgress: false,
            pendingAnalysis: null
        };

        this.speechSettings = {
            autoSpeak: false,
            voiceInput: false,
            playThinkingContent: false,
            provider: 'web_speech',
            selectedVoice: '',
            speechRate: 1.0,
            speechVolume: 1.0,
            naturalness: 0.8,
            autoDetectLanguage: false,
            enableLanguageDetection: false,
            continuousLanguageDetection: false,
            candidateLanguages: ['en-US', 'es-ES', 'fr-FR', 'de-DE', 'zh-CN'],
            azureSettings: {
                subscriptionKey: '',
                region: 'eastus',
                voiceName: 'en-US-JennyNeural'
            }
        };

        this.speechState = {
            isInitialized: false,
            currentProvider: null,
            availableVoices: [],
            capabilities: {},
            isProcessing: false,
            isRecording: false
        };

        this.initializeElements();
        this.loadSettings();
        this.setupRealTimeSync();
        this._initialized = false;
        this._speechInitializing = null;
    }

    /**
     * Initialize DOM elements
     * @private
     */
    initializeElements() {
        this.elements = {
            llmPanel: DOMUtils.getElementById('llmAnalysisPanel'),
            llmChatWindow: DOMUtils.getElementById('llmChatWindow'),
            chatWindow: DOMUtils.getElementById('chatWindow'),
            llmStatus: DOMUtils.getElementById('llmStatus'),
            llmModelName: DOMUtils.getElementById('llmModelName'),
            companionStatusPanel: DOMUtils.getElementById('companionStatusPanel'),
            toggleButton: DOMUtils.getElementById('toggleCitationPreviewBtn'),
            expandButton: DOMUtils.getElementById('expandAiCompanionBtn'),
            agentConversationTitle: DOMUtils.getElementById('agentConversationTitle'),
            aiNotificationsArea: DOMUtils.getElementById('aiCompanionNotifications'),
            kpiAccuracy: DOMUtils.getElementById('kpiAccuracy'),
            kpiHelpfulness: DOMUtils.getElementById('kpiHelpfulness'),
            kpiCompleteness: DOMUtils.getElementById('kpiCompleteness'),
            kpiEfficiency: DOMUtils.getElementById('kpiEfficiency'),
            kpiChanges: DOMUtils.getElementById('kpiChanges'),
            kpiAccuracyBar: DOMUtils.getElementById('kpiAccuracyBar'),
            kpiHelpfulnessBar: DOMUtils.getElementById('kpiHelpfulnessBar'),
            kpiCompletenessBar: DOMUtils.getElementById('kpiCompletenessBar'),
            kpiEfficiencyBar: DOMUtils.getElementById('kpiEfficiencyBar'),
            kpiChangesTrend: DOMUtils.getElementById('kpiChangesTrend'),
            kpiModal: DOMUtils.getElementById('kpiModal'),
            kpiModalTitle: DOMUtils.getElementById('kpiModalTitle'),
            kpiModalScore: DOMUtils.getElementById('kpiModalScore'),
            kpiModalDetails: DOMUtils.getElementById('kpiModalDetails'),
            kpiModalMessages: DOMUtils.getElementById('kpiModalMessages'),
            kpiModalClose: DOMUtils.getElementById('kpiModalClose'),
            kpiConsumption: DOMUtils.getElementById('kpiConsumption'),
            kpiConsumptionBar: DOMUtils.getElementById('kpiConsumptionBar'),
            modelComparisonTable: DOMUtils.getElementById('modelComparisonTable'),
            refreshModelComparisonBtn: DOMUtils.getElementById('refreshModelComparisonBtn'),
            resetAllModelsBtn: DOMUtils.getElementById('resetAllModelsBtn'),
            registeredModelsTable: DOMUtils.getElementById('registeredModelsTable'),
            managePromptsBtn: DOMUtils.getElementById('managePromptsBtn')
        };

        this.kpiService.setupKPIClickHandlers();
        this.initializeIconsWhenReady();
    }

    async initializeIconsWhenReady() {
        try {
            if (window.Icon?.waitForLoad) {
                await window.Icon.waitForLoad();
            }
            this.initializeIcons();
        } catch (error) {
            console.warn('[AICompanion] Error waiting for icon collection, using fallback icons:', error);
            this.initializeIcons();
        }
    }

    initializeIcons() {
        if (!window.Icon?.create) return;

        if (this.elements.toggleButton && this.elements.toggleButton.children.length === 0) {
            this.elements.toggleButton.appendChild(window.Icon.create('kpi', { size: '18px', color: '#333' }));
        }
        if (this.elements.expandButton && this.elements.expandButton.children.length === 0) {
            this.elements.expandButton.appendChild(window.Icon.create('expandPanel', { size: '18px', color: '#333' }));
        }
        const companionIconElement = DOMUtils.getElementById('companionIcon');
        if (companionIconElement && companionIconElement.children.length === 0) {
            companionIconElement.appendChild(window.Icon.create('aiCompanion', { size: '32px', color: '#333' }));
        }
    }

    loadSettings() {
        this.isEnabled = localStorage.getItem('enableLLM') === 'true';
        this.currentProvider = localStorage.getItem('selectedApiProvider') || 'openai';

        this.speechSettings.autoSpeak = localStorage.getItem('speechAutoSpeak') === 'true';
        this.speechSettings.voiceInput = localStorage.getItem('speechVoiceInput') === 'true';
        this.speechSettings.playThinkingContent = localStorage.getItem('speechPlayThinking') === 'true';
        this.speechSettings.provider = localStorage.getItem('speechProvider') || 'web_speech';
        this.speechSettings.selectedVoice = localStorage.getItem('speechSelectedVoice') || '';
        this.speechSettings.speechRate = parseFloat(localStorage.getItem('speechRate')) || 1.0;
        this.speechSettings.speechVolume = parseFloat(localStorage.getItem('speechVolume')) || 1.0;
        this.speechSettings.naturalness = parseFloat(localStorage.getItem('speechNaturalness')) || 0.8;

        const azureSettings = localStorage.getItem('speechAzureSettings');
        if (azureSettings) {
            const parsedAzure = Utils.safeParseLocalStorage('speechAzureSettings', {}, 'object');
            if (parsedAzure && Object.keys(parsedAzure).length > 0) {
                this.speechSettings.azureSettings = { ...this.speechSettings.azureSettings, ...parsedAzure };
            }
        }

        this.speechSettings.autoDetectLanguage = localStorage.getItem('speechAutoDetectLanguage') === 'true';
        this.speechSettings.enableLanguageDetection = localStorage.getItem('speechEnableLanguageDetection') === 'true';
        this.speechSettings.continuousLanguageDetection = localStorage.getItem('speechContinuousLanguageDetection') === 'true';

        const candidateLanguages = Utils.safeParseLocalStorage('speechCandidateLanguages', null, 'array');
        if (candidateLanguages) {
            this.speechSettings.candidateLanguages = candidateLanguages;
        }

        const thinkingDelayValue = localStorage.getItem('aiCompanionThinkingDisplayDelay');
        this.thinkingDisplayDelay = thinkingDelayValue ? parseFloat(thinkingDelayValue) : 2;
        this.thinkingDisplayDelay = Math.max(0, Math.min(10, this.thinkingDisplayDelay));

        if (speechEngine) {
            speechEngine.settings.azureSettings = { ...this.speechSettings.azureSettings };
            speechEngine.saveSettings();
            speechEngine.setAutoDetectLanguage(this.speechSettings.autoDetectLanguage);
            speechEngine.setLanguageDetection(
                this.speechSettings.enableLanguageDetection,
                this.speechSettings.continuousLanguageDetection,
                this.speechSettings.candidateLanguages
            );
        }
    }

    cleanCorruptedLocalStorage() {
        const keysToCheck = [
            'speechAzureSettings',
            'speechCandidateLanguages',
            'aiCompanion_modelTokens',
            'aiCompanion_userPrompts',
            'knowledgeHub_documents'
        ];

        keysToCheck.forEach((key) => {
            try {
                const value = localStorage.getItem(key);
                if (value && (value === '[object Object]' || value === '[object Array]')) {
                    localStorage.removeItem(key);
                }
            } catch (error) {
                console.warn(`[AICompanion] Error checking localStorage key ${key}:`, error);
            }
        });
    }

    reloadSettings() {
        this.loadSettings();
        this.updateStatus();
        this.togglePanel(this.isEnabled);
        this.modelRegistry.syncModelDropdownSelection();
        this.modelRegistry.updateTokenDisplays();
    }

    setupRealTimeSync() {
        window.addEventListener('conversationUpdate', (e) => {
            this.updateConversationContext(e.detail);
        });

        window.addEventListener('completeMessage', (e) => {
            this.updateConversationContext(e.detail);

            const activity = e.detail;
            if (activity?.from && activity.from.id !== 'user' && activity.text) {
                import('../services/speechQueueManager.js').then(({ speechQueueManager }) => {
                    speechQueueManager.enqueue({
                        text: activity.text,
                        type: activity.type || 'agent',
                        id: activity.id,
                        from: activity.from,
                        timestamp: Date.now(),
                        metadata: {
                            ...activity,
                            isStreaming: activity.streamingMetadata?.isRealtime || false,
                            streamingMetadata: activity.streamingMetadata || null
                        },
                        forceSpeak: false
                    });
                }).catch((error) => {
                    console.error('[AICompanion] Failed to import speech queue manager:', error);
                    this.speechController.handleAgentMessage(activity.text);
                });
            }
        });

        window.addEventListener('eventActivity', (e) => {
            this.updateConversationContext(e.detail);
        });

        window.addEventListener('sessionChanged', () => {
            this.resetConversationContext();
        });

        window.addEventListener('conversationChanged', (event) => {
            if (event.detail?.conversationId) {
                this.modelRegistry.setConversationId(event.detail.conversationId);
            }
        });
    }

    updateConversationContext(activity) {
        if (!activity || !activity.from) return;

        const messageData = {
            role: activity.from.id === 'user' ? 'user' : 'assistant',
            content: activity.text || '',
            timestamp: activity.timestamp || new Date().toISOString(),
            attachments: activity.attachments || [],
            suggestedActions: activity.suggestedActions
        };

        this.conversationContext.push(messageData);
        if (this.conversationContext.length > 100) {
            this.conversationContext = this.conversationContext.slice(-100);
        }

        this.updateContextIndicator();

        if (messageData.role === 'assistant' && this.isEnabled) {
            this.kpiService.analyzeMessageForKPIs(messageData).catch((error) => {
                console.error('[AI Companion] Error in async KPI analysis:', error);
            });
        }
    }

    resetConversationContext() {
        this.conversationContext = [];
        this.lastKPIAnalysisContext = '';
        this.kpiService.resetKPIs();
        this.updateContextIndicator();
    }

    /**
     * Initialize AI companion panel (idempotent)
     */
    async initialize() {
        if (this._initialized) {
            return;
        }
        this._initialized = true;
        this.initializePanelState();
        this.attachEventListeners();
        this.updateStatus();
        this.modelRegistry.updateTokenDisplays();

        await this.speechController.initializeSpeech();
    }

    initializePanelState() {
        this.togglePanel(this.isEnabled);
        if (this.isEnabled) {
            this.updateStatus();
        }
    }

    attachEventListeners() {
        if (this.elements.toggleButton) {
            DOMUtils.addEventListener(this.elements.toggleButton, 'click', () => {
                const isVisible = !this.elements.llmPanel.classList.contains('collapsed');
                this.togglePanel(!isVisible);
            });
        }

        if (this.elements.expandButton) {
            DOMUtils.addEventListener(this.elements.expandButton, 'click', () => {
                this.toggleExpandPanel();
            });
        }

        window.addEventListener('messageRendered', () => {
            this.updateContextIndicator();
            if (this.isEnabled) {
                this.scheduleConversationTitleUpdate();
            }
        });

        const ollamaModelSelect = DOMUtils.getElementById('ollamaModelSelect');
        if (ollamaModelSelect) {
            DOMUtils.addEventListener(ollamaModelSelect, 'change', () => {
                this.handleModelChange();
            });
        }

        window.addEventListener('providerChanged', () => {
            this.handleModelChange();
        });

        if (this.elements.refreshModelComparisonBtn) {
            DOMUtils.addEventListener(this.elements.refreshModelComparisonBtn, 'click', () => {
                this.modelRegistry.updateModelComparisonView();
            });
        }

        if (this.elements.resetAllModelsBtn) {
            DOMUtils.addEventListener(this.elements.resetAllModelsBtn, 'click', () => {
                this.modelRegistry.resetAllModelTokens();
            });
        }

        if (this.elements.managePromptsBtn) {
            DOMUtils.addEventListener(this.elements.managePromptsBtn, 'click', () => {
                this.openPromptManagementModal();
            });
        }
    }

    openPromptManagementModal() {
        const modal = DOMUtils.createElement('div', { className: 'prompt-modal-overlay' });
        const modalContent = DOMUtils.createElement('div', { className: 'prompt-modal-content' });
        const header = DOMUtils.createElement('div', { className: 'prompt-modal-header' });

        header.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center;">
                <h2>AI Companion Prompt Management</h2>
                <button id="closePromptModal" class="prompt-modal-close">&times;</button>
            </div>
        `;

        const body = DOMUtils.createElement('div', { className: 'prompt-modal-body' });
        body.appendChild(promptManager.createPromptManagementUI());

        modalContent.appendChild(header);
        modalContent.appendChild(body);
        modal.appendChild(modalContent);

        header.querySelector('#closePromptModal')?.addEventListener('click', () => modal.remove());
        modal.addEventListener('click', (e) => {
            if (e.target === modal) modal.remove();
        });

        const escapeHandler = (e) => {
            if (e.key === 'Escape') {
                modal.remove();
                document.removeEventListener('keydown', escapeHandler);
            }
        };
        document.addEventListener('keydown', escapeHandler);
        document.body.appendChild(modal);
    }

    handleModelChange() {
        this.currentProvider = localStorage.getItem('selectedApiProvider') || 'openai';
        this.updateStatus();
        this.modelRegistry.updateModelComparisonView();
        if (this.elements.llmModelName) {
            this.elements.llmModelName.textContent = this.modelRegistry.getCurrentModelName();
        }
    }

    togglePanel(show) {
        if (!this.elements.llmPanel) return;

        this.elements.llmPanel.style.display = '';
        if (show) {
            DOMUtils.removeClass(this.elements.llmPanel, 'collapsed');
        } else {
            DOMUtils.addClass(this.elements.llmPanel, 'collapsed');
        }

        const agentChatPanel = document.getElementById('agentChatPanel');
        if (agentChatPanel) {
            if (show) {
                DOMUtils.removeClass(agentChatPanel, 'companion-hidden');
            } else {
                DOMUtils.addClass(agentChatPanel, 'companion-hidden');
                DOMUtils.removeClass(agentChatPanel, 'companion-expanded');
            }
        }

        if (this.elements.toggleButton) {
            this.elements.toggleButton.style.display = this.isEnabled ? 'inline-flex' : 'none';
        }

        if (show) {
            this.updateStatus();
            this.modelRegistry.updateTokenDisplays();
            this.modelRegistry.syncModelDropdownSelection();
            setTimeout(() => this.modelRegistry.syncModelDropdownSelection(), 1000);
        }

        if (show && !this.elements.llmPanel.hasAttribute('data-initialized')) {
            this.initializePanel();
            this.elements.llmPanel.setAttribute('data-initialized', 'true');
        }
    }

    _applyPanelExpandedState(expanded, agentChatPanel) {
        if (!this.elements.llmPanel) return;

        if (expanded) {
            DOMUtils.addClass(this.elements.llmPanel, 'expanded');
            if (agentChatPanel) {
                DOMUtils.addClass(agentChatPanel, 'companion-expanded');
                DOMUtils.removeClass(agentChatPanel, 'companion-hidden');
            }
            if (this.elements.expandButton) {
                this.elements.expandButton.title = 'Restore default panel width';
                this.elements.expandButton.setAttribute('aria-label', 'Restore Default AI Companion Width');
                updateButtonIcon(this.elements.expandButton, 'arrowLeft');
            }
        } else {
            DOMUtils.removeClass(this.elements.llmPanel, 'expanded');
            if (agentChatPanel) {
                DOMUtils.removeClass(agentChatPanel, 'companion-expanded');
            }
            if (this.elements.expandButton) {
                this.elements.expandButton.title = 'Expand panel to 50/50 layout';
                this.elements.expandButton.setAttribute('aria-label', 'Expand AI Companion Panel');
                updateButtonIcon(this.elements.expandButton, 'arrowRight');
            }
        }
    }

    toggleExpandPanel() {
        if (!this.elements.llmPanel) return;
        const nextExpanded = !this.elements.llmPanel.classList.contains('expanded');
        this._applyPanelExpandedState(nextExpanded, document.getElementById('agentChatPanel'));
        localStorage.setItem('aiCompanionExpanded', nextExpanded.toString());
    }

    initializePanel() {
        this.updateContextIndicator();
        const wasExpanded = localStorage.getItem('aiCompanionExpanded') === 'true';
        const agentChatPanel = document.getElementById('agentChatPanel');

        if (wasExpanded && this.elements.llmPanel && !this.elements.llmPanel.classList.contains('expanded')) {
            this._applyPanelExpandedState(true, agentChatPanel);
        } else {
            this._applyPanelExpandedState(false, agentChatPanel);
            if (agentChatPanel) {
                DOMUtils.removeClass(agentChatPanel, 'companion-hidden');
            }
        }
    }

    updateStatus() {
        if (!this.elements.llmStatus) return;

        if (!this.isEnabled) {
            if (this.elements.companionStatusPanel) {
                this.elements.companionStatusPanel.style.display = 'none';
            } else {
                this.elements.llmStatus.style.display = 'none';
                if (this.elements.llmModelName) this.elements.llmModelName.style.display = 'none';
            }
            return;
        }

        if (this.elements.companionStatusPanel) {
            const showModel = localStorage.getItem('showCompanionModel') !== 'false';
            this.elements.companionStatusPanel.style.display = showModel ? '' : 'none';
        } else {
            this.elements.llmStatus.style.display = '';
            if (this.elements.llmModelName) this.elements.llmModelName.style.display = '';
        }

        if (this.currentProvider === 'ollama') {
            const ollamaModel = localStorage.getItem('ollamaSelectedModel') || 'No Model Selected';
            if (this.elements.llmModelName) {
                this.elements.llmModelName.textContent = ollamaModel !== 'No Model Selected' ? `Companion Model: ${ollamaModel}` : '';
            }
            this.testOllamaConnectionRealTime();
            return;
        }

        const keyName = this.currentProvider === 'openai-compatible'
            ? 'openaiCompatibleApiKey'
            : `${this.currentProvider}ApiKey`;
        SecureStorage.retrieve(keyName).then((apiKey) => {
            const providerName = this.currentProvider.charAt(0).toUpperCase() + this.currentProvider.slice(1);
            if (this.elements.llmModelName) {
                if (this.currentProvider === 'azure') {
                    const deployment = localStorage.getItem('azureDeployment');
                    this.elements.llmModelName.textContent = deployment ? `Companion Model: Azure: ${deployment}` : 'Companion Model: Azure OpenAI';
                } else if (this.currentProvider === 'openai-compatible') {
                    const displayName = localStorage.getItem('openaiCompatibleDisplayName');
                    const modelName = localStorage.getItem('openaiCompatibleModel');
                    this.elements.llmModelName.textContent = `Companion Model: ${displayName || modelName || 'OpenAI Compatible'}`;
                } else {
                    this.elements.llmModelName.textContent = providerName ? `Companion Model: ${providerName}` : '';
                }
            }

            const isConfigured = this.currentProvider === 'azure'
                ? Boolean(apiKey && localStorage.getItem('azureEndpoint') && localStorage.getItem('azureDeployment'))
                : Boolean(apiKey);
            this.elements.llmStatus.className = isConfigured ? 'status-indicator connected' : 'status-indicator';
        });
    }

    async testOllamaConnectionRealTime() {
        try {
            this.elements.llmStatus.className = 'status-indicator connecting';
            let ollamaUrl = localStorage.getItem('ollamaUrl') || 'http://localhost:11434';
            if (!ollamaUrl.startsWith('http://') && !ollamaUrl.startsWith('https://')) {
                ollamaUrl = 'http://localhost:11434';
                localStorage.setItem('ollamaUrl', ollamaUrl);
            }

            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 3000);
            const response = await fetch(`${ollamaUrl}/api/version`, {
                signal: controller.signal,
                headers: { 'Content-Type': 'application/json' }
            });
            clearTimeout(timeoutId);

            if (response.ok) {
                this.elements.llmStatus.className = 'status-indicator connected';
                localStorage.setItem('ollamaLastWorking', 'true');
            } else {
                this.elements.llmStatus.className = 'status-indicator';
                localStorage.setItem('ollamaLastWorking', 'false');
            }
        } catch {
            this.elements.llmStatus.className = 'status-indicator';
            localStorage.setItem('ollamaLastWorking', 'false');
        }
    }

    // ─── Public Thinking & Quick Action Entry Points ─────────────────────

    _getThinkingController() {
        if (!this.thinkingController) {
            this.thinkingController = new CompanionThinkingController(this);
        }
        return this.thinkingController;
    }

    _getKPIService() {
        if (!this.kpiService) {
            this.kpiService = new CompanionKPIService(this);
        }
        return this.kpiService;
    }

    async simulateThinkingProcess(userMessage) {
        return this._getThinkingController().simulateThinkingProcess(userMessage);
    }

    endThinkingSimulationNaturally(agentResponseContent = null, userMessage = null) {
        return this._getThinkingController().endThinkingSimulationNaturally(agentResponseContent, userMessage);
    }

    isThinkingActive() {
        return Boolean(this.isThinkingSimulationActive);
    }

    getThinkingCompletionPromise() {
        return this.thinkingCompletionPromise;
    }

    emergencyStopThinking() {
        return this._getThinkingController().emergencyStopThinking();
    }

    shouldFilterAgentResponse(agentResponse) {
        return this._getThinkingController().shouldFilterAgentResponse(agentResponse);
    }

    formatThinkingContentForHTML(content) {
        return this._getThinkingController().formatThinkingContentForHTML(content);
    }

    finalizeThinkingInMainChat(messageDiv, fullText, messageContainer) {
        return this._getThinkingController().finalizeThinkingInMainChat(messageDiv, fullText, messageContainer);
    }

    clearThinkingMessages() {
        return this._getThinkingController().clearThinkingMessages();
    }

    scrollMainChatToBottom() {
        return this._getThinkingController().scrollMainChatToBottom();
    }

    generateCalculationHTML(kpiData) {
        return this._getKPIService().generateCalculationHTML(kpiData);
    }

    generateContextHTML(kpiType) {
        return this._getKPIService().generateContextHTML(kpiType);
    }

    startUserMessageTiming() {
        return this._getKPIService().startUserMessageTiming();
    }

    async handleQuickAction(action, messageText = null) {
        if (this.isQuickActionInProgress) return;
        this.isQuickActionInProgress = true;

        try {
            let prompt = '';
            const isWebsite = Boolean(window.MCSChatApp?.homeController?.getWebsiteContent?.()?.text);
            const langSuffix = window.i18n?.language === 'zh' ? '\n\n请用中文回答。' : '';

            if (action === 'analyze') {
                const ctx = this.getAdaptiveConversationContext('analysis');
                prompt = isWebsite
                    ? `${ctx}\n\nPlease analyze this webpage focusing on content quality, readability, structure, and key takeaways.${langSuffix}`
                    : `${ctx}\n\nPlease analyze the agent's responses focusing on accuracy, helpfulness, communication style, and areas for improvement.${langSuffix}`;
            } else if (action === 'summarize') {
                const ctx = this.getAdaptiveConversationContext('summary');
                prompt = isWebsite
                    ? `${ctx}\n\nPlease provide a concise summary of this webpage highlighting main topics, key information, target audience, and overall quality.${langSuffix}`
                    : `${ctx}\n\nPlease provide a concise summary of this conversation highlighting main topics, key agent insights, user concerns, and outcome.${langSuffix}`;
            } else if (action === 'benchmark') {
                await this._getKPIService().performBenchmarkAnalysis();
                return;
            } else if (action === 'custom' && messageText) {
                const ctx = this.getAdaptiveConversationContext('general');
                prompt = `${ctx}\n\nUser Question: ${messageText}`;
            }

            if (prompt) {
                this.estimateTokenUsage(prompt, true);
                this.showTypingIndicator();
                await this.sendQuickActionRequest(prompt);
            }
        } catch (error) {
            console.error('Error processing quick action:', error);
            this.hideTypingIndicator();
            this.renderMessage('error', `Error: ${error.message}`);
        } finally {
            this.isQuickActionInProgress = false;
        }
    }

    async sendQuickActionRequest(messageWithContext) {
        if (this.currentProvider === 'ollama') {
            await this.handleOllamaStreaming(messageWithContext);
        } else {
            await this.handleAPIStreaming(messageWithContext);
        }
    }

    enableAllQuickActionButtons() {
        document.querySelectorAll('.quick-action-btn').forEach((btn) => {
            btn.disabled = false;
            btn.style.opacity = '';
            btn.style.cursor = '';
        });
    }

    // ─── Unified LLM Request & Streaming Infrastructure ──────────────────

    async _buildProviderConfig(prompt, options = {}) {
        const provider = options.provider || this.currentProvider;
        const stream = options.stream ?? false;
        const maxTokens = options.maxTokens ?? 2000;
        const temperature = options.temperature ?? 0.7;
        const reasoningOff = this.isReasoningDisabled();

        if (provider === 'ollama') {
            let ollamaUrl = localStorage.getItem('ollamaUrl') || 'http://localhost:11434';
            if (!ollamaUrl.startsWith('http://') && !ollamaUrl.startsWith('https://')) {
                ollamaUrl = 'http://localhost:11434';
                localStorage.setItem('ollamaUrl', ollamaUrl);
            }
            const selectedModel = localStorage.getItem('ollamaSelectedModel');
            if (!selectedModel || selectedModel === 'No Model Selected') {
                throw new Error('No Ollama model selected. Please select a model in settings.');
            }
            const ollamaOpts = { temperature, max_tokens: maxTokens };
            if (reasoningOff) ollamaOpts.think = false;
            const langInstruction = window.i18n?.t('ai.languageInstruction') || '';
            const ollamaPrompt = langInstruction ? `${langInstruction}\n\n${prompt}` : prompt;
            return {
                url: `${ollamaUrl}/api/generate`,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    model: selectedModel,
                    prompt: ollamaPrompt,
                    stream,
                    options: ollamaOpts
                }),
                provider,
                isOllama: true
            };
        }

        const keyName = provider === 'openai-compatible' ? 'openaiCompatibleApiKey' : `${provider}ApiKey`;
        const apiKey = await SecureStorage.retrieve(keyName);
        if (!apiKey) {
            throw new Error(`No API key found for ${provider}. Please configure it in settings.`);
        }

        const messages = [{ role: 'user', content: prompt }];
        const langInstruction = window.i18n?.t('ai.languageInstruction') || '';
        if (langInstruction) {
            messages.unshift({ role: 'system', content: langInstruction });
        }

        let url;
        let headers;
        let bodyObj;

        switch (provider) {
            case 'azure': {
                const endpoint = localStorage.getItem('azureEndpoint');
                const deployment = localStorage.getItem('azureDeployment');
                const apiVersion = localStorage.getItem('azureApiVersion') || '2024-02-01';
                if (!endpoint || !deployment) {
                    throw new Error('Azure OpenAI configuration incomplete. Please set endpoint and deployment in settings.');
                }
                url = `${endpoint}/openai/deployments/${deployment}/chat/completions?api-version=${apiVersion}`;
                headers = { 'Content-Type': 'application/json', 'api-key': apiKey };
                bodyObj = { messages, max_tokens: maxTokens, temperature, stream };
                break;
            }
            case 'openai':
                url = 'https://api.openai.com/v1/chat/completions';
                headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` };
                bodyObj = { model: 'gpt-3.5-turbo', messages, max_tokens: maxTokens, temperature, stream };
                break;
            case 'anthropic':
                url = 'https://api.anthropic.com/v1/messages';
                headers = { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' };
                bodyObj = { model: 'claude-3-haiku-20240307', messages, max_tokens: maxTokens, stream };
                break;
            case 'openai-compatible': {
                const baseUrl = (localStorage.getItem('openaiCompatibleBaseUrl') || '').replace(/\/+$/, '');
                const model = localStorage.getItem('openaiCompatibleModel');
                if (!baseUrl || !model) {
                    throw new Error('OpenAI Compatible configuration incomplete. Please set Base URL and Model in settings.');
                }
                url = baseUrl.endsWith('/chat/completions')
                    ? baseUrl
                    : `${baseUrl.replace(/\/v1\/?$/, '')}/v1/chat/completions`;
                headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` };
                bodyObj = { model, messages, max_tokens: maxTokens, temperature, stream };
                if (reasoningOff) {
                    bodyObj.chat_template_kwargs = { enable_thinking: false };
                }
                break;
            }
            default:
                throw new Error(`Unsupported provider: ${provider}`);
        }

        return { url, headers, body: JSON.stringify(bodyObj), provider, isOllama: false };
    }

    isReasoningDisabled() {
        return Boolean(this.modelRegistry?.isReasoningDisabled());
    }

    async _llmRequest(prompt, options = {}) {
        const config = await this._buildProviderConfig(prompt, { ...options, stream: false });
        const response = await fetch(config.url, {
            method: 'POST',
            headers: config.headers,
            body: config.body
        });

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            const errMsg = errorData.error?.message || errorData.message || response.statusText;
            throw new Error(`${config.provider} request failed: ${response.status} ${errMsg}`);
        }

        const data = await response.json();
        if (config.isOllama) {
            const selectedModel = localStorage.getItem('ollamaSelectedModel');
            if (selectedModel) {
                localStorage.setItem(`ollama_${selectedModel}_firstUse`, 'true');
            }
        }
        if (data.usage) {
            this.modelRegistry?.trackTokenUsage(data.usage);
        }

        if (config.isOllama) return data.response || '';
        if (config.provider === 'anthropic') return data.content?.[0]?.text || '';
        return data.choices?.[0]?.message?.content || '';
    }

    async handleOllamaStreaming(message) {
        const selectedModel = localStorage.getItem('ollamaSelectedModel');
        const isFirstUse = !localStorage.getItem(`ollama_${selectedModel}_firstUse`);
        const maxRetries = isFirstUse ? 2 : 1;
        let retryCount = 0;

        while (retryCount <= maxRetries) {
            try {
                const response = await this.sendToOllama(message);
                const reader = response.body.getReader();
                const decoder = new TextDecoder();
                let fullResponse = '';
                let messageContainer = null;
                let messageDiv = null;

                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;

                    const lines = decoder.decode(value).split('\n').filter((line) => line.trim());
                    for (const line of lines) {
                        try {
                            const data = JSON.parse(line);
                            if (data.response) {
                                fullResponse += data.response;
                                if (!messageContainer) {
                                    this.markContentStreamingStarted();
                                    this.showNotification('progress', `Processing response from ${localStorage.getItem('ollamaSelectedModel')}...`, 0);
                                    const streaming = this.initializeStreamingMessage();
                                    messageContainer = streaming.messageContainer;
                                    messageDiv = streaming.messageDiv;
                                }
                                this.updateStreamingContent(messageDiv, fullResponse);
                                this.scrollToBottom();
                            }
                            if (data.done) {
                                if (messageDiv) this.finalizeMessage(messageDiv, fullResponse);
                                this.clearResponseTimeNotifications();
                                this.clearAllNotifications();
                                return;
                            }
                        } catch (e) {
                            console.warn('Error parsing JSON line:', line, e);
                        }
                    }
                }
                return;
            } catch (error) {
                retryCount++;
                this.clearResponseTimeNotifications();
                if (retryCount > maxRetries) {
                    this.hideTypingIndicator();
                    this.renderMessage('error', `Ollama streaming error: ${error.message}`);
                    return;
                }
                await new Promise((resolve) => setTimeout(resolve, 1000));
            }
        }
    }

    async handleAPIStreaming(message, provider = this.currentProvider) {
        try {
            const config = await this._buildProviderConfig(message, { provider, stream: true });
            const response = await fetch(config.url, {
                method: 'POST',
                headers: config.headers,
                body: config.body
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(`${config.provider} request failed: ${response.status} ${errorData.error?.message || response.statusText}`);
            }

            if (config.provider === 'anthropic') {
                await this.processAnthropicStreamingResponse(response);
            } else {
                await this.processStreamingResponse(response);
            }
        } catch (error) {
            console.error(`${provider} API error:`, error);
            this.hideTypingIndicator();
            this.renderMessage('error', `${provider} API error: ${error.message}`);
        }
    }

    async _consumeSSEChatStream(response, extractEvent, errorPrefix) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let messageContainer = null;
        let messageDiv = null;
        let fullResponse = '';

        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                for (const line of decoder.decode(value).split('\n')) {
                    if (!line.startsWith('data: ')) continue;
                    const data = line.slice(6);
                    try {
                        const { content, done: isDone } = extractEvent(data);
                        if (isDone) {
                            if (messageDiv && fullResponse) this.finalizeMessage(messageDiv, fullResponse);
                            return;
                        }
                        if (content) {
                            fullResponse += content;
                            if (!messageContainer) {
                                this.markContentStreamingStarted();
                                const streaming = this.initializeStreamingMessage();
                                messageContainer = streaming.messageContainer;
                                messageDiv = streaming.messageDiv;
                            }
                            this.updateStreamingContent(messageDiv, fullResponse);
                            this.scrollToBottom();
                        }
                    } catch (e) {
                        console.warn('Error parsing chunk:', e);
                    }
                }
            }
            if (messageDiv && fullResponse) {
                this.finalizeMessage(messageDiv, fullResponse);
            }
        } catch (error) {
            console.error(errorPrefix, error);
            this.hideTypingIndicator();
            throw error;
        }
    }

    async processStreamingResponse(response) {
        return this._consumeSSEChatStream(response, (data) => {
            if (data === '[DONE]') return { done: true };
            const parsed = JSON.parse(data);
            return { content: parsed.choices?.[0]?.delta?.content };
        }, 'Streaming error:');
    }

    async processAnthropicStreamingResponse(response) {
        return this._consumeSSEChatStream(response, (data) => {
            const parsed = JSON.parse(data);
            if (parsed.type === 'message_stop') return { done: true };
            if (parsed.type === 'content_block_delta') return { content: parsed.delta?.text };
            return {};
        }, 'Anthropic streaming error:');
    }

    async sendToOllama(message) {
        let ollamaUrl = localStorage.getItem('ollamaUrl') || 'http://localhost:11434';
        if (!ollamaUrl.startsWith('http://') && !ollamaUrl.startsWith('https://')) {
            ollamaUrl = 'http://localhost:11434';
            localStorage.setItem('ollamaUrl', ollamaUrl);
        }
        const selectedModel = localStorage.getItem('ollamaSelectedModel');
        if (!selectedModel) {
            throw new Error('No Ollama model selected. Please select a model in settings.');
        }

        const modelStateKey = `ollama_${selectedModel}_firstUse`;
        const isFirstUse = !localStorage.getItem(modelStateKey);
        const startTime = Date.now();
        this.setupResponseTimeNotifications(startTime, selectedModel, isFirstUse);
        this.showNotification('progress', `Sending request to ${selectedModel}...`, 5000);

        try {
            const response = await fetch(`${ollamaUrl}/api/generate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ model: selectedModel, prompt: message, stream: true })
            });
            if (!response.ok) {
                throw new Error(`Ollama request failed: ${response.status} ${response.statusText}`);
            }
            if (isFirstUse) {
                localStorage.setItem(modelStateKey, 'true');
            }
            return response;
        } catch (error) {
            this.clearResponseTimeNotifications();
            throw error;
        }
    }

    async streamOllamaResponse(prompt, messageDiv, baseContent, sectionContent) {
        const config = await this._buildProviderConfig(prompt, {
            provider: 'ollama',
            stream: true,
            temperature: 0.3
        });

        const response = await fetch(config.url, {
            method: 'POST',
            headers: config.headers,
            body: config.body
        });

        if (!response.ok) {
            throw new Error(`Ollama request failed: ${response.status} ${response.statusText || ''}`.trim());
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let fullResponse = '';
        let buffer = '';

        const consumeLine = async (rawLine) => {
            const line = rawLine.trim();
            if (!line) return;
            try {
                const data = JSON.parse(line);
                if (data.error) {
                    throw new Error(`Ollama stream error: ${data.error}`);
                }
                if (data.response) {
                    fullResponse += data.response;
                    this.updateStreamingContent(messageDiv, baseContent + sectionContent + fullResponse);
                    this.scrollToBottom();
                    await new Promise((resolve) => setTimeout(resolve, 10));
                }
            } catch (error) {
                if (error instanceof SyntaxError) {
                    console.warn('[AI Companion] Malformed NDJSON line in Ollama evaluation stream:', line.slice(0, 120), error.message);
                    return;
                }
                throw error;
            }
        };

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';
            for (const line of lines) {
                await consumeLine(line);
            }
        }

        const trailing = (buffer + decoder.decode()).trim();
        if (trailing) {
            await consumeLine(trailing);
        }

        return fullResponse;
    }

    // ─── Notifications & Companion Message Rendering ─────────────────────

    setupResponseTimeNotifications(startTime, modelName, isFirstUse) {
        this.clearResponseTimeNotifications();
        this.responseTimeNotifications = {
            startTime,
            modelName,
            isFirstUse,
            notificationTimeouts: [],
            isWaitingForResponse: true,
            hasReceivedContent: false
        };

        const notifications = [
            { delay: 15000, message: `${modelName} is processing... Deep thinking models may take longer.` },
            { delay: 30000, message: "Still working... Consider using a faster model like 'llama3.2' for quicker responses." },
            { delay: 60000, message: 'This is taking longer than usual. You may want to try a smaller, faster model.' },
            { delay: 120000, message: 'Extended processing time detected. Consider switching to a lighter model for better performance.' }
        ];

        notifications.forEach((notification) => {
            const timeoutId = setTimeout(() => {
                if (this.responseTimeNotifications?.isWaitingForResponse) {
                    this.showResponseTimeNotification(notification.message, startTime);
                }
            }, notification.delay);
            this.responseTimeNotifications.notificationTimeouts.push(timeoutId);
        });
    }

    showResponseTimeNotification(message, startTime) {
        if (!this.responseTimeNotifications?.isWaitingForResponse) return;
        const elapsed = Math.round((Date.now() - startTime) / 1000);
        this.showNotification('timeout', `${message} (${elapsed}s elapsed)`, 10000);
    }

    clearResponseTimeNotifications() {
        if (this.responseTimeNotifications) {
            this.responseTimeNotifications.notificationTimeouts.forEach(clearTimeout);
            this.responseTimeNotifications = null;
        }
    }

    markContentStreamingStarted() {
        if (this.responseTimeNotifications) {
            this.responseTimeNotifications.isWaitingForResponse = false;
            this.responseTimeNotifications.hasReceivedContent = true;
            this.clearTimeoutNotifications();
        }
    }

    clearTimeoutNotifications() {
        if (this.elements.aiNotificationsArea) {
            this.elements.aiNotificationsArea.querySelectorAll('.ai-notification.timeout').forEach((n) => {
                this.removeNotification(n.id);
            });
        }
    }

    showNotification(type, message, duration = 0) {
        if (window.unifiedNotificationManager) {
            const typeMapping = {
                progress: 'loading',
                timeout: 'warning',
                system: 'info',
                error: 'error',
                success: 'success',
                warning: 'warning',
                info: 'info'
            };
            const notificationId = `ai-notification-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
            const options = {
                id: notificationId,
                message,
                type: typeMapping[type] || 'info',
                zone: 'ai-companion'
            };
            if (duration > 0) options.autoHide = duration;
            else if (type === 'progress') options.persistent = true;
            else options.autoHide = 5000;

            window.unifiedNotificationManager.show(options);
            return notificationId;
        }

        if (!this.elements.aiNotificationsArea) return null;

        const notificationId = `notification-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
        const notification = DOMUtils.createElement('div', {
            className: `ai-notification ${type}`,
            id: notificationId
        });

        const iconMap = { progress: '⟳', timeout: '⏱', system: 'ℹ', error: '⚠' };
        const icon = DOMUtils.createElement('div', { className: 'ai-notification-icon' }, iconMap[type] || 'ℹ');
        const content = DOMUtils.createElement('div', { className: 'ai-notification-content' }, message);
        const time = DOMUtils.createElement(
            'div',
            { className: 'ai-notification-time' },
            new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        );
        const closeBtn = DOMUtils.createElement('button', { className: 'ai-notification-close' }, '×');
        closeBtn.addEventListener('click', () => this.removeNotification(notificationId));

        notification.appendChild(icon);
        notification.appendChild(content);
        notification.appendChild(time);
        notification.appendChild(closeBtn);
        this.elements.aiNotificationsArea.appendChild(notification);
        this.elements.aiNotificationsArea.classList.add('has-notifications');

        if (duration > 0) {
            setTimeout(() => this.removeNotification(notificationId), duration);
        }
        return notificationId;
    }

    removeNotification(notificationId) {
        if (window.unifiedNotificationManager && notificationId.startsWith('ai-notification-')) {
            window.unifiedNotificationManager.hide(notificationId);
            return;
        }

        const notification = DOMUtils.getElementById(notificationId);
        if (notification) {
            notification.style.animation = 'slideOutNotification 0.3s ease';
            setTimeout(() => {
                notification.parentNode?.removeChild(notification);
                if (this.elements.aiNotificationsArea && this.elements.aiNotificationsArea.children.length === 0) {
                    this.elements.aiNotificationsArea.classList.remove('has-notifications');
                }
            }, 300);
        }
    }

    clearAllNotifications() {
        if (window.unifiedNotificationManager) {
            window.unifiedNotificationManager.clearZone('ai-companion');
        }
        if (this.elements.aiNotificationsArea) {
            this.elements.aiNotificationsArea.innerHTML = '';
            this.elements.aiNotificationsArea.classList.remove('has-notifications');
        }
    }

    renderMessage(sender, message) {
        if (messageRenderer && typeof messageRenderer.renderCompanionMessage === 'function') {
            return messageRenderer.renderCompanionMessage(sender, message);
        }
        if (!this.elements.chatWindow) return;

        const messageContainer = this.createMessageContainer(sender);
        const contentWrapper = DOMUtils.createElement('div', { className: 'message-content-wrapper' });
        const messageDiv = DOMUtils.createElement('div', { className: 'messageContent' });

        this.createMessageElement(messageDiv, message, sender === 'error');
        contentWrapper.appendChild(messageDiv);

        const metadata = this.createMessageMetadata(sender);
        if (metadata) contentWrapper.appendChild(metadata);

        messageContainer.appendChild(contentWrapper);
        this.elements.chatWindow.appendChild(messageContainer);
        DOMUtils.scrollToBottom(this.elements.chatWindow);
    }

    createMessageMetadata(sender) {
        const isUser = sender === 'user';
        const isThinking = sender === 'thinking';
        const metadata = DOMUtils.createElement('div', { className: 'message-metadata' });
        metadata.appendChild(DOMUtils.createElement('span', { className: 'metadata-time' }, new Date().toLocaleTimeString()));

        if (!isUser) {
            metadata.appendChild(DOMUtils.createElement('span', { className: 'metadata-separator' }, ' • '));
            metadata.appendChild(
                DOMUtils.createElement('span', { className: 'metadata-source' }, isThinking ? 'AI Companion (Thinking)' : 'AI Companion')
            );
        }
        return metadata;
    }

    createMessageContainer(sender) {
        const isUser = sender === 'user';
        const isThinking = sender === 'thinking';
        const isBot = !isUser && !isThinking;

        let className = `messageContainer llmMessage ${sender}Message ${isThinking ? 'thinking-container' : ''}`;
        if (isBot) className += ' companion-response botMessage';
        else if (isUser) className += ' userMessage';

        const container = DOMUtils.createElement('div', {
            className,
            dataset: { sender, timestamp: new Date().toISOString() }
        });

        if (isUser || isBot) {
            const icon = DOMUtils.createElement('div', { className: 'messageIcon' });
            if (isUser) {
                icon.style.backgroundImage = 'url("images/carter_30k.png")';
                icon.style.backgroundSize = 'cover';
            } else if (window.Icon?.create) {
                icon.appendChild(window.Icon.create('aiCompanion', { color: '#333', size: '28px' }));
            }
            container.appendChild(icon);
        }
        return container;
    }

    processMarkdownContent(content, isError = false) {
        if (isError || typeof marked === 'undefined' || typeof DOMPurify === 'undefined') {
            return { html: false, content };
        }
        try {
            const htmlContent = typeof marked.parse === 'function' ? marked.parse(content) : marked(content);
            return { html: true, content: DOMPurify.sanitize(htmlContent) };
        } catch (error) {
            console.warn('Error processing markdown:', error);
            return { html: false, content };
        }
    }

    createMessageElement(parentDiv, content = '', isError = false) {
        if (content) {
            const processed = this.processMarkdownContent(content, isError);
            if (processed.html) {
                parentDiv.innerHTML = processed.content;
                this.addTargetBlankToExternalLinks(parentDiv);
            } else {
                parentDiv.textContent = processed.content;
            }
        }
        return parentDiv;
    }

    addTargetBlankToExternalLinks(messageElement) {
        messageElement.querySelectorAll('a[href]').forEach((link) => {
            try {
                const rawHref = link.href.toLowerCase();
                if (rawHref.startsWith('javascript:') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:') || link.href.startsWith('#')) {
                    return;
                }
                const linkUrl = new URL(link.href, window.location.href);
                const currentUrl = new URL(window.location.href);
                if (linkUrl.hostname !== currentUrl.hostname && (linkUrl.protocol === 'http:' || linkUrl.protocol === 'https:')) {
                    link.target = '_blank';
                    link.rel = 'noopener noreferrer';
                }
            } catch {
                if (link.href.toLowerCase().startsWith('http://') || link.href.toLowerCase().startsWith('https://')) {
                    link.target = '_blank';
                    link.rel = 'noopener noreferrer';
                }
            }
        });
    }

    initializeStreamingMessage() {
        this.hideTypingIndicator();
        this.clearThinkingMessages();

        const messageContainer = this.createMessageContainer('assistant');
        const messageDiv = DOMUtils.createElement('div', { className: 'messageContent' });
        messageContainer.appendChild(messageDiv);
        this.elements.chatWindow?.appendChild(messageContainer);
        return { messageContainer, messageDiv };
    }

    updateStreamingContent(messageDiv, content) {
        const processed = this.processMarkdownContent(content);
        const safeBody = processed.html ? processed.content : Utils.escapeHtml(processed.content);
        messageDiv.innerHTML = `${safeBody}<span class="typing-cursor">|</span>`;
    }

    finalizeMessage(messageDiv, content) {
        let textElement = messageDiv.querySelector('.messageText');
        if (!textElement) {
            textElement = this.createMessageElement(messageDiv);
        }

        const processed = this.processMarkdownContent(content);
        if (processed.html) {
            textElement.innerHTML = processed.content;
        } else {
            textElement.textContent = processed.content;
        }

        this.addCitationsIfPresent(messageDiv, content);
        this.estimateTokenUsage(content);

        if (this.isQuickActionInProgress) {
            this.enableAllQuickActionButtons();
            this.isQuickActionInProgress = false;
        }
    }

    addCitationsIfPresent(messageDiv, content) {
        if (!content || typeof content !== 'string') return;
        const jsonMatch = content.match(/\[\s*\{[\s\S]*?\}\s*\]/);
        if (!jsonMatch) return;

        try {
            const parsed = JSON.parse(jsonMatch[0]);
            if (Array.isArray(parsed) && parsed.length > 0) {
                const firstItem = parsed[0];
                if (firstItem && (firstItem.SourceDocument || firstItem.ReferencePath || firstItem.PageNum)) {
                    this.renderCitations(messageDiv, parsed);
                }
            }
        } catch (error) {
            console.debug('[AI Companion] Skipped non-JSON bracketed segment during citation check:', error?.message || error);
        }
    }

    renderCitations(messageDiv, citations) {
        const citationsContainer = DOMUtils.createElement('div', { className: 'citations-container' });
        const citationsHeader = DOMUtils.createElement('div', { className: 'citations-header' });
        const headerIcon = DOMUtils.createElement('span', { className: 'citations-icon' }, '📚');
        const headerText = DOMUtils.createElement('span', { className: 'citations-title' }, `References (${citations.length})`);
        const toggleButton = DOMUtils.createElement('button', { className: 'citations-toggle', type: 'button' }, '▼');

        citationsHeader.appendChild(headerIcon);
        citationsHeader.appendChild(headerText);
        citationsHeader.appendChild(toggleButton);

        const citationsList = DOMUtils.createElement('div', { className: 'citations-list' });
        const grouped = {};
        citations.forEach((citation) => {
            const source = citation.SourceDocument || 'Unknown Source';
            if (!grouped[source]) grouped[source] = [];
            grouped[source].push(citation);
        });

        Object.entries(grouped).forEach(([source, items], index) => {
            citationsList.appendChild(this.createCitationItem(source, items, index + 1));
        });

        citationsContainer.appendChild(citationsHeader);
        citationsContainer.appendChild(citationsList);

        DOMUtils.addEventListener(toggleButton, 'click', () => {
            const isExpanded = citationsList.style.display !== 'none';
            citationsList.style.display = isExpanded ? 'none' : 'block';
            toggleButton.textContent = isExpanded ? '▶' : '▼';
            toggleButton.setAttribute('aria-expanded', String(!isExpanded));
        });

        messageDiv.appendChild(citationsContainer);
    }

    createCitationItem(source, items, index) {
        const citationItem = DOMUtils.createElement('div', { className: 'citation-item' });
        const citationHeader = DOMUtils.createElement('div', { className: 'citation-header' });
        citationHeader.appendChild(DOMUtils.createElement('span', { className: 'citation-number' }, `[${index}]`));
        const citationSource = DOMUtils.createElement('span', { className: 'citation-source' });
        citationSource.textContent = source;
        citationHeader.appendChild(citationSource);

        const citationDetails = DOMUtils.createElement('div', { className: 'citation-details' });
        items.forEach((item) => {
            const detailItem = DOMUtils.createElement('div', { className: 'citation-detail-item' });
            if (item.PageNum) {
                const pageInfo = DOMUtils.createElement('span', { className: 'citation-page' });
                pageInfo.textContent = `Page ${item.PageNum}`;
                detailItem.appendChild(pageInfo);
            }
            if (item.content) {
                const contentEl = DOMUtils.createElement('div', { className: 'citation-content' });
                contentEl.textContent = item.content.length > 200 ? `${item.content.substring(0, 200)}...` : item.content;
                detailItem.appendChild(contentEl);
            }
            if (item.ReferencePath) {
                const linkButton = DOMUtils.createElement('button', { className: 'citation-link', type: 'button' }, '🔗 View Source');
                DOMUtils.addEventListener(linkButton, 'click', () => {
                    const useSideBrowser = localStorage.getItem('enableSideBrowser') === 'true';
                    if (useSideBrowser && typeof window.MCSChatApp?.openCitationPreview === 'function') {
                        window.MCSChatApp.openCitationPreview(item.ReferencePath);
                    } else {
                        window.open(item.ReferencePath, '_blank', 'noopener,noreferrer');
                    }
                });
                detailItem.appendChild(linkButton);
            }
            citationDetails.appendChild(detailItem);
        });

        citationItem.appendChild(citationHeader);
        citationItem.appendChild(citationDetails);
        return citationItem;
    }

    showTypingIndicator() {}

    hideTypingIndicator() {
        if (this.isQuickActionInProgress) {
            this.enableAllQuickActionButtons();
            this.isQuickActionInProgress = false;
        }
    }

    // ─── Context Extraction & Conversation Title Generation ──────────────

    updateContextIndicator() {
        if (!this.elements.contextIndicator || this.elements.llmPanel?.style.display === 'none') return;
        const analysisContext = this.getAdaptiveConversationContext('analysis');
        const messageCount = (analysisContext.match(/\n(User|Agent):/g) || []).length;
        this.elements.contextIndicator.textContent = messageCount === 0
            ? 'No conversation to analyze yet'
            : `Auto-including ${messageCount} messages from current conversation`;
    }

    getConversationContext(maxMessages = 50) {
        const eventDetail = { maxMessages };
        window.dispatchEvent(new CustomEvent('getConversationContext', { detail: eventDetail }));

        if (eventDetail.context) {
            const messageCount = (eventDetail.context.match(/\n(User|Agent):/g) || []).length;
            if (messageCount > 0) return eventDetail.context;
        }

        if (this.conversationContext?.length > 0) {
            let context = 'Recent conversation:\n';
            this.conversationContext.slice(-maxMessages).forEach((message) => {
                context += `${message.role === 'user' ? 'User' : 'Agent'}: ${message.content}\n`;
            });
            return context;
        }

        const chatWindow = DOMUtils.getElementById('chatWindow');
        if (!chatWindow) return 'No conversation available.';

        const messageContainers = chatWindow.querySelectorAll('.messageContainer, .message, [data-message-id]');
        let context = 'Recent conversation:\n';
        let extracted = 0;

        Array.from(messageContainers).slice(-maxMessages).forEach((container) => {
            const isUser = container.classList.contains('userMessage') ||
                Boolean(container.querySelector('.userMessage')) ||
                container.dataset.sender === 'user';
            const messageContent = container.querySelector('.messageContent, .messageText, .messageDiv, [data-content]') || container;
            const clonedContent = messageContent.cloneNode(true);
            clonedContent
                .querySelectorAll('.citations-container, .simplified-citations, .message-metadata, .citation-tooltip, .messageIcon, .timestamp, .typing-cursor, .streaming-progress')
                .forEach((el) => el.remove());

            let text = clonedContent.textContent?.trim() || '';
            if (text.length > 500) text = `${text.substring(0, 500)}...`;
            if (text) {
                context += `${isUser ? 'User' : 'Agent'}: ${text}\n`;
                extracted++;
            }
        });

        return extracted > 0 ? context : 'No conversation available.';
    }

    getAdaptiveConversationContext(purpose = 'general') {
        const websiteContent = window.MCSChatApp?.homeController?.getWebsiteContent?.();
        if (websiteContent?.text) {
            const truncated = websiteContent.text.length > 30000
                ? `${websiteContent.text.substring(0, 30000)}\n\n[Content truncated...]`
                : websiteContent.text;
            return `Website: ${websiteContent.title}\nURL: ${websiteContent.url}\nExtracted at: ${websiteContent.extractedAt}\n\nPage Content:\n${truncated}`;
        }

        const eventDetail = { maxMessages: 1000 };
        window.dispatchEvent(new CustomEvent('getConversationContext', { detail: eventDetail }));
        const totalMessages = ((eventDetail.context || '').match(/\n(User|Agent):/g) || []).length;

        let maxMessages;
        switch (purpose) {
            case 'analysis':
                maxMessages = 999;
                break;
            case 'summary':
                maxMessages = Math.min(Math.max(50, totalMessages), 200);
                break;
            case 'title':
                maxMessages = Math.min(Math.max(15, Math.floor(totalMessages * 0.3)), 30);
                break;
            default:
                maxMessages = Math.min(Math.max(50, Math.floor(totalMessages * 0.7)), 150);
                break;
        }
        return this.getConversationContext(maxMessages);
    }

    scheduleConversationTitleUpdate() {
        if (this.titleUpdateTimeout) clearTimeout(this.titleUpdateTimeout);
        this.titleUpdateTimeout = setTimeout(() => {
            this.updateConversationTitle();
        }, 3000);
    }

    async updateConversationTitle() {
        if (!this.isEnabled) return;

        try {
            const conversationContext = this.getAdaptiveConversationContext('title');
            if (!conversationContext || conversationContext === 'No conversation available.') return;

            const prompt = `${conversationContext}\n\nGenerate a concise, descriptive title (4-20 words, plain text, no quotes) summarizing the main topic of this conversation.`;
            const title = await this._llmRequest(prompt, { maxTokens: 80, temperature: 0.3, stream: false });
            if (title?.trim()) {
                this.updateConversationTitleDisplay(this.validateAndLimitTitle(title.trim()));
            }
        } catch (error) {
            console.error('Error updating conversation title:', error);
        }
    }

    validateAndLimitTitle(title) {
        if (!title?.trim()) return 'Agent Conversation';
        let cleanTitle = title
            .trim()
            .replace(/^["'`]|["'`]$/g, '')
            .replace(/^\*+|\*+$/g, '')
            .replace(/^#+\s*/, '')
            .trim();

        const words = cleanTitle.split(/\s+/).filter((w) => w.length > 0);
        if (words.length === 0) return 'Agent Conversation';
        if (words.length > 20) cleanTitle = words.slice(0, 20).join(' ');
        return cleanTitle.replace(/[,;:\-]+$/, '');
    }

    updateConversationTitleDisplay(title) {
        if (!this.elements.agentConversationTitle) return;
        const cleanTitle = Utils.stripMarkdown(title);
        this.currentConversationTitle = cleanTitle;
        this.elements.agentConversationTitle.textContent = cleanTitle;
        window.dispatchEvent(new CustomEvent('updateSessionTitle', { detail: { title: cleanTitle } }));
    }

    scrollToBottom() {
        DOMUtils.scrollToBottom(this.elements.chatWindow);
    }

    enable() {
        this.isEnabled = true;
        localStorage.setItem('enableLLM', 'true');
        this.togglePanel(true);
        this.updateStatus();
    }

    disable() {
        this.isEnabled = false;
        localStorage.setItem('enableLLM', 'false');
        this.togglePanel(false);
        this.updateStatus();
    }

    setProvider(provider) {
        this.currentProvider = provider;
        localStorage.setItem('selectedApiProvider', provider);
        this.updateStatus();
        this.modelRegistry.updateTokenDisplays();
        if (provider === 'ollama') {
            setTimeout(() => this.modelRegistry.syncModelDropdownSelection(), 500);
        }
    }

    getThinkingDisplayDelay() {
        return this.thinkingDisplayDelay ?? 1.5;
    }

    setThinkingDisplayDelay(seconds) {
        const parsed = parseFloat(seconds);
        const clampedSeconds = Math.max(0, Math.min(10, Number.isNaN(parsed) ? 1.5 : parsed));
        this.thinkingDisplayDelay = clampedSeconds;
        localStorage.setItem('aiCompanionThinkingDisplayDelay', clampedSeconds.toString());
    }

    getCurrentProvider() {
        return this.currentProvider;
    }

    estimateTokenUsage(content, isInput = false) {
        this.modelRegistry?.estimateTokenUsage(content, isInput);
    }

    stopSpeaking() {
        this.speechController?.stopSpeaking();
    }
}

export const aiCompanion = new AICompanion();

// Compact console diagnostic & compatibility entry points
if (typeof window !== 'undefined') {
    window.aiCompanion = aiCompanion;

    window.aiCompanionDebug = {
        getModelState: () => aiCompanion.modelRegistry.getModelPerformanceState(),
        resetFirstUse: () => aiCompanion.modelRegistry.resetModelFirstUseFlag(),
        resetTokens: () => aiCompanion.modelRegistry.resetModelTokens(),
        resetSpecificModelTokens: (modelId) => aiCompanion.modelRegistry.resetSpecificModelTokens(modelId),
        checkKPIOptimization: () => aiCompanion.kpiOptimization
    };

    window.checkAICompanionStatus = () => ({
        exists: Boolean(window.aiCompanion),
        isEnabled: window.aiCompanion?.isEnabled ?? null,
        localStorage: localStorage.getItem('enableLLM')
    });

    window.forceReloadAICompanionSettings = () => {
        aiCompanion.reloadSettings();
        return { isEnabled: aiCompanion.isEnabled, localStorage: localStorage.getItem('enableLLM') };
    };

    window.enableAICompanion = () => {
        aiCompanion.enable();
        return aiCompanion.isEnabled;
    };

    window.disableAICompanion = () => {
        aiCompanion.disable();
        return !aiCompanion.isEnabled;
    };

    window.setThinkingDelay = (seconds) => {
        aiCompanion.setThinkingDisplayDelay(seconds);
        return true;
    };

    window.getThinkingDelay = () => aiCompanion.getThinkingDisplayDelay();
}
