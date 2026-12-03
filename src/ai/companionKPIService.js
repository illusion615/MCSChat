/**
 * CompanionKPIService
 * Extracted from AICompanion to isolate two-phase conversation KPI scoring,
 * efficiency timing, KPI detail modal rendering, A/B benchmark evaluation,
 * and insight explanation formatting.
 */
import { DOMUtils } from '../utils/domUtils.js';
import { Utils } from '../utils/helpers.js';

const KPI_MODAL_TITLES = {
    accuracy: 'Accuracy',
    helpfulness: 'Helpfulness',
    completeness: 'Completeness',
    humanlikeness: 'Human-Likeness',
    efficiency: 'Efficiency',
    changes: 'Changes'
};

const KPI_STANDARD_CRITERIA = {
    accuracy: {
        criteria: 'Factual correctness, source reliability, information precision',
        window: 'Full conversation history for comprehensive assessment'
    },
    helpfulness: {
        criteria: 'Actionable insights, practical guidance, problem-solving value',
        window: 'User needs analysis with conversation context'
    },
    completeness: {
        criteria: 'Comprehensive coverage, depth of information, thoroughness',
        window: 'Topic scope assessment with conversation history'
    }
};

export class CompanionKPIService {
    /**
     * @param {import('./aiCompanion.js').AICompanion} companion
     */
    constructor(companion) {
        this.companion = companion;
    }

    // ─── Phase 1 & Phase 2 KPI Analysis ──────────────────────────────────

    async analyzeMessageForKPIs(messageData) {
        if (!messageData?.content || messageData.role !== 'assistant') return;
        const c = this.companion;

        let isFirstModelUse = false;
        if (c.currentProvider === 'ollama') {
            const selectedModel = localStorage.getItem('ollamaSelectedModel');
            isFirstModelUse = !localStorage.getItem(`ollama_${selectedModel}_firstUse`);
        }

        try {
            this.showKPICalculatingIndicators();
            const conversationContext = c.getAdaptiveConversationContext('analysis');
            c.lastKPIAnalysisContext = conversationContext;

            const fastResults = this.calculateFastKPIs(messageData, conversationContext);
            this.applyKPIResults(fastResults, false);

            this.completeResponseTiming();
            c.kpiData.efficiency = Math.max(0, Math.min(10, this.calculateEfficiency()));
            this.updateKPIDisplay();

            if (!isFirstModelUse) {
                this.scheduleLLMAnalysis(messageData, conversationContext);
            } else {
                setTimeout(() => this.hideKPICalculatingIndicators(), 500);
            }
        } catch (error) {
            console.error('[AI Companion] Error during KPI analysis:', error);
        } finally {
            setTimeout(() => {
                if (isFirstModelUse || !c.kpiOptimization.isLLMAnalysisInProgress) {
                    this.hideKPICalculatingIndicators();
                }
            }, 500);
        }
    }

    calculateFastKPIs(messageData, conversationContext) {
        const content = messageData.content.toLowerCase();
        const wordCount = content.split(' ').length;
        this.companion.lastWordCount = wordCount;

        const contextMessages = conversationContext
            .split('\n')
            .filter((line) => line.startsWith('User:') || line.startsWith('Agent:'));
        const userMessages = contextMessages.filter((line) => line.startsWith('User:'));

        let accuracy = 7.0;
        if (userMessages.length > 0) {
            const lastUserMessage = userMessages[userMessages.length - 1].substring(5);
            accuracy += this.calculateRelevanceScore(content, lastUserMessage) * 2;
        }
        if (content.includes('error') || content.includes('mistake')) accuracy -= 1.5;
        if (content.includes('definitely') || content.includes('certainly')) accuracy += 1.0;

        let helpfulness = 6.5;
        if (content.includes("here's how") || content.includes('you can')) helpfulness += 1.5;
        if (content.includes('step') || content.includes('first')) helpfulness += 1.0;
        if (content.includes('sorry') || content.includes("can't help")) helpfulness -= 1.0;

        let completeness = Math.min(8.0, Math.max(3.0, wordCount * 0.15));
        if (content.includes('example') || content.includes('for instance')) completeness += 0.8;
        if (userMessages.length > 0) {
            const lastUserMessage = userMessages[userMessages.length - 1];
            const questionParts = (lastUserMessage.match(/\?/g) || []).length;
            if (questionParts > 1) {
                const addressedParts = this.countAddressedQuestionParts(content, lastUserMessage);
                completeness += (addressedParts / questionParts) * 2;
            }
        }

        return {
            accuracy: Math.max(0, Math.min(10, accuracy)),
            helpfulness: Math.max(0, Math.min(10, helpfulness)),
            completeness: Math.max(0, Math.min(10, completeness))
        };
    }

    scheduleLLMAnalysis(messageData, conversationContext) {
        const opt = this.companion.kpiOptimization;
        const now = Date.now();
        if (opt.pendingAnalysis) {
            clearTimeout(opt.pendingAnalysis);
        }

        const elapsed = now - opt.lastLLMCallTime;
        const delay = elapsed < opt.debounceDelay ? opt.debounceDelay - elapsed : 0;

        opt.pendingAnalysis = setTimeout(async () => {
            await this.performLLMAnalysis(messageData, conversationContext);
        }, delay);
    }

    async performLLMAnalysis(messageData, conversationContext) {
        const opt = this.companion.kpiOptimization;
        if (opt.isLLMAnalysisInProgress) return;

        opt.isLLMAnalysisInProgress = true;
        opt.lastLLMCallTime = Date.now();

        try {
            const llmResults = await this.getBatchedKPIAnalysis(messageData, conversationContext);
            this.applyKPIResults(llmResults, true);
        } catch (error) {
            console.error('[AI Companion] LLM analysis failed:', error);
        } finally {
            opt.isLLMAnalysisInProgress = false;
            this.hideKPICalculatingIndicators();
            this.updateKPIDisplay();
        }
    }

    async getBatchedKPIAnalysis(messageData, conversationContext) {
        const prompt = this.buildBatchedKPIPrompt(messageData.content, conversationContext);
        const llmResponse = await this.companion._llmRequest(prompt, { maxTokens: 2000, temperature: 0.3 });
        return this.parseBatchedKPIResponse(llmResponse);
    }

