/**
 * CompanionThinkingController
 * Extracted from AICompanion to isolate context-aware thinking simulation,
 * progressive main-chat thought streaming, dynamic conclusion synthesis,
 * and low-value agent response filtering.
 */
import { DOMUtils } from '../utils/domUtils.js';
import { Utils } from '../utils/helpers.js';
import { SecureStorage } from '../utils/secureStorage.js';
import { promptManager } from './promptManager.js';

const FALLBACK_CONTINUOUS_THOUGHTS = [
    'Let me search through more relevant information...',
    'I should also consider alternative approaches...',
    'Checking for any related context that might be helpful...',
    'Let me think about potential edge cases or considerations...',
    'Looking for the most comprehensive answer to provide...',
    'I want to make sure I cover all important aspects...',
    'Considering different perspectives on this topic...',
    'Let me gather some additional insights...',
    'Thinking about practical examples or use cases...',
    'Making sure I provide the most accurate information...',
    'Let me double-check my understanding of the question...',
    'Considering any recent developments or best practices...',
    'I want to ensure my response is clear and helpful...',
    'Reviewing the context to provide a targeted answer...',
    'Analyzing the knowledge base for relevant information...',
    'Cross-referencing with related topics and concepts...',
    'Preparing a well-structured and comprehensive response...',
    'Almost ready with a complete and helpful answer...'
];

const TIMEOUT_THOUGHT_MESSAGES = [
    "I've searched thoroughly but couldn't find specific information related to your question. Please try rephrasing your query or asking about something more specific.",
    "After extensive analysis, I couldn't locate relevant information for your request. Could you try asking your question differently or provide more context?",
    "I've explored various approaches but haven't found a satisfactory answer. Please consider rephrasing your question or trying a different angle.",
    "Despite my best efforts, I couldn't find information that directly addresses your question. Try being more specific or asking about related topics.",
    "I've completed my search but couldn't find relevant results. Please rephrase your question or provide additional details to help me assist you better."
];

const QUESTION_TYPE_THOUGHT_TEMPLATES = {
    zh: {
        technical: [
            '啊，这是个技术问题呢。这肯定影响到你的工作了吧，让我仔细想想技术细节和最佳解决方案...',
            '我会基于我的技术知识先分析一下，然后查询知识库中的具体技术文档来给你最准确的答案...'
        ],
        howto: [
            '你想学习如何操作，这很棒！让我想想最清晰的步骤指导...',
            '我会查询知识库中的操作手册，确保给你完整且安全的操作流程...'
        ],
        troubleshooting: [
            '真抱歉听到你遇到了这个问题，这肯定让人感到困扰。让我来分析可能的原因...',
            '我将基于常见故障模式分析，然后查询知识库中的故障排除指南来帮助你...'
        ],
        conceptual: [
            '你想深入理解这个概念，很好的学习态度！让我想想如何用最容易理解的方式解释...',
            '我会从基础概念开始分析，然后查询知识库中的详细理论资料给你全面的解答...'
        ],
        comparison: [
            '你需要比较这些选项来做决定，我理解选择的重要性。让我分析各自的优缺点...',
            '我会查询知识库中的对比分析资料，给你最客观的比较结果...'
        ],
        exploratory: [
            '嗯，很有趣的想法！是因为遇到了什么特殊情况才有这样的思考吗？让我基于我的知识来分析一下这个可能性...',
            '我会从多个角度来探讨这个话题，也会查询知识库中相关的研究和案例...'
        ],
        general: [
            '你的问题很有意思，让我基于我的理解先分析一下...',
            '我将查询知识库中相关的资料，确保给你最全面和有用的回答...'
        ]
    },
    en: {
        technical: [
            'Oh, this is a technical issue. I can imagine this might be affecting your work. Let me think through the technical details and best solutions...',
            "I'll analyze this based on my technical knowledge first, then query the knowledge base for specific technical documentation..."
        ],
        howto: [
            "You want to learn how to do this - that's great! Let me think of the clearest step-by-step guidance...",
            "I'll check the knowledge base for operation manuals to ensure I give you complete and safe procedures..."
        ],
        troubleshooting: [
            "I'm sorry to hear you're experiencing this issue. That must be frustrating. Let me analyze the possible causes...",
            "I'll work through common failure patterns and then check the knowledge base troubleshooting guides to help you..."
        ],
        conceptual: [
            "You want to understand this concept deeply - that's a great learning approach! Let me think of the most understandable way to explain...",
            "I'll start with the fundamentals and then check the knowledge base for detailed theoretical materials..."
        ],
        comparison: [
            'You need to compare these options to make a decision. I understand how important making the right choice is. Let me analyze the pros and cons...',
            "I'll check the knowledge base for comparative analysis to give you the most objective comparison..."
        ],
        exploratory: [
            "Hmm, that's an interesting idea! Is this because of some special situation you've encountered? Let me analyze this possibility based on my knowledge...",
            "I'll explore this topic from multiple angles and also check the knowledge base for relevant research and cases..."
        ],
        general: [
            "That's an interesting question you've raised. Let me analyze this based on my understanding...",
            "I'll query the knowledge base for relevant materials to ensure I give you the most comprehensive and helpful response..."
        ]
    }
};

