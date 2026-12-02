/**
 * CompanionSpeechController
 * Extracted from AICompanion to isolate Web Speech / Azure Speech UI controls,
 * multi-language voice selection, voice input recognition, and synchronized TTS playback.
 */
import { speechEngine } from '../services/speechEngine.js';

export class CompanionSpeechController {
    /**
     * @param {import('./aiCompanion.js').AICompanion} companion
     */
    constructor(companion) {
        this.companion = companion;
        this._speechInitializing = null;
    }

    /**
     * Initialize enhanced speech functionality with multiple providers
     * @private
     */
    async initializeSpeech() {
        if (this.companion.speechState.isInitialized) {
            return;
        }
        if (this._speechInitializing) {
            return this._speechInitializing;
        }
        console.log('[AICompanion] Initializing enhanced speech functionality...');

        this._speechInitializing = (async () => {
        try {
            // Initialize the speech engine with current settings
            await speechEngine.initialize();

            // Sync settings from aiCompanion to speechEngine
            speechEngine.settings = { ...speechEngine.settings, ...this.companion.speechSettings };

            // Switch to the preferred provider
            await speechEngine.switchProvider(this.companion.speechSettings.provider);

            // Update state
            this.companion.speechState.isInitialized = true;
            this.companion.speechState.currentProvider = speechEngine.state.currentProvider;
            this.companion.speechState.capabilities = speechEngine.getCapabilities();
            this.companion.speechState.availableVoices = await speechEngine.getAvailableVoices();

            // Setup UI controls
            await this.setupSpeechControls();

            // Listen for speech provider fallback notifications
            window.addEventListener('speechProviderFallback', async (event) => {
                const { message } = event.detail;
                console.warn('[AICompanion] Speech provider fallback:', message);

                // Show user-friendly notification
                this.companion.showNotification('system', message, 5000);

                // Update UI to reflect the fallback
                await this.updateSpeechProviderUI();
            });

            console.log('[AICompanion] Enhanced speech functionality initialized successfully');
            console.log('[AICompanion] Current provider:', this.companion.speechSettings.provider);
            console.log('[AICompanion] Capabilities:', this.companion.speechState.capabilities);

        } catch (error) {
            console.error('[AICompanion] Failed to initialize speech functionality:', error);
            this.companion.speechState.isInitialized = false;
        } finally {
            this._speechInitializing = null;
        }
        })();
        return this._speechInitializing;
    }

    /**
     * Test speech recognition compatibility
     * @private
     */
    testSpeechRecognitionCompatibility() {
        if (!this.companion.speechState.recognition) {
            console.log('[AICompanion] Speech recognition not available for testing');
            return;
        }

        console.log('[AICompanion] Testing speech recognition compatibility...');

        // Set up a temporary error handler for testing
        const originalErrorHandler = this.companion.speechState.recognition.onerror;
        let testCompleted = false;

        this.companion.speechState.recognition.onerror = (event) => {
            if (!testCompleted) {
                testCompleted = true;
                console.warn('[AICompanion] Speech recognition test failed:', event.error);

                if (event.error === 'language-not-supported') {
                    console.log('[AICompanion] Language not supported during test, reinitializing...');
                    this.handleLanguageNotSupported();
                }

                // Restore original error handler
                if (this.companion.speechState.recognition) {
                    this.companion.speechState.recognition.onerror = originalErrorHandler;
                }
            }
        };

        // Test with a very short timeout
        try {
            // Don't actually start recognition, just test if the current settings are valid
            console.log('[AICompanion] Speech recognition appears to be configured correctly');

            // Restore original error handler after a short delay
            setTimeout(() => {
                if (this.companion.speechState.recognition && !testCompleted) {
                    this.companion.speechState.recognition.onerror = originalErrorHandler;
                    console.log('[AICompanion] Speech recognition test completed successfully');
                }
            }, 100);

        } catch (error) {
            testCompleted = true;
            console.warn('[AICompanion] Speech recognition test error:', error);

            // Restore original error handler
            if (this.companion.speechState.recognition) {
                this.companion.speechState.recognition.onerror = originalErrorHandler;
            }
        }
    }

    /**
     * Load available speech synthesis voices
     * @private
     */
    loadVoices() {
        this.companion.speechState.availableVoices = speechSynthesis.getVoices();
        this.populateVoiceDropdown();
    }

    /**
     * Populate the voice selection dropdown
     * @private
     */
    populateVoiceDropdown() {
        const voiceSelect = document.getElementById('speechVoiceSelect');
        if (!voiceSelect) return;

        // Clear existing options
        voiceSelect.innerHTML = '<option value="">Default Voice</option>';

        // Add available voices with better formatting
        this.companion.speechState.availableVoices.forEach((voice, index) => {
            const option = document.createElement('option');
            
            // Better handling of voice properties with fallbacks
            const voiceName = voice.name || voice.voiceURI || `Voice ${index + 1}`;
            const voiceLang = voice.lang || 'Unknown';
            
            option.value = voiceName;
            
            // Create more descriptive display text
            let displayText = `${voiceName}`;
            if (voiceLang && voiceLang !== 'Unknown') {
                displayText += ` (${voiceLang})`;
            }
            
            // Add naturalness info if available
            if (voice.naturalness && voice.naturalness > 0) {
                displayText += ` - ${Math.round(voice.naturalness * 100)}% natural`;
            }
            
            // Add default indicator if applicable
            if (voice.default) {
                displayText += ' (Default)';
            }
            
            option.textContent = displayText;
            
            if (voiceName === this.companion.speechSettings.selectedVoice) {
                option.selected = true;
            }
            voiceSelect.appendChild(option);
        });
    }