    buildBatchedKPIPrompt(content, conversationContext) {
        const langInst = window.i18n?.language === 'zh'
            ? '\nCRITICAL: All reasoning text MUST be in Chinese.'
            : '';
        return `You are an AI conversation quality analyst. Evaluate this agent response across key metrics.${langInst}

CONVERSATION CONTEXT:
${conversationContext.substring(0, 1500)}...

AGENT RESPONSE TO EVALUATE:
"${content}"

Provide scores (0-10) and brief explanations for ACCURACY, HELPFULNESS, and COMPLETENESS.
CRITICAL: Respond with ONLY valid JSON:
{
  "accuracy": { "score": 8, "reasoning": "Brief explanation" },
  "helpfulness": { "score": 7, "reasoning": "Brief explanation" },
  "completeness": { "score": 9, "reasoning": "Brief explanation" }
}`;
    }

    parseBatchedKPIResponse(llmResponse) {
        try {
            let jsonString = null;
            const codeBlockMatch = String(llmResponse || '').match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/i);
            if (codeBlockMatch) {
                jsonString = codeBlockMatch[1];
            }

            if (!jsonString) {
                const startIndex = String(llmResponse || '').indexOf('{');
                if (startIndex !== -1) {
                    let braceCount = 0;
                    let inString = false;
                    for (let i = startIndex; i < llmResponse.length; i++) {
                        const ch = llmResponse[i];
                        if (ch === '"' && (i === 0 || llmResponse[i - 1] !== '\\')) {
                            inString = !inString;
                        }
                        if (!inString) {
                            if (ch === '{') braceCount++;
                            else if (ch === '}') braceCount--;
                            if (braceCount === 0) {
                                jsonString = llmResponse.substring(startIndex, i + 1);
                                break;
                            }
                        }
                    }
                    if (!jsonString) {
                        jsonString = llmResponse.substring(startIndex);
                    }
                }
            }

            if (!jsonString) {
                const simpleMatch = String(llmResponse || '').match(/\{[\s\S]*\}/);
                if (simpleMatch) jsonString = simpleMatch[0];
            }
            if (!jsonString) {
                throw new Error('No JSON found in LLM response');
            }

            jsonString = jsonString
                .replace(/,\s*}/g, '}')
                .replace(/,\s*]/g, ']')
                .replace(/([{,]\s*)([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g, '$1"$2":')
                .trim();

            let parsed;
            try {
                parsed = JSON.parse(jsonString);
            } catch {
                parsed = this._repairTruncatedJSON(jsonString);
            }

            return {
                accuracy: Math.max(0, Math.min(10, parsed.accuracy?.score || 7)),
                helpfulness: Math.max(0, Math.min(10, parsed.helpfulness?.score || 7)),
                completeness: Math.max(0, Math.min(10, parsed.completeness?.score || 7)),
                reasoning: {
                    accuracy: parsed.accuracy?.reasoning || '',
                    helpfulness: parsed.helpfulness?.reasoning || '',
                    completeness: parsed.completeness?.reasoning || ''
                }
            };
        } catch (error) {
            console.error('[AI Companion] Error parsing batched KPI response:', error);
            return {
                accuracy: 7,
                helpfulness: 7,
                completeness: 7,
                reasoning: {
                    accuracy: 'Parse error - see console',
                    helpfulness: 'Parse error - see console',
                    completeness: 'Parse error - see console'
                }
            };
        }
    }

    _repairTruncatedJSON(json) {
        let s = json;
        const unescapedQuotes = s.match(/(?<!\\)"/g);
        if (unescapedQuotes && unescapedQuotes.length % 2 !== 0) {
            s = s.replace(/\\+$/, '') + '"';
        }
        s = s.replace(/[,:]\s*$/, '');

        let openBraces = 0;
        let openBrackets = 0;
        let inString = false;
        for (let i = 0; i < s.length; i++) {
            const ch = s[i];
            if (ch === '"' && (i === 0 || s[i - 1] !== '\\')) inString = !inString;
            if (!inString) {
                if (ch === '{') openBraces++;
                else if (ch === '}') openBraces--;
                else if (ch === '[') openBrackets++;
                else if (ch === ']') openBrackets--;
            }
        }
        while (openBrackets > 0) { s += ']'; openBrackets--; }
        while (openBraces > 0) { s += '}'; openBraces--; }
        s = s.replace(/,\s*}/g, '}').replace(/,\s*]/g, ']');
        return JSON.parse(s);
    }

    applyKPIResults(results, isFinal) {
        const c = this.companion;
        c.previousKpiData = { ...c.kpiData };
        c.kpiData.accuracy = results.accuracy;
        c.kpiData.helpfulness = results.helpfulness;
        c.kpiData.completeness = results.completeness;

        if (results.reasoning && isFinal) {
            c.lastLLMEvaluation = { reasoning: results.reasoning, isBatched: true };
        }

        c.kpiData.changes++;
        const avgCurrent = (c.kpiData.accuracy + c.kpiData.helpfulness + c.kpiData.completeness + c.kpiData.efficiency) / 4;
        const avgPrevious = (c.previousKpiData.accuracy + c.previousKpiData.helpfulness + c.previousKpiData.completeness + c.previousKpiData.efficiency) / 4;

        if (avgCurrent > avgPrevious + 0.3) c.kpiData.trend = 'improving';
        else if (avgCurrent < avgPrevious - 0.3) c.kpiData.trend = 'declining';
        else c.kpiData.trend = 'stable';

        if (isFinal && results.reasoning) {
            this.generateAndDisplayKPIExplanation(results);
        }
    }

    calculateRelevanceScore(response, userMessage) {
        if (!userMessage) return 0.5;
        const stopWords = ['this', 'that', 'with', 'from', 'they', 'have', 'will', 'been', 'were'];
        const userWords = userMessage.toLowerCase().split(/\W+/).filter((w) => w.length > 3 && !stopWords.includes(w));
        if (userWords.length === 0) return 0.5;
        const matches = userWords.filter((w) => response.includes(w)).length;
        return Math.min(1, matches / userWords.length);
    }

    countAddressedQuestionParts(response, userMessage) {
        const questionParts = String(userMessage || '').split('?').filter((part) => part.trim().length > 0);
        if (questionParts.length <= 1) return 1;
        const qWords = ['what', 'how', 'why', 'when', 'where', 'which'];
        let addressedParts = 0;
        for (const part of questionParts) {
            const keywords = part.toLowerCase().split(/\W+/).filter((w) => w.length > 3 && !qWords.includes(w));
            if (keywords.some((kw) => response.includes(kw))) addressedParts++;
        }
        return Math.max(1, addressedParts);
    }

    // ─── Efficiency Timing & KPI Bar Updates ─────────────────────────────

    calculateEfficiency() {
        const tt = this.companion.timeTracking;
        const now = Date.now();
        if (!tt.conversationStart) return 8.0;

        let currentResponseTime = 0;
        if (tt.lastUserMessage) {
            currentResponseTime = now - tt.lastUserMessage;
        }
        if (currentResponseTime > 0) {
            tt.responseTime = currentResponseTime;
            tt.totalConversationTime = now - tt.conversationStart;
            tt.messageCount++;
            tt.avgResponseTime = tt.avgResponseTime === 0
                ? currentResponseTime
                : ((tt.avgResponseTime * (tt.messageCount - 1)) + currentResponseTime) / tt.messageCount;
        }

        let score = 10.0;
        const avg = tt.avgResponseTime;
        if (avg > 0) {
            if (avg <= 2000) score = 10.0;
            else if (avg <= 5000) score = 9.0;
            else if (avg <= 10000) score = 8.0;
            else if (avg <= 20000) score = 6.5;
            else if (avg <= 30000) score = 5.0;
            else if (avg <= 45000) score = 3.0;
            else score = 1.0;

            if (tt.messageCount >= 3) score += 0.4;
            if ((tt.totalConversationTime / 60000) > 10 && tt.messageCount < 5) score -= 1.0;
        }

        return Math.max(0, Math.min(10, score));
    }

    startUserMessageTiming() {
        const tt = this.companion.timeTracking;
        tt.lastUserMessage = Date.now();
        if (!tt.conversationStart) {
            tt.conversationStart = tt.lastUserMessage;
        }
    }

    completeResponseTiming() {
        const tt = this.companion.timeTracking;
        if (tt.lastUserMessage) {
            tt.responseTime = Date.now() - tt.lastUserMessage;
            tt.messageCount++;
            tt.avgResponseTime = ((tt.avgResponseTime * (tt.messageCount - 1)) + tt.responseTime) / tt.messageCount;
            tt.lastUserMessage = null;
        }
    }

    updateKPIDisplay() {
        const c = this.companion;
        const el = c.elements;
        if (!el?.kpiAccuracy) return;

        el.kpiAccuracy.textContent = `${c.kpiData.accuracy.toFixed(1)}/10`;
        el.kpiHelpfulness.textContent = `${c.kpiData.helpfulness.toFixed(1)}/10`;
        el.kpiCompleteness.textContent = `${c.kpiData.completeness.toFixed(1)}/10`;
        el.kpiEfficiency.textContent = `${c.kpiData.efficiency.toFixed(1)}/10`;
        el.kpiChanges.textContent = c.kpiData.changes;

        this.updateProgressBar(el.kpiAccuracyBar, c.kpiData.accuracy);
        this.updateProgressBar(el.kpiHelpfulnessBar, c.kpiData.helpfulness);
        this.updateProgressBar(el.kpiCompletenessBar, c.kpiData.completeness);
        this.updateProgressBar(el.kpiEfficiencyBar, c.kpiData.efficiency);

        c.modelRegistry.updateKPIConsumption();
        this.updateTrendIndicator();
        this.addUpdateAnimation();
    }

    updateProgressBar(bar, value) {
        if (!bar) return;
        bar.style.width = `${(value / 10) * 100}%`;
        bar.classList.remove('excellent', 'good', 'fair', 'poor');
        if (value >= 8.0) bar.classList.add('excellent');
        else if (value >= 6.0) bar.classList.add('good');
        else if (value >= 4.0) bar.classList.add('fair');
        else bar.classList.add('poor');
    }

    updateTrendIndicator() {
        const trendEl = this.companion.elements?.kpiChangesTrend;
        if (!trendEl) return;
        const arrow = trendEl.querySelector('.trend-arrow');
        const text = trendEl.querySelector('.trend-text');
        if (!arrow || !text) return;

        arrow.classList.remove('up', 'down', 'stable');
        const trend = this.companion.kpiData.trend;
        if (trend === 'up' || trend === 'improving') {
            arrow.textContent = '↗';
            arrow.classList.add('up');
            text.textContent = 'Improving';
        } else if (trend === 'down' || trend === 'declining') {
            arrow.textContent = '↘';
            arrow.classList.add('down');
            text.textContent = 'Declining';
        } else {
            arrow.textContent = '→';
            arrow.classList.add('stable');
            text.textContent = 'Stable';
        }
    }

    addUpdateAnimation() {
        document.querySelectorAll('.kpi-item').forEach((item) => {
            item.classList.remove('updated');
            void item.offsetHeight;
            item.classList.add('updated');
        });
    }

    showKPICalculatingIndicators() {
        const el = this.companion.elements || {};
        [el.kpiAccuracy, el.kpiHelpfulness, el.kpiCompleteness, el.kpiHumanlikeness, el.kpiEfficiency].forEach((element) => {
            if (!element) return;
            element.dataset.originalValue = element.textContent;
            element.innerHTML = '<span class="calculating-indicator">⟳</span> Calculating...';
            element.classList.add('calculating');
            element.closest?.('.kpi-item')?.classList.add('calculating');
        });
    }

    hideKPICalculatingIndicators() {
        document.querySelectorAll('.kpi-item').forEach((item) => item.classList.remove('calculating'));
        const el = this.companion.elements || {};
        [el.kpiAccuracy, el.kpiHelpfulness, el.kpiCompleteness, el.kpiHumanlikeness, el.kpiEfficiency].forEach((element) => {
            element?.classList.remove('calculating');
        });
    }

    resetKPIs() {
        const c = this.companion;
        c.kpiData = {
            accuracy: 0,
            helpfulness: 0,
            completeness: 0,
            humanlikeness: 0,
            efficiency: 0,
            consumption: 0,
            changes: 0,
            trend: 'stable'
        };
        c.previousKpiData = { ...c.kpiData };
        c.timeTracking = {
            conversationStart: null,
            lastUserMessage: null,
            responseTime: 0,
            totalConversationTime: 0,
            messageCount: 0,
            avgResponseTime: 0
        };
        this.updateKPIDisplay();
    }

    // ─── KPI Detail Modal & Safe HTML Escaping ───────────────────────────

    setupKPIClickHandlers() {
        const el = this.companion.elements || {};
        const kpiTypes = ['accuracy', 'helpfulness', 'completeness', 'humanlikeness', 'efficiency', 'changes'];
        document.querySelectorAll('.kpi-item').forEach((item, index) => {
            DOMUtils.addEventListener(item, 'click', () => {
                if (kpiTypes[index]) this.showKPIModal(kpiTypes[index]);
            });
        });

        if (el.kpiModalClose) {
            DOMUtils.addEventListener(el.kpiModalClose, 'click', () => this.hideKPIModal());
        }
        if (el.kpiModal) {
            DOMUtils.addEventListener(el.kpiModal, 'click', (e) => {
                if (e.target === el.kpiModal) this.hideKPIModal();
            });
        }
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && el.kpiModal?.classList.contains('show')) {
                this.hideKPIModal();
            }
        });
    }

    showKPIModal(kpiType) {
        const el = this.companion.elements;
        if (!el?.kpiModal) return;

        const kpiData = this.getKPIDetails(kpiType);
        el.kpiModalTitle.textContent = `${kpiData.title} Score Details`;
        el.kpiModalScore.textContent = kpiData.score;
        el.kpiModalDetails.innerHTML = this.generateCalculationHTML(kpiData);
        el.kpiModalMessages.innerHTML = this.generateContextHTML(kpiType);
        el.kpiModal.classList.add('show');
        document.body.style.overflow = 'hidden';
    }

    hideKPIModal() {
        const el = this.companion.elements;
        if (!el?.kpiModal) return;
        el.kpiModal.classList.remove('show');
        document.body.style.overflow = '';
    }

    getKPIDetails(kpiType) {
        const kpi = this.companion.kpiData || {};
        const scores = {
            accuracy: `${(kpi.accuracy ?? 0).toFixed(1)}/10`,
            helpfulness: `${(kpi.helpfulness ?? 0).toFixed(1)}/10`,
            completeness: `${(kpi.completeness ?? 0).toFixed(1)}/10`,
            humanlikeness: `${(kpi.humanlikeness ?? 0).toFixed(1)}/10`,
            efficiency: `${(kpi.efficiency ?? 0).toFixed(1)}/10`,
            changes: String(kpi.changes ?? 0)
        };
        return {
            title: KPI_MODAL_TITLES[kpiType] || kpiType,
            score: scores[kpiType] || '0.0/10',
            type: kpiType
        };
    }

    generateCalculationHTML(kpiData) {
        const c = this.companion;
        const type = kpiData.type;
        const safeProvider = Utils.escapeHtml(c.currentProvider);
        const statusLabel = c.isEnabled ? 'Active' : 'Inactive';
        const kpi = c.kpiData || {};

        if (KPI_STANDARD_CRITERIA[type]) {
            const meta = KPI_STANDARD_CRITERIA[type];
            const scoreVal = (kpi[type] ?? 0).toFixed(1);
            return `
                <div class="calculation-item">
                    <span class="calculation-label">🎯 Evaluation Method:</span>
                    <span class="calculation-value">LLM-powered intelligent analysis</span>
                </div>
                <div class="calculation-item">
                    <span class="calculation-label">📊 Analysis Criteria:</span>
                    <span class="calculation-value">${meta.criteria}</span>
                </div>
                <div class="calculation-item">
                    <span class="calculation-label">🤖 AI Provider:</span>
                    <span class="calculation-value">${safeProvider} (${statusLabel})</span>
                </div>
                <div class="calculation-item">
                    <span class="calculation-label">📝 Context Window:</span>
                    <span class="calculation-value">${meta.window}</span>
                </div>
                <div class="calculation-item">
                    <span class="calculation-label"><strong>🏆 Final Score:</strong></span>
                    <span class="calculation-value"><strong>${scoreVal}/10</strong></span>
                </div>
            `;
        }

        if (type === 'humanlikeness') {
            const hls = c.lastHLSEvaluation;
            const hlsScore = (kpi.humanlikeness ?? 0).toFixed(1);
            if (hls && typeof hls === 'object') {
                const rawSummary = String(hls.overallAssessment?.summary || '');
                const summaryPreview = rawSummary
                    ? `${Utils.escapeHtml(rawSummary.substring(0, 200))}${rawSummary.length > 200 ? '...' : ''}`
                    : 'No detailed explanation available';
                return `
                    <div class="calculation-item">
                        <span class="calculation-label">🎯 Evaluation Method:</span>
                        <span class="calculation-value">Advanced LLM-powered 5-dimension analysis</span>
                    </div>
                    <div class="calculation-item">
                        <span class="calculation-label">📊 Relevance & Coherence (30%):</span>
                        <span class="calculation-value">${Utils.escapeHtml(hls.breakdown?.relevance ?? 'N/A')}/100</span>
                    </div>
                    <div class="calculation-item">
                        <span class="calculation-label">🧠 Depth & Understanding (25%):</span>
                        <span class="calculation-value">${Utils.escapeHtml(hls.breakdown?.depth ?? 'N/A')}/100</span>
                    </div>
                    <div class="calculation-item">
                        <span class="calculation-label">🔄 Adaptability & Iteration (20%):</span>
                        <span class="calculation-value">${Utils.escapeHtml(hls.breakdown?.adaptability ?? 'N/A')}/100</span>
                    </div>
                    <div class="calculation-item">
                        <span class="calculation-label">💬 Expressiveness & Natural Language (15%):</span>
                        <span class="calculation-value">${Utils.escapeHtml(hls.breakdown?.expressiveness ?? 'N/A')}/100</span>
                    </div>
                    <div class="calculation-item">
                        <span class="calculation-label">🤝 Engagement & Responsiveness (10%):</span>
                        <span class="calculation-value">${Utils.escapeHtml(hls.breakdown?.engagement ?? 'N/A')}/100</span>
                    </div>
                    <div class="calculation-item">
                        <span class="calculation-label">🤖 AI Provider:</span>
                        <span class="calculation-value">${safeProvider} (${statusLabel})</span>
                    </div>
                    <div class="calculation-item">
                        <span class="calculation-label">📝 LLM Explanation:</span>
                        <span class="calculation-value" style="font-size: 0.9em; line-height: 1.4;">${summaryPreview}</span>
                    </div>
                    <div class="calculation-item">
                        <span class="calculation-label"><strong>🏆 Weighted Final Score:</strong></span>
                        <span class="calculation-value"><strong>${hlsScore}/10</strong></span>
                    </div>
                `;
            }
            return `
                <div class="calculation-item">
                    <span class="calculation-label">🎯 Evaluation Method:</span>
                    <span class="calculation-value">LLM-powered 5-dimension human-likeness analysis</span>
                </div>
                <div class="calculation-item">
                    <span class="calculation-label">🤖 AI Provider:</span>
                    <span class="calculation-value">${safeProvider} (${statusLabel})</span>
                </div>
                <div class="calculation-item">
                    <span class="calculation-label"><strong>🏆 Final Score:</strong></span>
                    <span class="calculation-value"><strong>${hlsScore}/10</strong></span>
                </div>
            `;
        }

        if (type === 'efficiency') {
            const tt = c.timeTracking || {};
            const avgFormatted = tt.avgResponseTime > 0 ? `${(tt.avgResponseTime / 1000).toFixed(1)}s` : 'N/A';
            const totalFormatted = tt.totalConversationTime > 0 ? `${(tt.totalConversationTime / 60000).toFixed(1)}m` : 'N/A';
            return `
                <div class="calculation-item">
                    <span class="calculation-label">Average Response Time:</span>
                    <span class="calculation-value">${avgFormatted}</span>
                </div>
                <div class="calculation-item">
                    <span class="calculation-label">Total Conversation Time:</span>
                    <span class="calculation-value">${totalFormatted}</span>
                </div>
                <div class="calculation-item">
                    <span class="calculation-label">Message Count:</span>
                    <span class="calculation-value">${tt.messageCount ?? 0}</span>
                </div>
                <div class="calculation-item">
                    <span class="calculation-label">Industry Standards:</span>
                    <span class="calculation-value">≤2s: Excellent, ≤10s: Good, ≤30s: Acceptable</span>
                </div>
                <div class="calculation-item">
                    <span class="calculation-label"><strong>Final Score:</strong></span>
                    <span class="calculation-value"><strong>${(kpi.efficiency ?? 0).toFixed(1)}/10</strong></span>
                </div>
            `;
        }

        if (type === 'changes') {
            const trendLabel = kpi.trend === 'improving' ? '↗ Improving' : kpi.trend === 'declining' ? '↘ Declining' : '→ Stable';
            const avg5 = (((kpi.accuracy ?? 0) + (kpi.helpfulness ?? 0) + (kpi.completeness ?? 0) + (kpi.humanlikeness ?? 0) + (kpi.efficiency ?? 0)) / 5).toFixed(1);
            return `
                <div class="calculation-item kpi-explanation-header">
                    <span class="calculation-label">🔄 What is "Changes"?</span>
                    <span class="calculation-value">Conversation Evolution Tracker</span>
                </div>
                <div class="calculation-item">
                    <span class="calculation-label">📊 Current Count:</span>
                    <span class="calculation-value">${kpi.changes ?? 0} AI responses analyzed</span>
                </div>
                <div class="calculation-item">
                    <span class="calculation-label">📈 Performance Trend:</span>
                    <span class="calculation-value">${trendLabel}</span>
                </div>
                <div class="calculation-item">
                    <span class="calculation-label">⚖️ Average Score (5 metrics):</span>
                    <span class="calculation-value">${avg5}/10</span>
                </div>
            `;
        }

        return '';
    }

    generateContextHTML(kpiType) {
        const c = this.companion;
        const currentAnalysisContext = c.getAdaptiveConversationContext('analysis');
        const analysisContextToUse = c.lastKPIAnalysisContext || currentAnalysisContext;

        if (!analysisContextToUse || analysisContextToUse === 'No conversation available.') {
            return '<p>No conversation context available for analysis. The KPI analysis uses conversation context from the session manager.</p>';
        }

        const contextLines = analysisContextToUse
            .split('\n')
            .filter((line) => line.startsWith('User:') || line.startsWith('Agent:'));

        if (contextLines.length === 0) {
            return `<p>No parsed messages found in conversation context. Debug info: Context preview: ${Utils.escapeHtml(analysisContextToUse.substring(0, 200))}...</p>`;
        }

        let html = `<div class="context-summary">
            <strong>KPI Analysis Context: </strong> ${contextLines.length} messages used for ${Utils.escapeHtml(kpiType)} analysis
            <br><small>Last analysis: ${Utils.escapeHtml(new Date().toLocaleTimeString())}</small>
        </div>`;

        const recentMessages = contextLines.slice(-10);
        recentMessages.forEach((line, index) => {
            const isUser = line.startsWith('User:');
            const role = isUser ? 'user' : 'assistant';
            const content = line.substring(isUser ? 5 : 6);
            const analysis = !isUser
                ? this.getContextualMessageAnalysis(content, kpiType)
                : 'User message - provides context for agent analysis';

            const messageNumber = contextLines.length - 10 + index + 1;
            const messageIndex = messageNumber > 0 ? messageNumber : index + 1;
            const safeContentPreview = `${Utils.escapeHtml(content.substring(0, 200))}${content.length > 200 ? '...' : ''}`;

            html += `
                <div class="context-message ${role}">
                    <div class="message-role">#${messageIndex} ${isUser ? 'User' : 'Agent'}</div>
                    <div class="message-content">${safeContentPreview}</div>
                    <div class="message-analysis">${Utils.escapeHtml(analysis)}</div>
                </div>
            `;
        });

        return html;
    }

    getContextualMessageAnalysis(_content, kpiType) {
        const c = this.companion;
        switch (kpiType) {
            case 'accuracy':
                return '🎯 Evaluated by LLM for factual correctness and information precision';
            case 'helpfulness':
                return '🤝 Analyzed for actionable guidance and practical problem-solving value';
            case 'completeness':
                return '📋 Assessed for comprehensive coverage and thoroughness by AI analysis';
            case 'humanlikeness':
                if (c.lastHLSEvaluation?.overallAssessment) {
                    const standoutQualities = c.lastHLSEvaluation.overallAssessment.standoutQualities || [];
                    const mainWeaknesses = c.lastHLSEvaluation.overallAssessment.mainWeaknesses || [];
                    let analysis = '🤖 LLM-evaluated human-likeness: ';
                    if (standoutQualities.length > 0) {
                        analysis += `Strengths: ${standoutQualities.slice(0, 2).join(', ')}`;
                    }
                    if (mainWeaknesses.length > 0) {
                        analysis += standoutQualities.length > 0
                            ? ` | Improvements: ${mainWeaknesses[0]}`
                            : `Areas for improvement: ${mainWeaknesses[0]}`;
                    }
                    return analysis || '🤖 Comprehensive 5-dimension human-likeness analysis';
                }
                return '🤖 LLM-powered human-likeness analysis across 5 dimensions';
            case 'efficiency':
                return '⚡ Response timing and conversation flow analysis';
            default:
                return '📊 LLM-powered intelligent analysis';
        }
    }

    // ─── Benchmark A/B Analysis & Streaming Evaluation ───────────────────

    async performBenchmarkAnalysis() {
        const c = this.companion;
        const { lastUserQuestion, lastAgentResponse } = this._extractLatestQuestionAnswerPair();

        if (!lastUserQuestion || !lastAgentResponse) {
            throw new Error('Could not find a complete user question and agent response pair to benchmark');
        }
        if (lastAgentResponse.length < 10) {
            throw new Error('Agent response is too short to provide meaningful benchmark analysis');
        }

        c.showTypingIndicator();
        try {
            const { messageDiv } = c.initializeStreamingMessage();
            let currentContent = `# 🧪 A/B Test Results Report\n\n## 📝 **Research Question:**\n> ${lastUserQuestion}\n\n**Methodology**: Scientific A/B testing comparing control group vs treatment group\n\n---`;
            c.updateStreamingContent(messageDiv, currentContent);
            c.showNotification('progress', '🧪 A/B Test Step 1/3: Getting control group response (general knowledge)...', 0);

            const optionAHeader = '\n\n## 🤖 **Option A: Control Group (General Knowledge)**\n\n';
            currentContent += optionAHeader;
            c.updateStreamingContent(messageDiv, currentContent);

            const generalKnowledgeResponse = await this.getGeneralKnowledgeResponseStreaming(lastUserQuestion, messageDiv, currentContent);
            const processedGeneralResponse = this.formatResponseForDisplay(generalKnowledgeResponse);
            currentContent = currentContent.replace(
                optionAHeader,
                `\n\n## 🤖 **Option A: Control Group (General Knowledge)**\n\n${processedGeneralResponse}\n\n---`
            );

            c.updateStreamingContent(messageDiv, currentContent);
            c.showNotification('progress', '🧪 A/B Test Step 2/3: Referencing treatment group response (agent with context)...', 0);

            currentContent += `\n\n## 💬 **Option B: Treatment Group (Agent with Conversational Context)**\n\n*📌 **Note**: The agent's response is already displayed in the chat window above. This A/B test compares that contextual response against the general knowledge response shown in Option A.*\n\n**Treatment Group Features:**\n- ✅ Full conversation context awareness\n- ✅ Domain-specific knowledge integration\n- ✅ Personalized response based on chat history\n- ✅ Context-aware follow-up capabilities\n\n---`;
            c.updateStreamingContent(messageDiv, currentContent);
            c.showNotification('progress', '🧪 A/B Test Step 3/3: Analyzing control vs treatment groups...', 0);

            const analysisHeader = '\n\n';
            currentContent += analysisHeader;
            c.updateStreamingContent(messageDiv, currentContent);

            const comparisonAnalysis = await this.getComparisonAnalysisStreaming(
                lastUserQuestion,
                generalKnowledgeResponse,
                lastAgentResponse,
                messageDiv,
                currentContent
            );

            currentContent = currentContent.replace(
                analysisHeader,
                `\n\n${comparisonAnalysis}\n\n---\n\n*💡 **How to Read A/B Test Results**: Option A = Control group (general knowledge only) | Option B = Treatment group (agent response shown in chat above) | This scientific comparison evaluates the effectiveness of contextual vs. general knowledge responses.*`
            );

            c.finalizeMessage(messageDiv, currentContent);
            c.clearAllNotifications();
        } finally {
            c.hideTypingIndicator();
        }
    }

    _extractLatestQuestionAnswerPair() {
        let lastUserQuestion = null;
        let lastAgentResponse = null;
        const selectors = ['.messageText', '.messageContent', '.message-content', '.messageDiv', '.message'];

        const chatWindow = DOMUtils.getElementById('chatWindow');
        if (chatWindow) {
            const containers = Array.from(chatWindow.querySelectorAll('.messageContainer')).reverse();
            for (const container of containers) {
                if (!container.classList.contains('botMessage') || lastAgentResponse) continue;
                let msgEl = null;
                for (const sel of selectors) {
                    msgEl = container.querySelector(sel);
                    if (msgEl) break;
                }
                if (!msgEl) continue;

                const fullContent = (msgEl.textContent || msgEl.innerText || '').trim();
                if (fullContent.length > 10) {
                    lastAgentResponse = fullContent;
                    let foundBot = false;
                    for (const prev of containers) {
                        if (prev === container) { foundBot = true; continue; }
                        if (foundBot && prev.classList.contains('userMessage')) {
                            for (const sel of selectors) {
                                const userEl = prev.querySelector(sel);
                                if (userEl) {
                                    lastUserQuestion = (userEl.textContent || userEl.innerText || '').trim();
                                    break;
                                }
                            }
                            if (lastUserQuestion) break;
                        }
                    }
                    break;
                }
            }
        }

        if (!lastAgentResponse || lastAgentResponse.length < 20) {
            const contextLines = this.companion.getAdaptiveConversationContext('analysis').split('\n');
            let collectingAgent = false;
            const agentLines = [];
            for (let i = contextLines.length - 1; i >= 0; i--) {
                const line = contextLines[i].trim();
                if (line.startsWith('Agent:') && !lastAgentResponse) {
                    collectingAgent = true;
                    const part = line.substring(6).trim();
                    if (part) agentLines.unshift(part);
                } else if (collectingAgent && !line.startsWith('User:') && line.length > 0) {
                    agentLines.unshift(line);
                } else if (line.startsWith('User:') && collectingAgent) {
                    lastUserQuestion = line.substring(5).trim();
                    lastAgentResponse = agentLines.join('\n').trim();
                    break;
                }
            }
        }

        return { lastUserQuestion, lastAgentResponse };
    }

    formatResponseForDisplay(response) {
        if (!response) return '*No response available*';
        return response
            .trim()
            .replace(/\r\n?/g, '\n')
            .replace(/\n{3,}/g, '\n\n')
            .replace(/([^\n])\n(#{1,6}\s)/g, '$1\n\n$2')
            .replace(/(#{1,6}[^\n]+)\n([^\n#])/g, '$1\n\n$2')
            .replace(/([^\n])\n(\s*[-*+]\s)/g, '$1\n\n$2')
            .replace(/([^\n])\n(\s*\d+\.\s)/g, '$1\n\n$2')
            .replace(/([^\n])\n(```)/g, '$1\n\n$2')
            .replace(/(```[^\n]*)\n([^\n`])/g, '$1\n\n$2');
    }

    async _streamEvaluationPrompt(prompt, messageDiv, currentContent) {
        const c = this.companion;
        c.estimateTokenUsage(prompt, true);
        if (c.currentProvider === 'ollama') {
            return c.streamOllamaResponse(prompt, messageDiv, currentContent, '');
        }
        const response = await c._llmRequest(prompt, { maxTokens: 2000, temperature: 0.3 });
        return this.simulateStreamingForAPI(response, messageDiv, currentContent, '');
    }

    async getGeneralKnowledgeResponseStreaming(question, messageDiv, currentContent) {
        const prompt = `Please answer this question using only your general knowledge. Do not reference any conversation context or previous messages. Provide a helpful, accurate response based solely on your training data.\n\nQuestion: ${question}`;
        return this._streamEvaluationPrompt(prompt, messageDiv, currentContent);
    }

    async getComparisonAnalysisStreaming(question, generalResponse, agentResponse, messageDiv, currentContent) {
        const prompt = `You are an expert conversation analyst conducting a scientific A/B test evaluation. Compare these two responses and provide an objective, context-aware analysis.

**ORIGINAL QUESTION:**
${question}

**OPTION A: General Knowledge Response (Control Group)**
${generalResponse}

**OPTION B: Agent Response with Conversation Context (Treatment Group)**
${agentResponse}

Evaluate Accuracy, Relevance, Completeness, Practical Value, and Clarity (1-10 scale), classify Question Type (Context-Specific / General Knowledge / Mixed), declare a Winner, and summarize Key Findings and Improvement Recommendations in clear Markdown.`;

        return this._streamEvaluationPrompt(prompt, messageDiv, currentContent);
    }

    async simulateStreamingForAPI(response, messageDiv, baseContent, sectionContent) {
        const words = response.split(' ');
        let streamedContent = '';
        for (let i = 0; i < words.length; i++) {
            streamedContent += words[i] + (i < words.length - 1 ? ' ' : '');
            this.companion.updateStreamingContent(messageDiv, baseContent + sectionContent + streamedContent);
            this.companion.scrollToBottom();
            await new Promise((resolve) => setTimeout(resolve, 50));
        }
        return response;
    }

    // ─── KPI Insights Panel Formatting ───────────────────────────────────

    async generateAndDisplayKPIExplanation(results) {
        const insightsEl = document.getElementById('kpiInsightsContent');
        if (!insightsEl) return;

        this._setKPIInsightsStatus('analyzing');
        insightsEl.classList.add('kpi-insights-stale');

        const welcomeEl = document.querySelector('#llmChatWindow .companion-welcome');
        if (welcomeEl) welcomeEl.style.display = 'none';
        const chatWindow = document.getElementById('llmChatWindow');
        if (chatWindow) chatWindow.style.display = 'none';

        try {
            const prompt = this.buildKPIExplanationPrompt(results);
            const explanation = await this.companion._llmRequest(prompt, { maxTokens: 400, temperature: 0.3 });

            if (explanation && explanation.trim()) {
                if (typeof marked !== 'undefined' && typeof DOMPurify !== 'undefined') {
                    insightsEl.innerHTML = DOMPurify.sanitize(
                        typeof marked.parse === 'function' ? marked.parse(explanation) : marked(explanation)
                    );
                } else {
                    insightsEl.innerHTML = `<p>${Utils.escapeHtml(explanation)}</p>`;
                }
                this._colorCodeInsightParagraphs(insightsEl);
            } else {
                this._renderFallbackInsights(insightsEl, results);
            }
            this._setKPIInsightsStatus('ready');
        } catch (error) {
            console.error('[AI Companion] KPI insight generation failed:', error);
            this._renderFallbackInsights(insightsEl, results);
            this._setKPIInsightsStatus('error');
        } finally {
            insightsEl.classList.remove('kpi-insights-stale');
        }
    }

    _setKPIInsightsStatus(state) {
        const statusEl = document.getElementById('kpiInsightsStatus');
        if (!statusEl) return;
        const dot = statusEl.querySelector('.kpi-status-dot');
        const text = statusEl.querySelector('.kpi-status-text');
        if (!dot || !text) return;

        statusEl.style.display = 'flex';
        statusEl.className = 'kpi-insights-status';

        if (state === 'analyzing') {
            statusEl.classList.add('status-analyzing');
            text.textContent = 'Analyzing performance...';
        } else if (state === 'ready') {
            statusEl.classList.add('status-ready');
            text.textContent = 'Analysis complete';
            setTimeout(() => {
                if (statusEl.classList.contains('status-ready')) statusEl.style.display = 'none';
            }, 3000);
        } else if (state === 'error') {
            statusEl.classList.add('status-error');
            text.textContent = 'Analysis failed';
            setTimeout(() => {
                if (statusEl.classList.contains('status-error')) statusEl.style.display = 'none';
            }, 5000);
        }
    }

    _colorCodeInsightParagraphs(container) {
        container.querySelectorAll('p').forEach((p) => {
            const html = p.innerHTML;
            const labels = ['Overview:', 'Found Issue:', 'Suggestion:'];
            const hasMultiple = labels.filter((l) => html.includes(l)).length > 1;

            if (hasMultiple) {
                const ul = document.createElement('ul');
                ul.className = 'kpi-insight-list';
                html.split(/(?=<strong>(?:Overview:|Found Issue:|Suggestion:)<\/strong>)/).forEach((part) => {
                    const trimmed = part.trim();
                    if (!trimmed) return;
                    const li = document.createElement('li');
                    li.innerHTML = trimmed;
                    if (trimmed.includes('Found Issue:')) li.className = 'insight-item-issue';
                    else if (trimmed.includes('Suggestion:')) li.className = 'insight-item-suggestion';
                    ul.appendChild(li);
                });
                p.replaceWith(ul);
            } else {
                const text = p.textContent || '';
                if (text.includes('Found Issue:')) p.style.color = '#b45309';
                else if (text.includes('Suggestion:')) p.style.color = '#0369a1';
            }
        });
    }

    _renderFallbackInsights(el, results) {
        const eff = this.companion.kpiData.efficiency || 0;
        const avg = (results.accuracy + results.helpfulness + results.completeness + eff) / 4;
        const level = avg >= 8 ? 'Excellent' : avg >= 6 ? 'Good' : avg >= 4 ? 'Fair' : 'Needs Improvement';

        const renderKPI = (name, score, overview, issue, suggestion) => {
            let html = `<div class="insight-kpi-section"><h4 class="insight-kpi-title">${name} (${score.toFixed(1)}/10)</h4><ul class="kpi-insight-list">`;
            html += `<li><strong>Overview:</strong> ${overview}</li>`;
            if (score < 8 && issue) html += `<li class="insight-item-issue"><strong>Found Issue:</strong> ${issue}</li>`;
            if (score < 8 && suggestion) html += `<li class="insight-item-suggestion"><strong>Suggestion:</strong> ${suggestion}</li>`;
            return `${html}</ul></div>`;
        };

        el.innerHTML = `
            <div class="insight-assessment"><strong>Overall: ${level}</strong> (${avg.toFixed(1)}/10)</div>
            ${renderKPI('Accuracy', results.accuracy,
                results.accuracy >= 8 ? 'Factually correct and relevant to the question.' : results.accuracy >= 6 ? 'Mostly accurate with minor gaps.' : 'Contains inaccuracies or off-topic content.',
                results.accuracy < 6 ? 'Response includes incorrect or irrelevant information.' : results.accuracy < 8 ? 'Some claims lack supporting evidence.' : null,
                results.accuracy < 8 ? 'Add source citations and verify facts before responding.' : null)}
            ${renderKPI('Helpfulness', results.helpfulness,
                results.helpfulness >= 8 ? 'Provides clear, actionable guidance.' : results.helpfulness >= 6 ? 'Somewhat helpful but lacks concrete steps.' : 'Not actionable for the user.',
                results.helpfulness < 6 ? 'No practical steps or actions provided.' : results.helpfulness < 8 ? 'Could include more step-by-step instructions.' : null,
                results.helpfulness < 8 ? 'Include numbered steps and specific actions the user can take.' : null)}
            ${renderKPI('Completeness', results.completeness,
                results.completeness >= 8 ? 'Thoroughly covers all aspects of the question.' : results.completeness >= 6 ? 'Covers main points but misses some details.' : 'Significant gaps in the response.',
                results.completeness < 6 ? 'Key aspects of the question were not addressed.' : results.completeness < 8 ? 'Some sub-topics or edge cases not covered.' : null,
                results.completeness < 8 ? 'Address all parts of multi-part questions and anticipate follow-ups.' : null)}
            ${renderKPI('Efficiency', eff,
                eff >= 8 ? 'Fast response time.' : eff >= 6 ? 'Acceptable response time.' : 'Response was slow.',
                eff < 6 ? 'Long wait time may frustrate users.' : null,
                eff < 8 ? 'Optimize knowledge source queries and reduce topic complexity.' : null)}
        `;
    }

    buildKPIExplanationPrompt(results) {
        const c = this.companion;
        const efficiency = c.kpiData.efficiency?.toFixed(1) || '0.0';
        const trend = c.kpiData.trend || 'stable';
        const fullContext = c.getAdaptiveConversationContext('analysis') || '';
        const contextLines = fullContext.split('\n');
        const userLines = contextLines.filter((l) => l.startsWith('User:'));
        const agentLines = contextLines.filter((l) => l.startsWith('Agent:'));
        const pairCount = Math.min(3, userLines.length, agentLines.length);
        const recentPairs = [];
        for (let i = 0; i < pairCount; i++) {
            recentPairs.push(userLines[userLines.length - pairCount + i]);
            recentPairs.push(agentLines[agentLines.length - pairCount + i]);
        }
        const conversationExcerpt = recentPairs.length > 0
            ? recentPairs.join('\n')
            : `${userLines.at(-1) || ''}\n${agentLines.at(-1) || ''}`;

        const langInst = window.i18n?.language === 'zh'
            ? '\nCRITICAL: ALL output text MUST be in Chinese. Keep markdown headers (### Accuracy etc.) in English for parsing.'
            : '';

        return `You are a concise chatbot quality analyst. Analyze ONLY the actual conversation below.${langInst}

Scores: Accuracy ${results.accuracy.toFixed(1)}/10, Helpfulness ${results.helpfulness.toFixed(1)}/10, Completeness ${results.completeness.toFixed(1)}/10, Efficiency ${efficiency}/10. Trend: ${trend}.

=== ACTUAL CONVERSATION ===
${conversationExcerpt}
=== END OF CONVERSATION ===

Respond in Markdown with ### Accuracy, ### Helpfulness, ### Completeness, and ### Efficiency sections containing **Overview:** and (only when score < 8) **Found Issue:** and **Suggestion:**.`;
    }
}