export class CompanionThinkingController {
    /**
     * @param {import('./aiCompanion.js').AICompanion} companion
     */
    constructor(companion) {
        this.companion = companion;
    }

    /**
     * Format thinking content for HTML display with safe entity escaping
     * @param {string} content - Raw thinking content with \n\n separators
     * @returns {string} HTML formatted content
     */
    formatThinkingContentForHTML(content) {
        if (!content) return '';
        if (String(content).trim().length === 0) {
            return '<div style="margin-bottom: 0.8rem; line-height: 1.6; opacity: 0.7; font-style: italic;">🤔 Thinking...</div>';
        }

        return String(content)
            .split('\n\n')
            .map((paragraph) => paragraph.trim())
            .filter((paragraph) => paragraph.length > 0)
            .map((paragraph) => `<div style="margin-bottom: 0.8rem; line-height: 1.6;">${Utils.escapeHtml(paragraph).replace(/\n/g, '<br>')}</div>`)
            .join('');
    }

    /**
     * Ensure the thinking message container exists in the main chat window
     * @returns {boolean} True when currentThinkingDiv is ready for streaming
     */
    _ensureMainChatThinkingContainer() {
        const c = this.companion;
        if (c.currentThinkingDiv) {
            return true;
        }

        const thinkingActivity = {
            id: `thinking-${Date.now()}`,
            from: { id: 'ai-companion-thinking', name: 'AI Companion' },
            type: 'message',
            text: '',
            timestamp: new Date().toISOString(),
            isThinking: true
        };

        const messageContainer = DOMUtils.createElement('div', {
            className: 'messageContainer botMessage thinking-message',
            dataset: {
                messageId: thinkingActivity.id,
                timestamp: thinkingActivity.timestamp,
                isThinking: 'true'
            }
        });

        const messageWrapper = DOMUtils.createElement('div', { className: 'message-wrapper' });
        c.currentThinkingDiv = DOMUtils.createElement('div', { className: 'messageContent thinking-content' });

        const messageIcon = this._createMainChatThinkingIcon();
        if (messageIcon) {
            messageContainer.appendChild(messageIcon);
        }

        messageWrapper.appendChild(c.currentThinkingDiv);
        const metadata = c.createMessageMetadata?.('thinking');
        if (metadata) {
            messageWrapper.appendChild(metadata);
        }
        messageContainer.appendChild(messageWrapper);

        const chatWindow = DOMUtils.getElementById('chatWindow');
        if (!chatWindow) {
            console.error('[AICompanion] Chat window not found!');
            c.currentThinkingDiv = null;
            return false;
        }

        chatWindow.appendChild(messageContainer);
        c.currentThinkingDiv.innerHTML = this.formatThinkingContentForHTML('');
        this.scrollMainChatToBottom();
        return true;
    }

    _createMainChatThinkingIcon() {
        if (localStorage.getItem('messageIconsEnabled') === 'false') {
            return null;
        }
        const icon = DOMUtils.createElement('div', { className: 'messageIcon' });
        if (window.Icon?.create) {
            icon.appendChild(window.Icon.create('aiCompanion', { color: '#333', size: '28px' }));
        }
        return icon;
    }

    /**
     * Simulate AI companion thinking process while waiting for agent response
     * @param {string} userMessage - The user's message
     * @returns {Promise<void>}
     */
    async simulateThinkingProcess(userMessage) {
        const c = this.companion;
        if (c.isThinkingSimulationActive) {
            c.shouldEndThinkingNaturally = true;
            if (c.thinkingCompletionResolve) {
                c.thinkingCompletionResolve();
                c.thinkingCompletionResolve = null;
            }
            c.isThinkingSimulationActive = false;
            if (c.currentThinkingDiv) {
                const container = c.currentThinkingDiv.closest?.('.messageContainer');
                if (container) container.remove();
                else c.currentThinkingDiv.remove?.();
            }
            c.currentThinkingDiv = null;
            c.currentThinkingContent = '';
        }

        c.thinkingCompletionPromise = new Promise((resolve) => {
            c.thinkingCompletionResolve = resolve;
        });

        try {
            c.isThinkingSimulationActive = true;
            c.shouldEndThinkingNaturally = false;
            c.currentThinkingContent = '';
            c.thinkingPromptIndex = 0;
            c.currentUserMessage = userMessage;

            const thinkingPrompts = await this.generateThinkingPrompts(userMessage);
            if (!thinkingPrompts || thinkingPrompts.length === 0) {
                return;
            }
            if (!this._ensureMainChatThinkingContainer()) {
                return;
            }

            await this.continueThinkingStream(thinkingPrompts);
        } catch (error) {
            console.error('[AICompanion] Error in thinking simulation:', error);
        } finally {
            c.isThinkingSimulationActive = false;
            c.shouldEndThinkingNaturally = false;

            if (c.thinkingCompletionResolve) {
                c.thinkingCompletionResolve();
                c.thinkingCompletionResolve = null;
                c.thinkingCompletionPromise = null;
            }

            if (c.currentThinkingDiv && !c.currentThinkingContent?.trim()) {
                const container = c.currentThinkingDiv.closest?.('.messageContainer');
                if (container) container.remove();
                else c.currentThinkingDiv.remove?.();
            }

            c.currentThinkingDiv = null;
            c.currentThinkingContent = '';
            c.thinkingPromptIndex = 0;
            c.currentUserMessage = null;
        }

        return c.thinkingCompletionPromise;
    }