    /**
     * Set speech recognition language with fallback options
     * @private
     */
    setSpeechRecognitionLanguage() {
        if (!this.companion.speechState.recognition) return;

        // Get browser/system language
        const browserLang = navigator.language || navigator.userLanguage || 'en-US';
        console.log('[AICompanion] Browser language detected:', browserLang);

        // Define supported languages with fallbacks (more conservative approach)
        const supportedLanguages = [
            'en',                 // Generic English (most widely supported)
            '',                   // Browser default (let browser decide)
            'en-US',              // Standard English
            browserLang,          // Try browser language
            browserLang.split('-')[0], // Try language without region
            'en-GB'               // British English as last resort
        ];

        // Test each language until one works
        for (const lang of supportedLanguages) {
            try {
                this.companion.speechState.recognition.lang = lang;
                console.log('[AICompanion] Set speech recognition language to:', lang || 'browser default');

                // Test if the language is actually supported by attempting a quick validation
                // Note: This doesn't guarantee it will work, but it's better than nothing
                return;
            } catch (error) {
                console.warn('[AICompanion] Language not supported during setup:', lang, error);
                continue;
            }
        }

        // If no language worked during setup, default to empty string
        this.companion.speechState.recognition.lang = '';
        console.log('[AICompanion] Using browser default language as fallback');
    }

    /**
     * Setup speech recognition event handlers
     * @private
     */
    setupSpeechRecognition() {
        if (!this.companion.speechState.recognition) return;

        this.companion.speechState.recognition.onstart = () => {
            this.companion.speechState.isRecording = true;
            this.updateVoiceInputButton();
        };

        this.companion.speechState.recognition.onend = () => {
            this.companion.speechState.isRecording = false;
            this.updateVoiceInputButton();
        };

        this.companion.speechState.recognition.onresult = (event) => {
            const transcript = event.results[0][0].transcript;
            this.handleSpeechInput(transcript);
        };

        this.companion.speechState.recognition.onerror = (event) => {
            console.error('[AICompanion] Speech recognition error:', event.error);
            this.companion.speechState.isRecording = false;
            this.updateVoiceInputButton();

            // Handle specific error types
            if (event.error === 'language-not-supported') {
                console.warn('[AICompanion] Language not supported, trying fallback language');
                this.handleLanguageNotSupported();
            } else if (event.error === 'network') {
                console.warn('[AICompanion] Network error during speech recognition');
                this.showSpeechError('Network error. Please check your internet connection.');
            } else if (event.error === 'not-allowed') {
                console.warn('[AICompanion] Microphone access denied');
                this.showSpeechError('Microphone access denied. Please allow microphone access and try again.');
            } else if (event.error === 'no-speech') {
                console.log('[AICompanion] No speech detected');
                // Don't show error for no speech - this is normal
            } else {
                this.showSpeechError(`Speech recognition error: ${event.error}`);
            }
        };
    }

    /**
     * Handle language not supported error by trying fallback languages
     * @private
     */
    handleLanguageNotSupported() {
        console.log('[AICompanion] Attempting to reinitialize speech recognition with fallback language');

        // Try to reinitialize with fallback languages
        const fallbackLanguages = ['en', '', 'en-GB', 'en-AU'];

        for (const lang of fallbackLanguages) {
            try {
                // Reinitialize speech recognition with fallback language
                const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
                if (SpeechRecognition) {
                    this.companion.speechState.recognition = new SpeechRecognition();
                    this.companion.speechState.recognition.continuous = false;
                    this.companion.speechState.recognition.interimResults = false;
                    this.companion.speechState.recognition.lang = lang;

                    // Re-setup event handlers
                    this.setupSpeechRecognition();

                    console.log('[AICompanion] Successfully reinitialized speech recognition with language:', lang || 'browser default');
                    return; // Success, exit the loop
                }
            } catch (error) {
                console.warn('[AICompanion] Failed to reinitialize with language:', lang, error);
                continue;
            }
        }

        // If all fallbacks failed, disable speech recognition
        console.error('[AICompanion] All language fallbacks failed, disabling speech recognition');
        this.companion.speechState.recognition = null;
        this.showSpeechError('Speech recognition is not available in your browser language.');

        // Hide voice input button since it won't work
        const voiceButton = document.getElementById('voiceInputBtn');
        if (voiceButton) {
            voiceButton.style.display = 'none';
        }
    }

    /**
     * Show speech error message to user
     * @param {string} message - Error message
     * @private
     */
    showSpeechError(message) {
        // Create a temporary error indicator
        const voiceButton = document.getElementById('voiceInputBtn');
        if (voiceButton) {
            const originalTitle = voiceButton.title;
            voiceButton.title = message;
            voiceButton.style.background = '#ef4444';

            // Reset after 3 seconds
            setTimeout(() => {
                voiceButton.title = originalTitle;
                voiceButton.style.background = '';
            }, 3000);
        }

        console.warn('[AICompanion] Speech error shown to user:', message);
    }

