/**
 * AppearanceController
 * Extracted from Application controller to centralize appearance side-panel controls,
 * color themes, custom home background/headings, font size scaling, layout visibility
 * toggles, and locale switching.
 */

import { DOMUtils } from '../utils/domUtils.js';
import { i18n } from '../utils/i18n.js';

export const THEME_PRESETS = {
    default: { background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)', tone: 'dark' },
    ocean: { background: 'linear-gradient(135deg, #2E86AB 0%, #A23B72 100%)', tone: 'dark' },
    sunset: { background: 'linear-gradient(135deg, #F18701 0%, #F35B04 100%)', tone: 'dark' },
    forest: { background: 'linear-gradient(135deg, #134E5E 0%, #71B280 100%)', tone: 'dark' },
    cosmic: { background: 'linear-gradient(135deg, #434343 0%, #000000 100%)', tone: 'dark' },
    aurora: { background: 'linear-gradient(135deg, #00C9FF 0%, #92FE9D 100%)', tone: 'light' },
    minimal: { background: 'linear-gradient(135deg, #f7f7f7 0%, #e0e0e0 100%)', tone: 'light' },
    dark: { background: 'linear-gradient(135deg, #2c3e50 0%, #34495e 100%)', tone: 'dark' }
};

export function resolveThemePreset(themeName) {
    return THEME_PRESETS[themeName] || THEME_PRESETS.default;
}

export class AppearanceController {
    /**
     * @param {import('./application.js').Application} app
     */
    constructor(app) {
        this.app = app;
    }

    get elements() {
        return this.app.elements;
    }

    get uiState() {
        return this.app.uiState;
    }