    async continueThinkingStream(thinkingPrompts) {
        const c = this.companion;
        for (let i = c.thinkingPromptIndex; i < thinkingPrompts.length && c.isThinkingSimulationActive && !c.shouldEndThinkingNaturally; i++) {
            const thought = thinkingPrompts[i];
            if (i > c.thinkingPromptIndex) {
                await this.delayWithInterruption(300 + Math.random() * 400);
            }
            if (!c.isThinkingSimulationActive || c.shouldEndThinkingNaturally) break;

            if (c.currentThinkingContent.length > 0) {
                c.currentThinkingContent += '\n\n';
            }
            const newContent = c.currentThinkingContent + thought;
            await this.streamNewThoughtContent(c.currentThinkingContent.length, newContent);
            c.currentThinkingContent = newContent;
            c.thinkingPromptIndex = i + 1;

            if (i < thinkingPrompts.length - 1) {
                await this.delayWithInterruption(500);
            }
        }

        if (c.isThinkingSimulationActive && !c.shouldEndThinkingNaturally) {
            await this.continuousThinkingLoop();
        }

        if (c.shouldEndThinkingNaturally) {
            await this.endThinkingNaturallyInMainChat(c.currentThinkingDiv, c.currentThinkingContent, null);
            await this.delay(300);
        } else if (c.isThinkingSimulationActive) {
            this.finalizeThinkingInMainChat(c.currentThinkingDiv, c.currentThinkingContent, null);
            await this.delay(500);
        }
    }

    async continuousThinkingLoop() {
        const c = this.companion;
        let continuousThoughtIndex = 0;
        const maxThinkingDuration = 120000;
        const thinkingStartTime = Date.now();
        const useAI = c.isEnabled && await this.isAIConfigured().catch(() => false);

        while (c.isThinkingSimulationActive && !c.shouldEndThinkingNaturally && (Date.now() - thinkingStartTime) < maxThinkingDuration) {
            if ((Date.now() - thinkingStartTime) >= maxThinkingDuration) {
                c.shouldEndThinkingNaturally = true;
                await this.addThinkingTimeoutMessage();
                break;
            }

            await this.delayWithInterruption(2000 + Math.random() * 3000);
            if (!c.isThinkingSimulationActive || c.shouldEndThinkingNaturally) break;
            if ((Date.now() - thinkingStartTime) >= maxThinkingDuration) {
                c.shouldEndThinkingNaturally = true;
                break;
            }

            let thought;
            if (useAI) {
                try {
                    thought = await this.generateContextualContinuousThought(continuousThoughtIndex);
                } catch {
                    try {
                        thought = await this.generateSingleAIThought();
                    } catch {
                        thought = FALLBACK_CONTINUOUS_THOUGHTS[continuousThoughtIndex % FALLBACK_CONTINUOUS_THOUGHTS.length];
                    }
                }
            } else {
                thought = FALLBACK_CONTINUOUS_THOUGHTS[continuousThoughtIndex % FALLBACK_CONTINUOUS_THOUGHTS.length];
            }

            continuousThoughtIndex++;
            if (c.currentThinkingContent.length > 0) {
                c.currentThinkingContent += '\n\n';
            }
            const newContent = c.currentThinkingContent + thought;
            await this.streamNewThoughtContent(c.currentThinkingContent.length, newContent);
            c.currentThinkingContent = newContent;
        }
    }