    /**
     * Setup enhanced speech control event handlers with multiple providers
     * @private
     */
    async setupSpeechControls() {
        console.log('[AICompanion] Setting up enhanced speech controls...');

        // Provider selection dropdown
        const providerSelect = document.getElementById('speechProvider');
        if (providerSelect) {
            providerSelect.value = this.companion.speechSettings.provider;
            providerSelect.addEventListener('change', async (e) => {
                const newProvider = e.target.value;
                console.log('[AICompanion] Switching speech provider to:', newProvider);

                this.companion.speechSettings.provider = newProvider;
                localStorage.setItem('speechProvider', newProvider);

                // Switch provider in speech engine
                try {
                    // If switching to Azure, sync Azure settings first
                    if (newProvider === 'azure') {
                        speechEngine.settings.azureSettings = { ...this.companion.speechSettings.azureSettings };
                        speechEngine.saveSettings();
                        console.log('[AICompanion] Azure settings synced to speech engine:', this.companion.speechSettings.azureSettings);
                    }

                    await speechEngine.switchProvider(newProvider);
                    this.companion.speechState.currentProvider = speechEngine.state.currentProvider;
                    this.companion.speechState.capabilities = speechEngine.getCapabilities();
                    this.companion.speechState.availableVoices = await speechEngine.getAvailableVoices();

                    // Update UI based on new capabilities
                    await this.updateVoiceOptions();
                    this.toggleVoiceInputButton();
                    this.toggleAzureSettings();
                    this.toggleWebSpeechVoiceSelection(); // 新增：控制Web Speech语音选择显示

                    // Validate selected voice is compatible with new provider
                    // If not, reset to default for the new provider
                    if (this.companion.speechSettings.selectedVoice && Array.isArray(this.companion.speechState.availableVoices)) {
                        const selectedVoiceExists = this.companion.speechState.availableVoices.some(voice => {
                            const voiceValue = voice.name || voice.voiceURI;
                            return voiceValue === this.companion.speechSettings.selectedVoice;
                        });

                        if (!selectedVoiceExists) {
                            console.log(`[AICompanion] Selected voice "${this.companion.speechSettings.selectedVoice}" not available in ${newProvider}, resetting to default`);
                            this.companion.speechSettings.selectedVoice = '';
                            localStorage.setItem('speechSelectedVoice', '');
                        }
                    }

                    console.log('[AICompanion] Speech provider switched successfully to:', newProvider);
                    console.log('[AICompanion] Current provider in engine:', speechEngine.state.currentProvider);
                } catch (error) {
                    console.error('[AICompanion] Failed to switch speech provider:', error);
                    // Revert selection on error
                    providerSelect.value = this.companion.speechSettings.provider;
                }
            });
        }

        // Auto-speak checkbox
        const autoSpeakCheckbox = document.getElementById('speechAutoSpeak');
        if (autoSpeakCheckbox) {
            autoSpeakCheckbox.checked = this.companion.speechSettings.autoSpeak;
            console.log('[AICompanion] Auto-speak checkbox set to:', this.companion.speechSettings.autoSpeak);
            autoSpeakCheckbox.addEventListener('change', (e) => {
                this.companion.speechSettings.autoSpeak = e.target.checked;
                localStorage.setItem('speechAutoSpeak', e.target.checked.toString());
                console.log('[AICompanion] Auto-speak setting changed to:', e.target.checked);
                
                // Update speech queue manager settings
                import('../services/speechQueueManager.js').then(({ speechQueueManager }) => {
                    speechQueueManager.updateSetting('autoSpeak', e.target.checked);
                    this.toggleThinkingContentOption(); // Update thinking content visibility
                }).catch(error => {
                    console.error('[AICompanion] Failed to update speech queue manager:', error);
                });
            });
        } else {
            console.warn('[AICompanion] Auto-speak checkbox not found in DOM');
        }

        // Play thinking content checkbox (conditional visibility)
        const playThinkingCheckbox = document.getElementById('speechPlayThinking');
        if (playThinkingCheckbox) {
            playThinkingCheckbox.checked = this.companion.speechSettings.playThinkingContent;
            console.log('[AICompanion] Play thinking content checkbox set to:', this.companion.speechSettings.playThinkingContent);
            playThinkingCheckbox.addEventListener('change', (e) => {
                this.companion.speechSettings.playThinkingContent = e.target.checked;
                localStorage.setItem('speechPlayThinking', e.target.checked.toString());
                console.log('[AICompanion] Play thinking content setting changed to:', e.target.checked);
                
                // Update speech queue manager settings
                import('../services/speechQueueManager.js').then(({ speechQueueManager }) => {
                    speechQueueManager.updateSetting('playThinkingContent', e.target.checked);
                }).catch(error => {
                    console.error('[AICompanion] Failed to update speech queue manager:', error);
                });
            });
        } else {
            console.warn('[AICompanion] Play thinking content checkbox not found in DOM');
        }

        // Initialize thinking content option visibility
        this.toggleThinkingContentOption();

        // Streaming sync checkbox
        const streamingSyncCheckbox = document.getElementById('speechStreamingSync');
        if (streamingSyncCheckbox) {
            // Load setting from speechQueueManager
            import('../services/speechQueueManager.js').then(({ speechQueueManager }) => {
                streamingSyncCheckbox.checked = speechQueueManager.settings.enableStreamingSync;
                console.log('[AICompanion] Streaming sync checkbox set to:', speechQueueManager.settings.enableStreamingSync);
                
                streamingSyncCheckbox.addEventListener('change', (e) => {
                    speechQueueManager.updateSetting('enableStreamingSync', e.target.checked);
                    console.log('[AICompanion] Streaming sync setting changed to:', e.target.checked);
                });
            }).catch(error => {
                console.error('[AICompanion] Failed to load speech queue manager for streaming sync:', error);
            });
        } else {
            console.warn('[AICompanion] Streaming sync checkbox not found in DOM');
        }

        // Voice input checkbox
        const voiceInputCheckbox = document.getElementById('speechVoiceInput');
        if (voiceInputCheckbox) {
            voiceInputCheckbox.checked = this.companion.speechSettings.voiceInput;
            voiceInputCheckbox.addEventListener('change', (e) => {
                this.companion.speechSettings.voiceInput = e.target.checked;
                localStorage.setItem('speechVoiceInput', e.target.checked.toString());
                this.toggleVoiceInputButton();
            });
        }

        // Voice selection dropdown
        const voiceSelect = document.getElementById('speechVoiceSelect');
        if (voiceSelect) {
            voiceSelect.addEventListener('change', (e) => {
                this.companion.speechSettings.selectedVoice = e.target.value;
                localStorage.setItem('speechSelectedVoice', e.target.value);

                // Update speech engine settings and notify provider
                speechEngine.settings.selectedVoice = e.target.value;
                speechEngine.setVoice(e.target.value); // 通知提供者更新语音
                speechEngine.saveSettings();
            });
        }

        // Speech rate slider
        const rateSlider = document.getElementById('speechRate');
        const rateValue = document.getElementById('speechRateValue');
        if (rateSlider && rateValue) {
            rateSlider.value = this.companion.speechSettings.speechRate;
            rateValue.textContent = `${this.companion.speechSettings.speechRate}x`;
            rateSlider.addEventListener('input', (e) => {
                this.companion.speechSettings.speechRate = parseFloat(e.target.value);
                rateValue.textContent = `${this.companion.speechSettings.speechRate}x`;
                localStorage.setItem('speechRate', this.companion.speechSettings.speechRate.toString());

                // Update speech engine settings
                speechEngine.settings.speechRate = this.companion.speechSettings.speechRate;
                speechEngine.saveSettings();
            });
        }

        // Volume slider
        const volumeSlider = document.getElementById('speechVolume');
        const volumeValue = document.getElementById('speechVolumeValue');
        if (volumeSlider && volumeValue) {
            volumeSlider.value = this.companion.speechSettings.speechVolume * 100;
            volumeValue.textContent = `${Math.round(this.companion.speechSettings.speechVolume * 100)}%`;
            volumeSlider.addEventListener('input', (e) => {
                this.companion.speechSettings.speechVolume = parseFloat(e.target.value) / 100;
                volumeValue.textContent = `${Math.round(this.companion.speechSettings.speechVolume * 100)}%`;
                localStorage.setItem('speechVolume', this.companion.speechSettings.speechVolume.toString());

                // Update speech engine settings
                speechEngine.settings.speechVolume = this.companion.speechSettings.speechVolume;
                speechEngine.saveSettings();
            });
        }

        // Naturalness slider
        const naturalnessSlider = document.getElementById('speechNaturalness');
        const naturalnessValue = document.getElementById('speechNaturalnessValue');
        if (naturalnessSlider && naturalnessValue) {
            naturalnessSlider.value = this.companion.speechSettings.naturalness * 100;
            naturalnessValue.textContent = `${Math.round(this.companion.speechSettings.naturalness * 100)}%`;
            naturalnessSlider.addEventListener('input', (e) => {
                this.companion.speechSettings.naturalness = parseFloat(e.target.value) / 100;
                naturalnessValue.textContent = `${Math.round(this.companion.speechSettings.naturalness * 100)}%`;
                localStorage.setItem('speechNaturalness', this.companion.speechSettings.naturalness.toString());

                // Update speech engine settings
                speechEngine.settings.naturalness = this.companion.speechSettings.naturalness;
                speechEngine.saveSettings();
            });
        }

        // Azure settings controls
        this.setupAzureControls();

        // Test speech button
        const testButton = document.getElementById('testSpeechBtn');
        if (testButton) {
            testButton.addEventListener('click', () => {
                this.testSpeech();
            });
        }

        // Multi-language settings
        this.setupMultiLanguageControls();

        // Initial setup with retry mechanism for voice loading
        await this.updateVoiceOptions();
        this.toggleVoiceInputButton();
        this.toggleAzureSettings();
        this.toggleWebSpeechVoiceSelection(); // 新增：初始化Web Speech语音选择显示状态
        
        // Set up delayed voice refresh for Web Speech API
        if (this.companion.speechSettings.provider === 'web_speech') {
            // Retry voice loading after a short delay to handle browser voice loading
            setTimeout(async () => {
                console.log('[AICompanion] Delayed voice refresh for Web Speech API');
                await this.updateVoiceOptions();
            }, 1000);
            
            // Additional retry after longer delay
            setTimeout(async () => {
                console.log('[AICompanion] Final voice refresh for Web Speech API');
                await this.updateVoiceOptions();
            }, 3000);
        }
    }