    /**
     * Attach all appearance side-panel and display toggle listeners
     */
    attachListeners() {
        const el = this.elements;

        this._bindAppearanceTriggers();
        DOMUtils.addEventListener(el.closeAppearancePanel, 'click', () => {
            this.toggleAppearancePanel(false);
        });
        if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && el.appearanceSidePanel?.classList.contains('open')) {
                    this.toggleAppearancePanel(false);
                }
            });
        }

        if (el.appearanceMessageIconToggle) {
            DOMUtils.addEventListener(el.appearanceMessageIconToggle, 'change', (e) => {
                this.toggleMessageIcons(e.target.checked);
            });
        }
        if (el.messageIconToggle) {
            DOMUtils.addEventListener(el.messageIconToggle, 'change', (e) => {
                this.toggleMessageIcons(e.target.checked);
            });
        }
        if (el.appearanceShowUserMessagesToggle) {
            DOMUtils.addEventListener(el.appearanceShowUserMessagesToggle, 'change', (e) => {
                this.toggleUserMessagesVisibility(e.target.checked);
            });
        }
        if (el.appearanceShowMetricsToggle) {
            DOMUtils.addEventListener(el.appearanceShowMetricsToggle, 'change', (e) => {
                this.toggleMetricsVisibility(e.target.checked);
            });
        }
        if (el.appearanceAutoHideMetadataToggle) {
            DOMUtils.addEventListener(el.appearanceAutoHideMetadataToggle, 'change', (e) => {
                this.toggleAutoHideMetadata(e.target.checked);
            });
        }
        if (el.appearanceAutoHideSidebarToggle) {
            DOMUtils.addEventListener(el.appearanceAutoHideSidebarToggle, 'change', (e) => {
                this.toggleAutoHideSidebar(e.target.checked);
            });
        }

        if (el.appearanceAgentFontSize) {
            DOMUtils.addEventListener(el.appearanceAgentFontSize, 'input', (e) => {
                this.updateAgentFontSize(e.target.value);
            });
        }
        if (el.appearanceCompanionFontSize) {
            DOMUtils.addEventListener(el.appearanceCompanionFontSize, 'input', (e) => {
                this.updateCompanionFontSize(e.target.value);
            });
        }

        if (el.appearanceThemeGallery) {
            el.appearanceThemeGallery.addEventListener('click', (e) => {
                const themeOption = e.target.closest('.theme-option');
                if (themeOption) {
                    this.selectColorTheme(themeOption.dataset.theme);
                }
            });
        }

        if (el.homeBgFileInput) {
            el.homeBgFileInput.addEventListener('change', (e) => {
                const file = e.target.files[0];
                if (!file) return;
                if (file.size > 5 * 1024 * 1024) {
                    alert('Image size must be under 5 MB');
                    e.target.value = '';
                    return;
                }
                const reader = new FileReader();
                reader.onload = (ev) => {
                    localStorage.setItem('homeBgImage', ev.target.result);
                    this.applyHomeBgImage();
                    this.syncHomeBgPreview();
                };
                reader.readAsDataURL(file);
                e.target.value = '';
            });
        }
        if (el.homeBgRemoveBtn) {
            el.homeBgRemoveBtn.addEventListener('click', () => {
                this.removeHomeBgImage();
            });
        }

        if (el.homeTitleInput) {
            el.homeTitleInput.addEventListener('input', (e) => {
                const val = e.target.value.trim();
                const title = document.querySelector('.home-title');
                if (title) title.textContent = val || i18n.t('home.defaultTitle');
                if (val) {
                    localStorage.setItem('homeTitle', val);
                } else {
                    localStorage.removeItem('homeTitle');
                }
            });
        }
        if (el.homeSubtitleInput) {
            el.homeSubtitleInput.addEventListener('input', (e) => {
                const val = e.target.value.trim();
                const subtitle = document.querySelector('.home-subtitle');
                if (subtitle) subtitle.textContent = val || i18n.t('home.defaultSubtitle');
                if (val) {
                    localStorage.setItem('homeSubtitle', val);
                } else {
                    localStorage.removeItem('homeSubtitle');
                }
            });
        }

        if (el.languageSelect) {
            el.languageSelect.addEventListener('change', (e) => {
                i18n.setLanguage(e.target.value);
                const savedTitle = localStorage.getItem('homeTitle');
                const savedSubtitle = localStorage.getItem('homeSubtitle');
                const titleEl = document.querySelector('.home-title');
                const subtitleEl = document.querySelector('.home-subtitle');
                if (titleEl && !savedTitle) titleEl.textContent = i18n.t('home.defaultTitle');
                if (subtitleEl && !savedSubtitle) subtitleEl.textContent = i18n.t('home.defaultSubtitle');
                if (this.app.homeController?.renderHomeAgentCards) {
                    this.app.homeController.renderHomeAgentCards();
                } else {
                    this.app.renderHomeAgentCards?.();
                }
                import('../ui/creditBreakdownModal.js')
                    .then(({ creditBreakdownModal }) => creditBreakdownModal.syncHeaderBadges())
                    .catch(() => {});
            });
        }

        if (el.streamingStyleSelect) {
            DOMUtils.addEventListener(el.streamingStyleSelect, 'change', (e) => {
                localStorage.setItem('streamingStyle', e.target.value);
            });
        }
        if (el.streamingSpeedSelect) {
            DOMUtils.addEventListener(el.streamingSpeedSelect, 'change', (e) => {
                localStorage.setItem('streamingSpeed', e.target.value);
            });
        }
        if (el.suggestedActionsPositionSelect) {
            DOMUtils.addEventListener(el.suggestedActionsPositionSelect, 'change', (e) => {
                localStorage.setItem('suggestedActionsPosition', e.target.value);
            });
        }
        if (el.thinkingDotStyleSelect) {
            DOMUtils.addEventListener(el.thinkingDotStyleSelect, 'change', (e) => {
                localStorage.setItem('thinkingDotStyle', e.target.value);
            });
        }

        if (el.enableStreamingCheckbox) {
            DOMUtils.addEventListener(el.enableStreamingCheckbox, 'change', (e) => {
                localStorage.setItem('enableStreaming', e.target.checked.toString());
            });
        }
        if (el.enableSideBrowserCheckbox) {
            DOMUtils.addEventListener(el.enableSideBrowserCheckbox, 'change', (e) => {
                localStorage.setItem('enableSideBrowser', e.target.checked.toString());
            });
        }
        if (el.autoOpenCitationsCheckbox) {
            DOMUtils.addEventListener(el.autoOpenCitationsCheckbox, 'change', (e) => {
                localStorage.setItem('autoOpenCitations', e.target.checked.toString());
            });
        }
        if (el.openAttachmentsSideBrowserCheckbox) {
            DOMUtils.addEventListener(el.openAttachmentsSideBrowserCheckbox, 'change', (e) => {
                localStorage.setItem('openAttachmentsSideBrowser', e.target.checked.toString());
            });
        }
        if (el.fullWidthMessagesCheckbox) {
            DOMUtils.addEventListener(el.fullWidthMessagesCheckbox, 'change', (e) => {
                localStorage.setItem('fullWidthMessages', e.target.checked.toString());
                this.toggleFullWidthMessages(e.target.checked);
            });
        }
    }

    toggleFullWidthMessages(enabled) {
        const chatWindow = this.elements.chatWindow;
        if (!chatWindow) return;
        if (enabled) {
            DOMUtils.addClass(chatWindow, 'full-width-messages');
        } else {
            DOMUtils.removeClass(chatWindow, 'full-width-messages');
        }
    }

    _getAppearanceTriggers() {
        const triggers = new Set();
        if (this.elements.appearanceButton) triggers.add(this.elements.appearanceButton);
        document.querySelectorAll('[data-nav-action="appearance"]').forEach((btn) => triggers.add(btn));
        return Array.from(triggers);
    }

    _bindAppearanceTriggers() {
        this._getAppearanceTriggers().forEach((trigger) => {
            if (trigger._appearanceBound) return;
            trigger._appearanceBound = true;
            DOMUtils.addEventListener(trigger, 'click', () => {
                this.toggleAppearancePanel();
            });
        });
    }

    toggleAppearancePanel(forceState) {
        const panel = this.elements.appearanceSidePanel;
        if (!panel) return;

        const isOpen = panel.classList.contains('open');
        const shouldOpen = forceState !== undefined ? forceState : !isOpen;
        const triggers = this._getAppearanceTriggers();

        if (shouldOpen) {
            this.app.mobileUtils?.forceCloseDrawers?.();
            panel.classList.add('open');
            triggers.forEach((btn) => btn.classList.add('active'));
            this.syncAppearancePanelState();
        } else {
            panel.classList.remove('open');
            triggers.forEach((btn) => btn.classList.remove('active'));
        }
    }

    syncAppearancePanelState() {
        const el = this.elements;
        if (el.appearanceMessageIconToggle) {
            el.appearanceMessageIconToggle.checked = this.uiState.messageIconsEnabled;
        }
        if (el.appearanceShowUserMessagesToggle) {
            el.appearanceShowUserMessagesToggle.checked = this.uiState.showUserMessages;
        }
        if (el.appearanceShowMetricsToggle) {
            el.appearanceShowMetricsToggle.checked = this.uiState.showMetrics;
        }
        if (el.appearanceAutoHideMetadataToggle) {
            el.appearanceAutoHideMetadataToggle.checked = this.uiState.autoHideMetadata;
        }
        if (el.appearanceAutoHideSidebarToggle) {
            el.appearanceAutoHideSidebarToggle.checked = this.uiState.autoHideSidebar;
        }

        const agentSize = localStorage.getItem('agentChatFontSize') || '15';
        const companionSize = localStorage.getItem('companionChatFontSize') || '12';
        if (el.appearanceAgentFontSize) {
            el.appearanceAgentFontSize.value = agentSize;
            if (el.appearanceAgentFontSizeValue) el.appearanceAgentFontSizeValue.textContent = agentSize + 'px';
        }
        if (el.appearanceCompanionFontSize) {
            el.appearanceCompanionFontSize.value = companionSize;
            if (el.appearanceCompanionFontSizeValue) el.appearanceCompanionFontSizeValue.textContent = companionSize + 'px';
        }

        const savedTheme = localStorage.getItem('selectedColorTheme') || 'default';
        this.syncThemeOptionSelection(savedTheme);

        if (el.streamingStyleSelect) {
            el.streamingStyleSelect.value = localStorage.getItem('streamingStyle') || 'typewriter';
        }
        if (el.streamingSpeedSelect) {
            el.streamingSpeedSelect.value = localStorage.getItem('streamingSpeed') || 'normal';
        }
        if (el.suggestedActionsPositionSelect) {
            el.suggestedActionsPositionSelect.value = localStorage.getItem('suggestedActionsPosition') || 'aboveInput';
        }
        if (el.thinkingDotStyleSelect) {
            el.thinkingDotStyleSelect.value = localStorage.getItem('thinkingDotStyle') || 'bounce';
        }

        this.syncHomeBgPreview();

        if (el.homeTitleInput) {
            el.homeTitleInput.value = localStorage.getItem('homeTitle') || '';
        }
        if (el.homeSubtitleInput) {
            el.homeSubtitleInput.value = localStorage.getItem('homeSubtitle') || '';
        }
        if (el.languageSelect) {
            el.languageSelect.value = i18n.language;
        }
    }

    updateAgentFontSize(size) {
        const fontSize = `${size}px`;
        document.documentElement.style.setProperty('--agent-chat-font-size', fontSize);
        if (this.elements.appearanceAgentFontSizeValue) {
            this.elements.appearanceAgentFontSizeValue.textContent = fontSize;
        }
        this.refreshAgentMessageStyles(fontSize);
        localStorage.setItem('agentChatFontSize', size);
    }

    updateCompanionFontSize(size) {
        const fontSize = `${size}px`;
        document.documentElement.style.setProperty('--companion-chat-font-size', fontSize);
        if (this.elements.appearanceCompanionFontSizeValue) {
            this.elements.appearanceCompanionFontSizeValue.textContent = fontSize;
        }
        this.refreshCompanionMessageStyles(fontSize);
        localStorage.setItem('companionChatFontSize', size);
    }

    refreshAgentMessageStyles(fontSize) {
        const chatWindow = DOMUtils.getElementById('chatWindow');
        if (!chatWindow) return;
        const agentMessages = chatWindow.querySelectorAll(
            '.botMessage .messageContent, ' +
            '.userMessage .messageContent, ' +
            '.full-width-messages .botMessage .messageContent, ' +
            '.companion-response .messageContent, ' +
            '.full-width-messages .companion-response .messageContent, ' +
            '.messageText'
        );
        agentMessages.forEach(messageContent => {
            const originalFontSize = messageContent.style.fontSize;
            messageContent.style.fontSize = fontSize;
            requestAnimationFrame(() => {
                messageContent.style.fontSize = originalFontSize || '';
            });
        });
    }

    refreshCompanionMessageStyles(fontSize) {
        const llmChatWindow = DOMUtils.getElementById('llmChatWindow');
        if (!llmChatWindow) return;
        const companionMessages = llmChatWindow.querySelectorAll('.messageContent, .messageText');
        companionMessages.forEach(messageContent => {
            const originalFontSize = messageContent.style.fontSize;
            messageContent.style.fontSize = fontSize;
            requestAnimationFrame(() => {
                messageContent.style.fontSize = originalFontSize || '';
            });
        });
    }

    loadFontSizeSettings() {
        const savedAgentSize = localStorage.getItem('agentChatFontSize') || '15';
        if (this.elements.appearanceAgentFontSize) {
            this.elements.appearanceAgentFontSize.value = savedAgentSize;
            this.updateAgentFontSize(savedAgentSize);
        } else {
            document.documentElement.style.setProperty('--agent-chat-font-size', savedAgentSize + 'px');
        }

        const savedCompanionSize = localStorage.getItem('companionChatFontSize') || '12';
        if (this.elements.appearanceCompanionFontSize) {
            this.elements.appearanceCompanionFontSize.value = savedCompanionSize;
            this.updateCompanionFontSize(savedCompanionSize);
        } else {
            document.documentElement.style.setProperty('--companion-chat-font-size', savedCompanionSize + 'px');
        }
    }

    setupColorThemeSelection() {
        const themeOptions = document.querySelectorAll('.theme-option');
        themeOptions.forEach(option => {
            DOMUtils.addEventListener(option, 'click', () => {
                const themeName = option.getAttribute('data-theme');
                this.selectColorTheme(themeName);
            });
        });

        if (themeOptions.length > 0) {
            this.updateThemeUISelection();
        }
    }

    syncThemeOptionSelection(themeName) {
        const resolved = THEME_PRESETS[themeName] ? themeName : 'default';
        document.querySelectorAll('.theme-option').forEach(option => {
            const isSelected = option.getAttribute('data-theme') === resolved;
            option.classList.toggle('selected', isSelected);
            option.classList.toggle('active', isSelected);
        });
    }

    selectColorTheme(themeName) {
        const resolved = THEME_PRESETS[themeName] ? themeName : 'default';
        this.syncThemeOptionSelection(resolved);
        this.applyColorTheme(resolved);
        localStorage.setItem('selectedColorTheme', resolved);
        this.app.state.currentTheme = resolved;
    }

    applyColorTheme(themeName) {
        const preset = resolveThemePreset(themeName);
        const root = document.documentElement;
        root.style.setProperty('--theme-background', preset.background);
        root.dataset.themeTone = preset.tone;
        root.dataset.colorTheme = THEME_PRESETS[themeName] ? themeName : 'default';
    }

    loadColorThemeSetting() {
        const savedTheme = localStorage.getItem('selectedColorTheme') || 'default';
        this.selectColorTheme(savedTheme);
        this.applyHomeBgImage();
    }

    applyHomeBgImage() {
        const homePage = document.getElementById('homePage');
        if (!homePage) return;

        const imageData = localStorage.getItem('homeBgImage');
        let bgLayer = homePage.querySelector('.home-bg-image');

        if (imageData) {
            if (!bgLayer) {
                bgLayer = document.createElement('div');
                bgLayer.className = 'home-bg-image';
                homePage.prepend(bgLayer);
            }
            bgLayer.style.backgroundImage = `url(${imageData})`;
            homePage.classList.add('has-bg-image');
        } else {
            if (bgLayer) bgLayer.remove();
            homePage.classList.remove('has-bg-image');
        }
    }

    removeHomeBgImage() {
        localStorage.removeItem('homeBgImage');
        this.applyHomeBgImage();
        this.syncHomeBgPreview();
    }

    syncHomeBgPreview() {
        const preview = document.getElementById('homeBgPreview');
        const removeBtn = document.getElementById('homeBgRemoveBtn');
        if (!preview) return;

        const imageData = localStorage.getItem('homeBgImage');
        if (imageData) {
            preview.innerHTML = '';
            const img = document.createElement('img');
            img.src = imageData;
            img.alt = 'Background preview';
            preview.appendChild(img);
            if (removeBtn) removeBtn.style.display = '';
        } else {
            preview.innerHTML = '<span class="home-bg-placeholder">No image selected</span>';
            if (removeBtn) removeBtn.style.display = 'none';
        }
    }

    updateThemeUISelection() {
        this.syncThemeOptionSelection(this.getCurrentTheme());
    }

    getCurrentTheme() {
        return this.app.state.currentTheme || 'default';
    }

    isThemeActive(themeName) {
        return this.getCurrentTheme() === themeName;
    }

    toggleMessageIcons(enabled) {
        this.uiState.messageIconsEnabled = enabled;
        localStorage.setItem('messageIconsEnabled', enabled.toString());

        document.querySelectorAll('.messageIcon').forEach(icon => {
            icon.style.display = enabled ? '' : 'none';
        });

        const iconToggle = document.getElementById('messageIconToggle');
        if (iconToggle) iconToggle.checked = enabled;
        if (this.elements.appearanceMessageIconToggle) {
            this.elements.appearanceMessageIconToggle.checked = enabled;
        }
    }

    toggleUserMessagesVisibility(enabled) {
        this.uiState.showUserMessages = enabled;
        localStorage.setItem('appearanceShowUserMessages', enabled.toString());
        document.body.classList.toggle('hide-user-messages', !enabled);
        if (this.elements.appearanceShowUserMessagesToggle) {
            this.elements.appearanceShowUserMessagesToggle.checked = enabled;
        }
    }

    toggleMetricsVisibility(enabled) {
        this.uiState.showMetrics = enabled;
        localStorage.setItem('appearanceShowMetrics', enabled.toString());
        document.body.classList.toggle('hide-metrics', !enabled);
        if (this.elements.appearanceShowMetricsToggle) {
            this.elements.appearanceShowMetricsToggle.checked = enabled;
        }
    }

    toggleAutoHideMetadata(enabled) {
        this.uiState.autoHideMetadata = enabled;
        localStorage.setItem('appearanceAutoHideMetadata', enabled.toString());
        document.body.classList.toggle('auto-hide-metadata', enabled);
        if (this.elements.appearanceAutoHideMetadataToggle) {
            this.elements.appearanceAutoHideMetadataToggle.checked = enabled;
        }
    }

    toggleAutoHideSidebar(enabled) {
        this.uiState.autoHideSidebar = enabled;
        localStorage.setItem('appearanceAutoHideSidebar', enabled.toString());
        document.body.classList.toggle('auto-hide-sidebar', enabled);
        if (this.elements.appearanceAutoHideSidebarToggle) {
            this.elements.appearanceAutoHideSidebarToggle.checked = enabled;
        }
    }

    toggleLeftPanel(collapsed) {
        this.uiState.leftPanelCollapsed = collapsed;
        localStorage.setItem('leftPanelCollapsed', collapsed.toString());

        if (document.body) {
            if (collapsed) {
                DOMUtils.addClass(document.body, 'leftPanelCollapsed');
            } else {
                DOMUtils.removeClass(document.body, 'leftPanelCollapsed');
            }
        }

        this.updateSideCommandBarState();
    }

    updateSideCommandBarState() {
        const conversationsBtn = this.elements.conversationsButton;
        if (conversationsBtn) {
            if (this.uiState.leftPanelCollapsed) {
                DOMUtils.removeClass(conversationsBtn, 'active');
            } else {
                DOMUtils.addClass(conversationsBtn, 'active');
            }
        }
    }

    loadUIState() {
        const el = this.elements;

        this.toggleLeftPanel(this.uiState.leftPanelCollapsed);
        this.toggleMessageIcons(this.uiState.messageIconsEnabled);
        this.toggleUserMessagesVisibility(this.uiState.showUserMessages);
        this.toggleMetricsVisibility(this.uiState.showMetrics);
        this.toggleAutoHideMetadata(this.uiState.autoHideMetadata);
        this.toggleAutoHideSidebar(this.uiState.autoHideSidebar);

        const fullWidthEnabled = localStorage.getItem('fullWidthMessages') === 'true';
        this.toggleFullWidthMessages(fullWidthEnabled);

        this.loadColorThemeSetting();
        this.loadFontSizeSettings();

        i18n.applyToDOM();
        if (el.languageSelect) {
            el.languageSelect.value = i18n.language;
        }

        const savedTitle = localStorage.getItem('homeTitle');
        const savedSubtitle = localStorage.getItem('homeSubtitle');
        if (savedTitle) {
            const titleEl = document.querySelector('.home-title');
            if (titleEl) titleEl.textContent = savedTitle;
        }
        if (savedSubtitle) {
            const subtitleEl = document.querySelector('.home-subtitle');
            if (subtitleEl) subtitleEl.textContent = savedSubtitle;
        }

        this.updateSideCommandBarState();

        const showCompanion = localStorage.getItem('showCompanionModel') !== 'false';
        const isCompanionEnabled = localStorage.getItem('enableLLM') === 'true';
        const companionPanel = document.getElementById('companionStatusPanel');
        if (companionPanel) {
            companionPanel.style.display = (isCompanionEnabled && showCompanion) ? '' : 'none';
        }

        if (el.enableStreamingCheckbox) {
            el.enableStreamingCheckbox.checked = localStorage.getItem('enableStreaming') === 'true';
        }
        if (el.enableSideBrowserCheckbox) {
            const sideBrowserSetting = localStorage.getItem('enableSideBrowser');
            el.enableSideBrowserCheckbox.checked = sideBrowserSetting === null ? true : sideBrowserSetting === 'true';
            if (sideBrowserSetting === null) localStorage.setItem('enableSideBrowser', 'true');
        }
        if (el.autoOpenCitationsCheckbox) {
            el.autoOpenCitationsCheckbox.checked = localStorage.getItem('autoOpenCitations') === 'true';
        }
        if (el.openAttachmentsSideBrowserCheckbox) {
            el.openAttachmentsSideBrowserCheckbox.checked = localStorage.getItem('openAttachmentsSideBrowser') === 'true';
        }
        if (el.fullWidthMessagesCheckbox) {
            el.fullWidthMessagesCheckbox.checked = fullWidthEnabled;
        }
    }
}