    async addThinkingTimeoutMessage() {
        const c = this.companion;
        const randomTimeoutMessage = TIMEOUT_THOUGHT_MESSAGES[Math.floor(Math.random() * TIMEOUT_THOUGHT_MESSAGES.length)];
        if (this._ensureMainChatThinkingContainer()) {
            if (c.currentThinkingContent.length > 0) {
                c.currentThinkingContent += '\n\n';
            }
            c.currentThinkingContent += randomTimeoutMessage;
            c.currentThinkingDiv.innerHTML = this.formatThinkingContentForHTML(c.currentThinkingContent);
            this.scrollMainChatToBottom();
        }
        await this.delay(1500);
    }

    async generateContextualContinuousThought(thoughtIndex) {
        const c = this.companion;
        const userMessage = c.currentUserMessage || this.extractUserQuestion(c.currentThinkingContent) || 'the current question';
        const conversationContext = this.getConversationContextForThinking();
        const contextualPromptPart = conversationContext
            ? `\n\nCONVERSATION CONTEXT:\n${conversationContext}\n\nCurrent user question: ${userMessage}\n`
            : `\n\nCurrent user question: ${userMessage}\n`;

        const currentThoughts = c.currentThinkingContent.split('\n\n').filter((t) => t.trim());
        const thinkingProgressSummary = currentThoughts.length > 0
            ? `\n\nMy thinking so far: ${currentThoughts.slice(-2).join(', ').substring(0, 150)}...`
            : '';

        const isZh = window.i18n?.language === 'zh';
        const languageInstruction = isZh
            ? '\n\n**CRITICAL: Respond in Chinese since the interface language is Chinese.**'
            : '\n\n**CRITICAL: Respond in English since the interface language is English.**';

        const variantPrompts = [
            `You are an AI assistant continuing your thinking process. Generate one thoughtful insight that builds on our conversation history and analyzes the current question more deeply.${contextualPromptPart}${thinkingProgressSummary}\n\nStart with phrases like: "Building on our discussion...", "Considering the conversation context...", "Let me analyze this further..."${languageInstruction}`,
            `You are an AI assistant continuing your thinking process. Generate one thoughtful insight that shows how the current question relates to our ongoing conversation.${contextualPromptPart}${thinkingProgressSummary}\n\nStart with phrases like: "Given our conversation flow...", "This relates to what we discussed about...", "Building on the context..."${languageInstruction}`,
            `You are an AI assistant continuing your thinking process. Generate one practical insight about how to address the current question within the context of our conversation.${contextualPromptPart}${thinkingProgressSummary}\n\nStart with phrases like: "From a practical standpoint...", "To address this effectively...", "Considering the implementation..."${languageInstruction}`,
            `You are an AI assistant continuing your thinking process. Generate one synthesizing insight that brings together elements from our conversation and current thinking.${contextualPromptPart}${thinkingProgressSummary}\n\nStart with phrases like: "Synthesizing our discussion...", "Bringing together the key points...", "Considering everything we've covered..."${languageInstruction}`
        ];
        const thoughtPrompt = thoughtIndex === 0 ? variantPrompts[0] : variantPrompts[thoughtIndex % 4];

        let thought = await c._llmRequest(thoughtPrompt, { maxTokens: 200, temperature: 0.7 });
        thought = thought.trim().split('\n')[0].replace(/^["']|["']$/g, '').replace(/^- /, '').trim();

        if (!thought) {
            throw new Error('Empty contextual thought generated');
        }
        if (thought.length > 200) {
            thought = thought.substring(0, 197) + '...';
        }

        const genericPrefixes = ['I think', 'I believe', 'I should', 'Let me'];
        const startsGeneric = genericPrefixes.some((p) => thought.toLowerCase().startsWith(p.toLowerCase()));
        if (startsGeneric && !thought.includes('specific') && !thought.includes(userMessage.split(' ')[0])) {
            thought = thought.replace(/^(I think|I believe|I should|Let me)\s*/i, '');
            thought = thought.charAt(0).toUpperCase() + thought.slice(1);
        }
        return thought;
    }

    async generateSingleAIThought() {
        const userMessage = this.companion.currentUserMessage || '';
        const isZh = window.i18n?.language === 'zh';
        const languageInstruction = isZh
            ? '\n\nIMPORTANT: Respond in Chinese since the interface language is Chinese.'
            : "\n\nIMPORTANT: Respond in the same language as the user's question.";

        const simpleThoughtPrompt = promptManager.getFormattedPrompt('simpleContinuation', { userMessage }) + languageInstruction;
        const raw = await this.companion._llmRequest(simpleThoughtPrompt, { maxTokens: 200, temperature: 0.7 });
        const thought = raw.trim().split('\n')[0].replace(/^["']|["']$/g, '').trim();

        if (!thought || thought.length > 150) {
            throw new Error('Invalid AI thought generated');
        }
        return thought;
    }

    /**
     * Determine if an agent response should be filtered based on AI analysis or quality heuristics
     * @param {string} agentResponse
     * @returns {boolean}
     */
    shouldFilterAgentResponse(agentResponse) {
        const c = this.companion;
        if (c.lastAnalysisResult) {
            const shouldFilter = !c.lastAnalysisResult.shouldShowAgentResponse;
            c.lastAnalysisResult = null;
            return shouldFilter;
        }

        if (!agentResponse || agentResponse.trim().length === 0) {
            return true;
        }

        const cleanText = agentResponse.trim();
        if (cleanText.length < 20) {
            return true;
        }

        const genericPatterns = [
            /^(好的|了解|知道了|收到|明白了)[\s。！]*$/i,
            /^(okay?|got it|understood|i see)[\s.!]*$/i,
            /^(yes|no|ok)[\s.!]*$/i
        ];

        return genericPatterns.some((pattern) => pattern.test(cleanText));
    }

    async streamNewThoughtContent(startIndex, fullContent) {
        const c = this.companion;
        if (!c.currentThinkingDiv) return;

        if (!fullContent || fullContent.length === 0) {
            c.currentThinkingDiv.innerHTML = this.formatThinkingContentForHTML('');
            return;
        }

        for (let i = startIndex; i < fullContent.length; i++) {
            if (!c.isThinkingSimulationActive || c.shouldEndThinkingNaturally) break;
            c.currentThinkingDiv.innerHTML = this.formatThinkingContentForHTML(fullContent.substring(0, i + 1));
            this.scrollMainChatToBottom();
            await this.delay(10 + Math.random() * 15);
        }

        if (c.currentThinkingDiv && c.isThinkingSimulationActive) {
            c.currentThinkingDiv.innerHTML = this.formatThinkingContentForHTML(fullContent);
            this.scrollMainChatToBottom();
            this.handleThinkingSpeech(fullContent);
        }
    }

    handleThinkingSpeech(thinkingContent) {
        if (!thinkingContent || !thinkingContent.trim()) return;
        import('../services/speechQueueManager.js').then(({ speechQueueManager }) => {
            speechQueueManager.enqueue({
                text: thinkingContent,
                type: 'thinking',
                id: `thinking_${Date.now()}`,
                from: { id: 'ai-companion' },
                timestamp: Date.now(),
                metadata: { contentType: 'thinking', source: 'ai-companion' },
                forceSpeak: false
            });
        }).catch((error) => {
            console.error('[AICompanion] Failed to add thinking content to speech queue:', error);
        });
    }

    endThinkingSimulationNaturally(agentResponseContent = null, userMessage = null) {
        const c = this.companion;
        c.pendingAnalysis = {
            agentResponse: agentResponseContent,
            userMessage: userMessage || c.currentUserMessage,
            timestamp: Date.now()
        };
        c.shouldEndThinkingNaturally = true;
        c.isThinkingSimulationActive = false;
    }

    async endThinkingNaturallyInMainChat(messageDiv, currentText) {
        if (!messageDiv) return;
        const c = this.companion;

        try {
            let conclusion = '';
            if (c.pendingAnalysis && c.pendingAnalysis.agentResponse) {
                const analysis = await this.generateIntelligentThinkingConclusion(
                    c.pendingAnalysis.agentResponse,
                    c.pendingAnalysis.userMessage
                );
                conclusion = analysis.conclusion;
                c.lastAnalysisResult = analysis;
                c.pendingAnalysis = null;
            } else {
                conclusion = window.i18n?.language === 'zh'
                    ? '思考完成，正在为您整理信息...'
                    : 'Analysis complete, organizing information for you...';
            }

            const finalText = currentText + (currentText ? '\n\n' : '') + conclusion;
            messageDiv.innerHTML = this.formatThinkingContentForHTML(finalText);
            this.scrollMainChatToBottom();
        } catch (error) {
            console.error('[AICompanion] Error in intelligent conclusion generation:', error);
            const fallbackConclusion = window.i18n?.language === 'zh'
                ? '思考完成，正在查询相关信息...'
                : 'Analysis complete, searching for information...';
            const finalText = currentText + (currentText ? '\n\n' : '') + fallbackConclusion;
            messageDiv.innerHTML = this.formatThinkingContentForHTML(finalText);
            this.scrollMainChatToBottom();
        }
    }

    async delayWithInterruption(ms) {
        const c = this.companion;
        const checkInterval = 200;
        const iterations = Math.ceil(ms / checkInterval);
        for (let i = 0; i < iterations; i++) {
            if (!c.isThinkingSimulationActive || c.shouldEndThinkingNaturally) break;
            await this.delay(checkInterval);
        }
    }

    emergencyStopThinking() {
        const c = this.companion;
        c.isThinkingSimulationActive = false;
        c.shouldEndThinkingNaturally = true;

        if (c.pendingTimeouts) {
            c.pendingTimeouts.forEach((timeoutId) => clearTimeout(timeoutId));
            c.pendingTimeouts = [];
        }

        if (c.thinkingCompletionResolve) {
            c.thinkingCompletionResolve();
            c.thinkingCompletionResolve = null;
            c.thinkingCompletionPromise = null;
        }
    }

    extractUserQuestion(messageWithContext) {
        const match = String(messageWithContext || '').match(/User Question: (.+)$/s);
        if (match) return match[1].trim();
        const lines = String(messageWithContext || '').split('\n');
        return lines[lines.length - 1]?.trim() || String(messageWithContext || '').trim();
    }

    async generateThinkingPrompts(userMessage) {
        try {
            if (this.companion.isEnabled && await this.isAIConfigured()) {
                return await this.generateAIThinkingContent(userMessage);
            }
        } catch (error) {
            console.log('[AICompanion] AI thinking generation failed, falling back to templates:', error.message);
        }
        return this.generateTemplateThinkingPrompts(userMessage);
    }

    async generateAIThinkingContent(userMessage) {
        const conversationContext = this.getConversationContextForThinking();
        const contextPart = conversationContext
            ? `\n\nCONVERSATION CONTEXT:\n${conversationContext}\n\nCURRENT USER MESSAGE: ${userMessage}`
            : `\n\nCURRENT USER MESSAGE: ${userMessage}`;

        const isZh = window.i18n?.language === 'zh';
        const languageInstruction = isZh
            ? 'CRITICAL: The interface language is Chinese, so ALL thinking content must be in Chinese only.'
            : 'CRITICAL: The interface language is English, so ALL thinking content must be in English only.';

        const thinkingPrompt = `你是一个智慧博学且富有同理心的AI助手，正在展示你的思考过程。请生成3-4条体贴入微、富有洞察力的思考语句，每行一条。\n\n${languageInstruction}${contextPart}`;

        const thinkingContent = await this.companion._llmRequest(thinkingPrompt, { maxTokens: 200, temperature: 0.7 });
        const thoughts = thinkingContent
            .split('\n')
            .map((line) => line.trim())
            .filter((line) => line.length > 0)
            .slice(0, 4);

        if (thoughts.length === 0) {
            throw new Error('No thinking content generated');
        }
        return thoughts;
    }

    async isAIConfigured() {
        const provider = this.companion.currentProvider;
        try {
            if (provider === 'ollama') {
                const selectedModel = localStorage.getItem('ollamaSelectedModel');
                return Boolean(selectedModel && selectedModel !== 'No Model Selected');
            }
            const keyName = provider === 'openai-compatible' ? 'openaiCompatibleApiKey' : `${provider}ApiKey`;
            const apiKey = await SecureStorage.retrieve(keyName);
            if (provider === 'azure') {
                return Boolean(apiKey && localStorage.getItem('azureEndpoint') && localStorage.getItem('azureDeployment'));
            }
            return Boolean(apiKey);
        } catch {
            return false;
        }
    }

    generateTemplateThinkingPrompts(userMessage) {
        const isZh = window.i18n?.language === 'zh';
        const langKey = isZh ? 'zh' : 'en';
        const questionType = this.analyzeQuestionType(userMessage || '');
        const preview = (userMessage || '').length > 50 ? `${userMessage.substring(0, 50)}...` : (userMessage || '');

        const thoughts = [
            isZh ? `我注意到你想了解"${preview}"这个问题` : `I see you want to know about "${preview}"`,
            ...(QUESTION_TYPE_THOUGHT_TEMPLATES[langKey][questionType] || QUESTION_TYPE_THOUGHT_TEMPLATES[langKey].general)
        ];

        const conversationContext = this.getConversationContextForThinking();
        if (conversationContext) {
            thoughts.push(
                isZh
                    ? `结合我们之前讨论的${conversationContext}，我想这个问题可能是想深入了解相关内容...`
                    : `Considering our previous discussion about ${conversationContext}, I think this question might be seeking deeper understanding...`
            );
        }

        thoughts.push(
            isZh
                ? '好的，我已经有了清晰的思路。现在让我查询相关资料，为你准备最有帮助的回答...'
                : 'Alright, I have a clear approach now. Let me query the relevant materials to prepare the most helpful response for you...'
        );

        return this.selectRandomThoughts(thoughts, 3 + Math.floor(Math.random() * 2));
    }

    analyzeQuestionType(question) {
        const lower = String(question || '').toLowerCase();
        if (/\b(error|fail|failing|not working|broken|doesn't work|problem|issue|trouble|bug|crash|stuck|help|emergency|urgent)\b/.test(lower) ||
            /[\u4e00-\u9fff].*(错误|失败|不工作|不能|无法|问题|故障|坏了|帮助|紧急)/.test(lower)) {
            return 'troubleshooting';
        }
        if (lower.includes('how to') || lower.includes('how do') || lower.includes('how can') || /[\u4e00-\u9fff].*(如何|怎么|怎样)/.test(lower)) {
            return 'howto';
        }
        if (lower.includes('vs') || lower.includes('versus') || lower.includes('difference between') || lower.includes('compare') ||
            /[\u4e00-\u9fff].*(比较|对比|区别|哪个好|选择)/.test(lower)) {
            return 'comparison';
        }
        if (lower.includes('what is') || lower.includes('explain') || lower.includes('why does') || lower.includes('concept') ||
            /[\u4e00-\u9fff].*(什么是|解释|为什么|概念|原理)/.test(lower)) {
            return 'conceptual';
        }
        if (/\b(code|programming|api|function|method|class|variable|syntax|debug|deploy|server|database)\b/.test(lower) ||
            /[\u4e00-\u9fff].*(代码|编程|函数|方法|类|变量|语法|调试|部署|服务器|数据库)/.test(lower)) {
            return 'technical';
        }
        if (/\b(what if|suppose|imagine|think about|opinion|discuss)\b/.test(lower) ||
            /[\u4e00-\u9fff].*(如果|假设|想象|觉得|认为|讨论)/.test(lower)) {
            return 'exploratory';
        }
        return 'general';
    }

    getConversationContextForThinking() {
        const history = this.companion.conversationContext;
        if (!Array.isArray(history) || history.length < 2) {
            return null;
        }

        const contextLines = [];
        for (const msg of history.slice(-10)) {
            if (!msg.content || !msg.content.trim()) continue;
            const role = msg.role === 'user' ? 'User' : 'Assistant';
            const timestamp = msg.timestamp ? new Date(msg.timestamp).toLocaleTimeString() : '';
            const trimmed = msg.content.trim();
            const preview = trimmed.length > 200 ? `${trimmed.substring(0, 200)}...` : trimmed;
            contextLines.push(`${role} (${timestamp}): ${preview}`);
            if (msg.attachments?.length > 0) {
                contextLines.push(`  [Attachments: ${msg.attachments.map((att) => att.contentType || 'file').join(', ')}]`);
            }
        }

        return contextLines.length > 0 ? `Recent conversation:\n${contextLines.join('\n')}` : null;
    }

    selectRandomThoughts(thoughts, count) {
        if (!thoughts.length) return [];
        const selected = [thoughts[0]];
        const middle = thoughts.slice(1, -1).sort(() => 0.5 - Math.random());
        selected.push(...middle.slice(0, Math.max(0, count - 2)));
        if (thoughts.length > 1) {
            selected.push(thoughts[thoughts.length - 1]);
        }
        return selected;
    }

    async generateIntelligentThinkingConclusion(agentResponse, userMessage) {
        try {
            if (!this.companion.isEnabled || !await this.isAIConfigured()) {
                return this.generateTemplateBasedConclusion(agentResponse);
            }

            const isZh = window.i18n?.language === 'zh';
            const languageInstruction = isZh
                ? 'CRITICAL: 必须使用中文回应，不要使用英文或其他语言。'
                : 'CRITICAL: Must respond in English only, do not use Chinese or other languages.';

            const analysisPrompt = `你是一个智能AI助手，正在分析agent的回应质量并生成thinking结论。\n${languageInstruction}\n用户原始问题: "${userMessage}"\nAgent回应内容: "${agentResponse}"\n回应格式（JSON）：{"conclusion": "...", "shouldShowAgentResponse": true, "responseQuality": "helpful", "reason": "..."}`;
            const analysisResult = await this.companion._llmRequest(analysisPrompt, { maxTokens: 300, temperature: 0.3 });
            return JSON.parse(analysisResult);
        } catch {
            return this.generateTemplateBasedConclusion(agentResponse);
        }
    }

    generateTemplateBasedConclusion(agentResponse) {
        const isZh = window.i18n?.language === 'zh';
        const text = String(agentResponse || '');
        const hasEscalation = [/escalat/i, /representative/i, /human/i, /agent/i, /support/i, /转人工/i, /人工服务/i, /客服/i, /工作人员/i]
            .some((p) => p.test(text));
        const hasNoInfo = [/cannot find/i, /don't have/i, /no.*information/i, /not.*available/i, /没有.*信息/i, /找不到/i, /无法.*提供/i, /很抱歉.*不知道/i]
            .some((p) => p.test(text));

        if (hasEscalation) {
            return {
                conclusion: isZh
                    ? '我理解您的需求，看起来这个问题确实需要人工客服的专业帮助。转接到人工服务是个明智的选择。'
                    : 'I understand your need for human assistance. Escalating to a representative seems like the right approach for this issue.',
                shouldShowAgentResponse: true,
                responseQuality: 'escalation',
                reason: 'Agent suggested human escalation'
            };
        }
        if (hasNoInfo) {
            return {
                conclusion: isZh
                    ? '很抱歉，我在知识库中没有找到相关信息。也许我们可以尝试换个角度或者寻求其他帮助方式？'
                    : "I'm sorry, I couldn't find relevant information in the knowledge base. Perhaps we could try a different approach or seek alternative assistance?",
                shouldShowAgentResponse: false,
                responseQuality: 'unhelpful',
                reason: 'No useful information found'
            };
        }
        return {
            conclusion: isZh
                ? '我找到了一些相关信息，希望这些内容能够帮助到您。'
                : 'I found some relevant information that should be helpful for you.',
            shouldShowAgentResponse: true,
            responseQuality: 'helpful',
            reason: 'Contains useful information'
        };
    }

    generateDynamicThinkingConclusion(agentResponse, isChineseContext = false) {
        if (!agentResponse || agentResponse.trim().length === 0) {
            return isChineseContext
                ? '<span style="color: #f59e0b; font-size: 0.9em; font-weight: 500;">我还在等待更多信息，请稍候...</span>'
                : '<span style="color: #f59e0b; font-size: 0.9em; font-weight: 500;">Still waiting for more information...</span>';
        }

        const hasChineseContent = /[\u4e00-\u9fff]/.test(agentResponse);
        const useZh = isChineseContext || hasChineseContent;
        const noInfoPatterns = [
            /i don't have.*information/i,
            /i cannot.*find/i,
            /no.*information.*available/i,
            /i'm sorry.*i don't know/i,
            /unfortunately.*i don't have/i,
            /i'm not sure/i,
            /i don't know/i,
            /没有.*信息/,
            /找不到.*相关/,
            /很抱歉.*不知道/,
            /无法.*提供/,
            /没有.*资料/
        ];

        if (noInfoPatterns.some((pattern) => pattern.test(agentResponse))) {
            return useZh
                ? '<span style="color: #ef4444; font-size: 0.9em; font-weight: 500;">我在知识库中没有找到与此相关的内容，很抱歉啊，要不要看看其他问题？</span>'
                : '<span style="color: #ef4444; font-size: 0.9em; font-weight: 500;">I couldn\'t find relevant information in the knowledge base. Sorry about that, would you like to try a different question?</span>';
        }

        if (agentResponse.length > 50 && (agentResponse.includes('.') || agentResponse.includes('。'))) {
            const conclusions = useZh
                ? ['我在知识库中找到了一些内容，希望可以对您有所帮助。', '找到了相关资料，希望这些信息对您有用。', '查询到了一些有用的信息，希望能解答您的疑问。']
                : ['I found some content in the knowledge base that should be helpful.', 'Found relevant information that should answer your question.', 'Located some useful content that might help you.'];
            const selected = conclusions[Math.floor(Math.random() * conclusions.length)];
            return `<span style="color: #10b981; font-size: 0.9em; font-weight: 500;">${selected}</span>`;
        }

        return useZh
            ? '<span style="color: #6b7280; font-size: 0.9em; font-weight: 500;">让我看看这个回答是否有帮助...</span>'
            : '<span style="color: #6b7280; font-size: 0.9em; font-weight: 500;">Let me see if this response is helpful...</span>';
    }

    finalizeThinkingInMainChat(messageDiv, fullText) {
        if (!messageDiv) return;
        const c = this.companion;
        const isChineseContext = window.i18n?.language === 'zh';

        let conclusion;
        if (c.lastAgentResponse) {
            conclusion = this.generateDynamicThinkingConclusion(c.lastAgentResponse, isChineseContext);
            c.lastAgentResponse = null;
        } else {
            conclusion = isChineseContext
                ? '<span style="color: #10b981; font-size: 0.9em; font-weight: 500;">思考完成，正在查询相关信息...</span>'
                : '<span style="color: #10b981; font-size: 0.9em; font-weight: 500;">Analysis complete, searching for information...</span>';
        }

        const formattedThinking = this.formatThinkingContentForHTML(fullText);
        messageDiv.innerHTML = (formattedThinking ? `${formattedThinking}` : '') + conclusion;
        this.scrollMainChatToBottom();
    }

    clearThinkingMessages() {
        const c = this.companion;
        try {
            if (c.currentThinkingMessage?.parentNode) {
                c.currentThinkingMessage.parentNode.removeChild(c.currentThinkingMessage);
                c.currentThinkingMessage = null;
            }
        } catch (error) {
            console.error('[AICompanion] Error clearing thinking messages:', error);
            c.currentThinkingMessage = null;
        }
    }

    scrollMainChatToBottom() {
        const chatWindow = DOMUtils.getElementById('chatWindow');
        if (chatWindow) {
            chatWindow.scrollTop = chatWindow.scrollHeight;
        }
    }

    delay(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }
}