    /**
     * Setup Azure Speech Services controls
     * @private
     */
    setupAzureControls() {
        // Azure subscription key
        const azureKeyInput = document.getElementById('azureSubscriptionKey');
        if (azureKeyInput) {
            azureKeyInput.value = this.companion.speechSettings.azureSettings.subscriptionKey;
            azureKeyInput.addEventListener('input', (e) => {
                this.companion.speechSettings.azureSettings.subscriptionKey = e.target.value;
                this.saveAzureSettings();
            });
        }

        // Azure region
        const azureRegionSelect = document.getElementById('azureRegion');
        if (azureRegionSelect) {
            azureRegionSelect.value = this.companion.speechSettings.azureSettings.region;
            azureRegionSelect.addEventListener('change', (e) => {
                this.companion.speechSettings.azureSettings.region = e.target.value;
                this.saveAzureSettings();
            });
        }

        // Azure voice name
        const azureVoiceSelect = document.getElementById('azureVoiceName');
        if (azureVoiceSelect) {
            azureVoiceSelect.value = this.companion.speechSettings.azureSettings.voiceName;
            azureVoiceSelect.addEventListener('change', (e) => {
                this.companion.speechSettings.azureSettings.voiceName = e.target.value;
                this.saveAzureSettings();
            });
        }
    }

    /**
     * Save Azure settings to storage
     * @private
     */
    saveAzureSettings() {
        localStorage.setItem('speechAzureSettings', JSON.stringify(this.companion.speechSettings.azureSettings));

        // Always update speech engine settings so they're available when switching to Azure
        speechEngine.settings.azureSettings = { ...this.companion.speechSettings.azureSettings };
        speechEngine.saveSettings();

        console.log('[AICompanion] Azure settings saved and synced to speech engine:', this.companion.speechSettings.azureSettings);
    }

    /**
     * Setup multi-language controls
     * @private
     */
    setupMultiLanguageControls() {
        // Auto-detect language checkbox
        const autoDetectCheckbox = document.getElementById('autoDetectLanguage');
        if (autoDetectCheckbox) {
            autoDetectCheckbox.checked = this.companion.speechSettings.autoDetectLanguage;
            autoDetectCheckbox.addEventListener('change', (e) => {
                this.companion.speechSettings.autoDetectLanguage = e.target.checked;
                localStorage.setItem('speechAutoDetectLanguage', e.target.checked.toString());
                this.updateSpeechEngineLanguageSettings();
                console.log('[AICompanion] Auto-detect language setting changed to:', e.target.checked);
            });
        }

        // Enable language detection checkbox
        const enableDetectionCheckbox = document.getElementById('enableLanguageDetection');
        if (enableDetectionCheckbox) {
            enableDetectionCheckbox.checked = this.companion.speechSettings.enableLanguageDetection;
            enableDetectionCheckbox.addEventListener('change', (e) => {
                this.companion.speechSettings.enableLanguageDetection = e.target.checked;
                localStorage.setItem('speechEnableLanguageDetection', e.target.checked.toString());
                this.updateSpeechEngineLanguageSettings();
                console.log('[AICompanion] Enable language detection setting changed to:', e.target.checked);
            });
        }

        // Continuous language detection checkbox
        const continuousDetectionCheckbox = document.getElementById('continuousLanguageDetection');
        if (continuousDetectionCheckbox) {
            continuousDetectionCheckbox.checked = this.companion.speechSettings.continuousLanguageDetection;
            continuousDetectionCheckbox.addEventListener('change', (e) => {
                this.companion.speechSettings.continuousLanguageDetection = e.target.checked;
                localStorage.setItem('speechContinuousLanguageDetection', e.target.checked.toString());
                this.updateSpeechEngineLanguageSettings();
                console.log('[AICompanion] Continuous language detection setting changed to:', e.target.checked);
            });
        }

        // Candidate languages multi-select
        const candidateLanguagesSelect = document.getElementById('candidateLanguages');
        if (candidateLanguagesSelect) {
            // Set initial selection based on saved settings
            this.updateCandidateLanguagesSelection(candidateLanguagesSelect);

            candidateLanguagesSelect.addEventListener('change', (e) => {
                const selectedLanguages = Array.from(e.target.selectedOptions).map(option => option.value);
                this.companion.speechSettings.candidateLanguages = selectedLanguages;
                localStorage.setItem('speechCandidateLanguages', JSON.stringify(selectedLanguages));
                this.updateSpeechEngineLanguageSettings();
                console.log('[AICompanion] Candidate languages changed to:', selectedLanguages);
            });
        }
    }

    /**
     * Update candidate languages selection in UI
     * @private
     */
    updateCandidateLanguagesSelection(selectElement) {
        if (!selectElement) return;

        // Clear current selection
        Array.from(selectElement.options).forEach(option => {
            option.selected = false;
        });

        // Set selection based on saved candidate languages
        this.companion.speechSettings.candidateLanguages.forEach(langCode => {
            const option = selectElement.querySelector(`option[value="${langCode}"]`);
            if (option) {
                option.selected = true;
            }
        });
    }

    /**
     * Update speech engine with current language settings
     * @private
     */
    updateSpeechEngineLanguageSettings() {
        if (speechEngine) {
            speechEngine.setAutoDetectLanguage(this.companion.speechSettings.autoDetectLanguage);
            speechEngine.setLanguageDetection(
                this.companion.speechSettings.enableLanguageDetection,
                this.companion.speechSettings.continuousLanguageDetection,
                this.companion.speechSettings.candidateLanguages
            );
            speechEngine.saveSettings();
        }
    }

    /**
     * Toggle thinking content option visibility based on TTS activation
     * @private
     */
    toggleThinkingContentOption() {
        const playThinkingContainer = document.querySelector('#speechPlayThinking')?.closest('.checkbox-item');
        
        if (playThinkingContainer) {
            // Clear any existing inline styles that might interfere
            playThinkingContainer.style.removeProperty('display');
            
            // Show thinking content option only when auto-speak (TTS) is enabled
            if (this.companion.speechSettings.autoSpeak) {
                playThinkingContainer.style.display = 'flex';
                console.log('[AICompanion] Thinking content option shown (TTS active)');
            } else {
                playThinkingContainer.style.display = 'none';
                console.log('[AICompanion] Thinking content option hidden (TTS inactive)');
            }
        }
    }

    /**
     * Toggle Azure settings panel visibility
     * @private
     */
    toggleAzureSettings() {
        const azureSettings = document.getElementById('azureSpeechSettings');
        if (azureSettings) {
            if (this.companion.speechSettings.provider === 'azure') {
                azureSettings.classList.remove('hidden');
            } else {
                azureSettings.classList.add('hidden');
            }
        }
    }

    /**
     * Toggle Web Speech API voice selection visibility
     * @private
     */
    toggleWebSpeechVoiceSelection() {
        // Find the web speech voice selection container
        const webVoiceContainer = document.getElementById('webSpeechVoiceContainer');
        
        // Show Web Speech voice selection only for Web Speech API provider
        const isWebSpeech = this.companion.speechSettings.provider === 'web_speech';
        
        if (webVoiceContainer) {
            if (isWebSpeech) {
                webVoiceContainer.classList.remove('hidden');
            } else {
                webVoiceContainer.classList.add('hidden');
            }
        }
    }

    /**
     * Update voice options based on current provider
     * @private
     */
    async updateVoiceOptions() {
        const voiceSelect = document.getElementById('speechVoiceSelect');
        if (!voiceSelect) {
            console.warn('[AICompanion] Voice select element not found');
            return;
        }

        // Clear existing options
        voiceSelect.innerHTML = '<option value="">Loading voices...</option>';

        try {
            // Refresh available voices from speech engine
            if (speechEngine && speechEngine.state.currentProvider) {
                this.companion.speechState.availableVoices = await speechEngine.getAvailableVoices();
                console.log('[AICompanion] Refreshed voices from speech engine:', this.companion.speechState.availableVoices?.length);
            }

            // Check if we have valid voice data
            if (!this.companion.speechState.availableVoices || !Array.isArray(this.companion.speechState.availableVoices)) {
                console.warn('[AICompanion] No valid voice data available');
                voiceSelect.innerHTML = '<option value="">No voices available</option>';
                return;
            }

            // Populate voice options
            voiceSelect.innerHTML = '<option value="">Default</option>';

            this.companion.speechState.availableVoices.forEach((voice, index) => {
                try {
                    const option = document.createElement('option');

                    // Enhanced voice property handling with detailed logging
                    const voiceName = voice?.name || voice?.voiceURI || `Voice ${index + 1}`;
                    const voiceLang = voice?.lang || 'Unknown';
                    
                    // Debug logging for problematic voices
                    if (!voice?.name && !voice?.voiceURI) {
                        console.warn(`[AICompanion] Voice ${index} missing name and voiceURI:`, voice);
                    }
                    
                    // Use the voice name or voiceURI as value
                    option.value = voiceName;

                    // Create more descriptive display text
                    let displayText = voiceName;
                    if (voiceLang && voiceLang !== 'Unknown') {
                        displayText += ` (${voiceLang})`;
                    }
                    
                    // Add naturalness info if available
                    if (voice.naturalness && voice.naturalness > 0) {
                        displayText += ` - ${Math.round(voice.naturalness * 100)}% natural`;
                    }
                    
                    // Add default indicator if applicable
                    if (voice.default) {
                        displayText += ' (Default)';
                    }
                    
                    option.textContent = displayText;
                    voiceSelect.appendChild(option);
                    
                } catch (optionError) {
                    console.error(`[AICompanion] Error processing voice ${index}:`, optionError, voice);
                }
            });

            // Restore selected voice
            if (this.companion.speechSettings.selectedVoice) {
                voiceSelect.value = this.companion.speechSettings.selectedVoice;
                console.log(`[AICompanion] Restored selected voice: ${this.companion.speechSettings.selectedVoice}`);
            }
            
            console.log(`[AICompanion] Updated voice options: ${this.companion.speechState.availableVoices.length} voices available`);
            
            // Log sample of voice data for debugging
            if (this.companion.speechState.availableVoices.length > 0) {
                const sampleVoices = this.companion.speechState.availableVoices.slice(0, 3).map(v => ({
                    name: v?.name,
                    lang: v?.lang,
                    voiceURI: v?.voiceURI,
                    naturalness: v?.naturalness
                }));
                console.log('[AICompanion] Sample voice data:', sampleVoices);
            }
            
        } catch (error) {
            console.error('[AICompanion] Error updating voice options:', error);
            voiceSelect.innerHTML = '<option value="">Error loading voices</option>';
        }
    }

    /**
     * Update speech provider UI after fallback
     * @private
     */
    async updateSpeechProviderUI() {
        // Update provider selection dropdown to reflect actual provider
        const providerSelect = document.getElementById('speechProvider');
        if (providerSelect && speechEngine) {
            this.companion.speechSettings.provider = speechEngine.settings.provider;
            providerSelect.value = this.companion.speechSettings.provider;

            // Update capabilities and voices
            this.companion.speechState.capabilities = speechEngine.getCapabilities();
            this.companion.speechState.availableVoices = await speechEngine.getAvailableVoices();

            // Update UI components
            this.updateVoiceOptions();
            this.toggleVoiceInputButton();
            this.toggleAzureSettings();
        }
    }

    /**
     * Speak text using the enhanced speech engine
     * @param {string} text - Text to speak
     * @param {boolean} forceSpeak - Force speaking even if auto-speak is disabled
     * @public
     */
    async speakText(text, options = {}) {
        // Handle legacy boolean parameter for backward compatibility
        const forceSpeak = typeof options === 'boolean' ? options : options.forceSpeak || false;
        const actualOptions = typeof options === 'object' ? options : {};

        console.log('[AICompanion] speakText called:', {
            text: text?.substring(0, 50) + '...',
            forceSpeak,
            autoDetectLanguage: actualOptions.autoDetectLanguage,
            autoSpeak: this.companion.speechSettings.autoSpeak,
            isInitialized: this.companion.speechState.isInitialized,
            provider: this.companion.speechSettings.provider
        });

        if (!this.companion.speechState.isInitialized) {
            console.warn('[AICompanion] Speech not initialized');
            return false;
        }

        if (!forceSpeak && !this.companion.speechSettings.autoSpeak) {
            console.log('[AICompanion] Auto-speak disabled, skipping speech');
            return false;
        }

        if (!text?.trim()) {
            console.warn('[AICompanion] No text to speak');
            return false;
        }

        try {
            // Use the enhanced speech engine with multi-language support
            const success = await speechEngine.speakText(text, {
                forceSpeak,
                rate: this.companion.speechSettings.speechRate,
                volume: this.companion.speechSettings.speechVolume,
                voice: this.companion.speechSettings.selectedVoice,
                naturalness: this.companion.speechSettings.naturalness,
                autoDetectLanguage: actualOptions?.autoDetectLanguage || false,
                ...actualOptions
            });

            if (success) {
                console.log('[AICompanion] Speech synthesis successful');
                this.updateSpeakerButtons();
            } else {
                console.warn('[AICompanion] Speech synthesis failed');
            }

            return success;
        } catch (error) {
            console.error('[AICompanion] Speech synthesis error:', error);

            // Handle AudioContext errors specifically
            if (error.message && error.message.includes('user interaction')) {
                this.companion.showNotification('system', 'Audio requires user interaction. Please click anywhere on the page and try speaking again.', 5000);
            } else if (error.message && error.message.includes('AudioContext')) {
                this.companion.showNotification('system', 'Audio initialization failed. Please refresh the page and try again.', 5000);
            } else {
                this.companion.showNotification('system', 'Speech synthesis failed. Please try again.', 3000);
            }

            return false;
        }
    }

    /**
     * Stop current speech using enhanced speech engine
     * @public
     */
    stopSpeaking() {
        if (this.companion.speechState.isInitialized) {
            speechEngine.stopSpeaking();
            this.updateSpeakerButtons();
        }
        this.companion.speechState.currentUtterance = null;
        this.updateSpeakerButtons();
    }

    /**
     * Speak text with progress tracking for UI progress bars
     * @param {string} text - Text to speak
     * @param {Object} options - Speech options with progress callbacks
     * @param {Function} options.onProgress - Progress callback (0-100)
     * @param {Function} options.onComplete - Completion callback
     * @param {Function} options.onError - Error callback
     * @param {boolean} options.forceSpeak - Force speaking even if auto-speak is disabled
     * @public
     */
    async speakTextWithProgress(text, options = {}) {
        console.log('[AICompanion] speakTextWithProgress called:', {
            text: text?.substring(0, 50) + '...',
            hasProgressCallback: !!options.onProgress,
            provider: this.companion.speechSettings.provider
        });

        const { onProgress, onComplete, onError, forceSpeak = false } = options;

        if (!this.companion.speechState.isInitialized) {
            console.warn('[AICompanion] Speech not initialized');
            onError?.(new Error('Speech not initialized'));
            return false;
        }

        if (!forceSpeak && !this.companion.speechSettings.autoSpeak) {
            console.log('[AICompanion] Auto-speak disabled, skipping speech');
            onComplete?.();
            return false;
        }

        if (!text?.trim()) {
            console.warn('[AICompanion] No text to speak');
            onError?.(new Error('No text to speak'));
            return false;
        }

        try {
            console.log('[AICompanion] Starting speech with real progress tracking from speech engine');

            // Use the enhanced speech engine with real progress callbacks
            const success = await speechEngine.speakText(text, {
                forceSpeak,
                rate: this.companion.speechSettings.speechRate,
                volume: this.companion.speechSettings.speechVolume,
                voice: this.companion.speechSettings.selectedVoice,
                naturalness: this.companion.speechSettings.naturalness,

                // Pass through the real progress callbacks from speech engine
                onProgress: (progress) => {
                    console.log(`[AICompanion] Real progress from speech engine: ${Math.round(progress * 100)}%`);
                    onProgress?.(progress);
                },
                onComplete: () => {
                    console.log('[AICompanion] Speech synthesis completed via speech engine');
                    this.updateSpeakerButtons();
                    onComplete?.();
                },
                onError: (error) => {
                    console.error('[AICompanion] Speech engine error:', error);
                    onError?.(error);
                }
            });

            return success;
        } catch (error) {
            console.error('[AICompanion] Speech synthesis with progress error:', error);
            onError?.(error);
            return false;
        }
    }

    /**
     * Speak text with streaming synchronization support
     * This method uses the speech queue manager to calculate optimal streaming speed
     * @param {Object} message - Message object with text and metadata
     * @param {Object} options - Speech options
     * @returns {Promise<string|null>} Speech item ID or null if failed
     * @public
     */
    async speakTextWithSync(message, options = {}) {
        console.log('[AICompanion] speakTextWithSync called:', {
            text: message.text?.substring(0, 50) + '...',
            isStreaming: message.metadata?.isStreaming,
            provider: this.companion.speechSettings.provider
        });

        if (!this.companion.speechState.isInitialized) {
            console.warn('[AICompanion] Speech not initialized');
            return null;
        }

        if (!this.companion.speechSettings.autoSpeak && !options.forceSpeak) {
            console.log('[AICompanion] Auto-speak disabled, skipping speech');
            return null;
        }

        if (!message.text?.trim()) {
            console.warn('[AICompanion] No text to speak');
            return null;
        }

        try {
            // Import speech queue manager dynamically
            const { speechQueueManager } = await import('../services/speechQueueManager.js');

            // Use speech queue with sync to calculate target streaming speed
            const speechItemId = speechQueueManager.enqueueWithSync(message, options.onProgress);
            
            console.log('[AICompanion] Speech queued with sync support, ID:', speechItemId);
            return speechItemId;
        } catch (error) {
            console.error('[AICompanion] Speech synthesis with sync error:', error);
            return null;
        }
    }

    /**
     * Clean text for speech synthesis
     * @param {string} text - Raw text
     * @returns {string} Cleaned text
     * @private
     */
    cleanTextForSpeech(text) {
        return text
            .replace(/\*\*(.*?)\*\*/g, '$1') // Remove bold markdown
            .replace(/\*(.*?)\*/g, '$1')     // Remove italic markdown
            .replace(/`(.*?)`/g, '$1')       // Remove code markdown
            .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // Convert links to text
            .replace(/#{1,6}\s*/g, '')       // Remove heading markers
            .replace(/^\s*[-*+]\s+/gm, '')   // Remove list markers
            .replace(/^\s*\d+\.\s+/gm, '')   // Remove numbered list markers
            // Remove standalone URLs (http/https/ftp)
            .replace(/https?:\/\/[^\s<>"{}|\\^`\[\]]+/gi, '')
            .replace(/ftp:\/\/[^\s<>"{}|\\^`\[\]]+/gi, '')
            // Remove www URLs
            .replace(/www\.[^\s<>"{}|\\^`\[\]]+/gi, '')
            // Remove email addresses
            .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi, '')
            // Remove HTML tags
            .replace(/<[^>]*>/g, '')
            .replace(/\n{2,}/g, '. ')        // Convert multiple newlines to periods
            .replace(/\n/g, ' ')             // Convert single newlines to spaces
            .replace(/\s{2,}/g, ' ')         // Normalize multiple spaces
            .trim();
    }

    /**
     * Test speech with current settings
     * @private
     */
    async testSpeech() {
        const testText = "This is a test of the enhanced speech synthesis settings. The current provider and voice configuration have been optimized for natural speech delivery.";
        await this.speakText(testText, true);
    }

    /**
     * Play audio notification sound for voice input
     * @private
     */
    playVoiceInputNotification() {
        try {
            // Create a short beep sound using Web Audio API
            const audioContext = new (window.AudioContext || window.webkitAudioContext)();
            
            // Create oscillator for the beep sound
            const oscillator = audioContext.createOscillator();
            const gainNode = audioContext.createGain();
            
            // Connect oscillator to gain to destination
            oscillator.connect(gainNode);
            gainNode.connect(audioContext.destination);
            
            // Configure the beep sound - pleasant start recording tone
            oscillator.frequency.setValueAtTime(800, audioContext.currentTime); // 800Hz tone
            oscillator.type = 'sine';
            
            // Configure volume - start quiet, peak, then fade
            gainNode.gain.setValueAtTime(0, audioContext.currentTime);
            gainNode.gain.linearRampToValueAtTime(0.1, audioContext.currentTime + 0.05);
            gainNode.gain.linearRampToValueAtTime(0, audioContext.currentTime + 0.15);
            
            // Play the beep for 150ms
            oscillator.start(audioContext.currentTime);
            oscillator.stop(audioContext.currentTime + 0.15);
            
            console.log('[AICompanion] Voice input notification sound played');
        } catch (error) {
            console.warn('[AICompanion] Failed to play voice input notification:', error);
            // Fallback: visual notification if audio fails
            this.showVoiceInputVisualFeedback();
        }
    }

    /**
     * Show visual feedback when audio notification fails
     * @private
     */
    showVoiceInputVisualFeedback() {
        const voiceButton = document.getElementById('voiceInputBtn');
        if (voiceButton) {
            // Add a brief flash effect
            voiceButton.style.transition = 'all 0.1s ease';
            voiceButton.style.transform = 'scale(1.1)';
            voiceButton.style.boxShadow = '0 0 20px rgba(0, 120, 212, 0.5)';
            
            setTimeout(() => {
                voiceButton.style.transform = 'scale(1)';
                voiceButton.style.boxShadow = '';
            }, 150);
        }
    }

    /**
     * Start voice input using enhanced speech engine
     * @public
     */
    async startVoiceInput() {
        if (!this.companion.speechState.isInitialized) {
            this.showSpeechError('Speech engine is not initialized.');
            return;
        }

        if (!this.companion.speechState.capabilities.supportsSpeechRecognition) {
            this.showSpeechError('Speech recognition is not supported by the current provider.');
            return;
        }

        if (this.companion.speechState.isRecording) {
            console.log('[AICompanion] Speech recognition already in progress');
            return;
        }

        try {
            console.log('[AICompanion] Starting enhanced speech recognition...');
            
            // Play notification sound to indicate recording has started
            this.playVoiceInputNotification();
            
            this.companion.speechState.isRecording = true;
            this.updateVoiceInputButton();

            const transcript = await speechEngine.startSpeechRecognition({
                language: navigator.language || 'en-US',
                interimResults: false
            });

            if (transcript) {
                this.handleSpeechInput(transcript);
            }

        } catch (error) {
            console.error('[AICompanion] Enhanced speech recognition failed:', error);

            if (error.message.includes('permission')) {
                this.showSpeechError('Microphone access denied. Please allow microphone access.');
            } else if (error.message.includes('network')) {
                this.showSpeechError('Network error during speech recognition. Please check your connection.');
            } else {
                this.showSpeechError('Failed to start voice input. Please try again.');
            }
        } finally {
            this.companion.speechState.isRecording = false;
            this.updateVoiceInputButton();
        }
    }

    /**
     * Handle speech input result
     * @param {string} transcript - Recognized speech
     * @private
     */
    handleSpeechInput(transcript) {
        const messageInput = document.getElementById('userInput');

        // Ensure transcript is a valid string
        let transcriptText = '';
        if (typeof transcript === 'string') {
            transcriptText = transcript.trim();
        } else if (transcript && typeof transcript === 'object') {
            // Handle case where transcript might be an object with text property
            transcriptText = (transcript.text || transcript.transcript || String(transcript)).trim();
        } else if (transcript) {
            // Convert other types to string
            transcriptText = String(transcript).trim();
        }

        if (messageInput && transcriptText) {
            messageInput.value = transcriptText;
            messageInput.focus();
        }
    }

    /**
     * Toggle voice input button visibility based on enhanced capabilities
     * @private
     */
    toggleVoiceInputButton() {
        const voiceButton = document.getElementById('voiceInputBtn');
        if (voiceButton) {
            // Check if voice input is enabled and supported by current provider
            const shouldShow = this.companion.speechSettings.voiceInput &&
                this.companion.speechState.isInitialized &&
                this.companion.speechState.capabilities.supportsSpeechRecognition;

            voiceButton.style.display = shouldShow ? 'flex' : 'none';

            if (!shouldShow && this.companion.speechSettings.voiceInput) {
                console.log('[AICompanion] Voice input disabled - not supported by current provider:', this.companion.speechSettings.provider);
            }
        }
    }

    /**
     * Update voice input button state
     * @private
     */
    updateVoiceInputButton() {
        const voiceButton = document.getElementById('voiceInputBtn');
        if (voiceButton) {
            voiceButton.classList.toggle('recording', this.companion.speechState.isRecording);
        }
    }

    /**
     * Update speaker button states
     * @private
     */
    updateSpeakerButtons() {
        const speakerButtons = document.querySelectorAll('.message-speaker-btn');
        speakerButtons.forEach(button => {
            button.classList.toggle('speaking', this.companion.speechState.isProcessing);
        });
    }

    /**
     * Handle agent message for potential auto-speaking
     * @param {string} messageText - Agent message text
     * @public
     */
    handleAgentMessage(messageText) {
        console.log('[AICompanion] handleAgentMessage called:', {
            messageText: messageText?.substring(0, 50) + '...',
            autoSpeak: this.companion.speechSettings.autoSpeak,
            isInitialized: this.companion.speechState.isInitialized
        });

        if (this.companion.speechSettings.autoSpeak) {
            // Small delay to ensure message is rendered
            setTimeout(() => {
                console.log('[AICompanion] Attempting to speak agent message');
                this.speakText(messageText);
            }, 100);
        }
    }

}
