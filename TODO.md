# TODO

## General Instructions
- You should always analyze the todo item, explain your design and plan of implementation, and wait for my feedback. You should adapt your design with my feedback, and only start your task after my confirmation.
- You should review the code carefully after you resolve the todo item to avoid:
  - Breaking current functions
  - Introducing new issues
- You should ask me to test your new release and wait for my feedback, then check, analyze, explain and improve or fix bugs with my feedback
- Repeat until I confirm the completion of your task, then you can mark item as completed.
- You should always update the documentation when you complete todo items to reflect the latest changes.
- When you're updating the introduction and design documents, you should cross-check the content to make sure it only reflects the latest design and implementation results, and replace/remove outdated content.
- Update the changelog to keep track of all implementation histories - only append to log and don't change existing log content.

## TODO Task Items

### Developer Sample Experience
- [x] Simplify developer onboarding, bilingual quick starts, and source reuse guidance (Batch 30; accepted to proceed to Batch 31)
- [ ] Deliver four real-Agent Standard/GHCP × DL/DtE examples with parameter help and complete-only GHCP/DL (Batch 31; three available paths have real evidence, GHCP/DL remains blocked for the target Agent; awaiting user acceptance)
- [ ] Split the lightweight example into left chat and right Agent configuration panes (Batch 31 feedback; implemented and validated, awaiting user acceptance)
- [ ] Reduce lightweight example typography to 14px main/form text and 13px help (Batch 31 feedback; implemented and browser-verified, awaiting user acceptance)
- [ ] Fix real DirectLine user-echo classification using the actual connection identity (unit/browser and real Standard/DL regression passed; awaiting user acceptance)
- [ ] Add right/left conversation bubbles and real streaming/thought/tool progress styling to the lightweight sample (31 unit tests, 16 browser DOM checks and responsive/real-DL checks passed; awaiting user acceptance)
- [ ] Remove thought card styling and safely render Agent Markdown with first-body auto-collapse (32 unit tests, 31 browser checks and mocked connection/error/responsive checks passed; awaiting user acceptance)
- [ ] Remove visible You/Agent bubble headers and place the thought chevron next to the summary text (35 unit tests and 32 browser DOM checks passed; awaiting user acceptance)
- [ ] Support multi-stream DtE turns, delta/replace thought merging, and dual-mode GHCP DirectLine streaming/non-streaming compatibility (35 unit tests and 79 gateway tests passed; awaiting user acceptance)
- [ ] Fix Classic D2E credit estimation (`informative`/`typing` streaming recognition as 2.0 Cr Generative + client-observable lower-bound UI/modal disclosure; 35 example tests and 81 gateway tests passed)
- [ ] Resolve GHCP/DL availability for the tested Agent (actual App UI exposes iframe + DtE SDK string, not a DL token URL; DL token probe returned 404, so this environment is not verified for GHCP/DL)
- [ ] Decouple optional showcase capabilities and consolidate rendering after the core sample is verified

### User Experience
- [ ] Add home page shortcuts for DirectLine, D2E direct, and local D2E Router streaming tests (implemented; awaiting user acceptance)
- [x] Publish live, replay, source, and evidence-bundle links for Classic/New Agent streaming verification
- [x] Verify the New Agent structured Work panel against a live GitHub Pages conversation
- [x] Re-verify Knowledge Agent (New Copilot) after the turn assembler ordering/deduplication fix
- [x] Add a setting option to turn message icon on/off
- [x] Home page agent cards support drag-and-drop reordering with auto-save
- [x] Allow uploading a blurred background image for the home page via Appearance settings
- [x] Allow customizing home page title and subtitle via Appearance settings
- [x] Side command bar frosted glass effect and auto-hide option
- [x] i18n Phase 1: Language selector in Appearance, en/zh support for home/nav/appearance/cards/overlays, AI Companion language output
- [x] Fix home footer version badge alignment to bottom-right
- [x] Remove home-footer fixed positioning in home layout
- [x] Remove forced relative positioning from has-bg-image home children
- [x] Set home-footer position to absolute
- [x] Sync About page version info, module list, and build date to current state
- [x] Allow to minimize/expand the left conversation panel, move the setting button to the side command bar. Move ai companion button to agent chat window, put on right side of agent name
- [x] Remove markdown format from generated title as it will not show on history conversation button
- [x] Fix the left panel width and don't let it be impacted by chat window size
- [x] Wrap the title in conversation list to let user see full title, this changes also apply for both mobile and desktop layout
- [x] Change the new chat icon to a more easy to understand icon, for example, a chat bubble with a + inside
- [x] Change the ai companion icon as it's not beautiful, list some option icons let me choose
- [x] Move "Show Message Icon" from agent management to appearance and put before user icon setting. If it's not selected, hide the user icon setting section
- [x] Add color theme in setting panel to allow user choose background color theme from various candidates
- [x] Group Appearance settings into typed sections (message/theme/typography/agent/system)
- [x] Update agent type labels to "Copilot Studio Agent (Direct Line)" and "Copilot Studio Agent (Direct-to-Engine)"

### Message Rendering
- [x] Skip the streaming rendering for URL in markdown and directly output the completed URL part
- [x] LaTeX support in markdown rendering
- [x] Hide the typing indicator when currently there is any message rendering
- [x] Improve the typing indicator to make it more natural, the current typing indicator text pattern is too regular and user will soon realize it's fake, I want this indicator can take context of conversation to represent the processing/thinking process behind to reduce user concern on waiting time
- [x] Don't create conversation item if user didn't send anything to agent, currently it creates many meaningless conversation items only containing greeting message from agent
- [x] The message meta should align with the left border of message bubble. If it shows in full width mode, it aligns with the left of message

### AI Companion
- [x] Add consumed token to let user understand how many tokens used in current conversation in AI companion
- [x] Change the icon in AI companion chat window to make it look beautiful, now it's not stylish enough
- [x] Align the available models dropdown box and refresh models button vertically central
- [x] The current model should by default display in the available model dropdown as selected
- [x] Now the first time invoke AI model usually takes long time even never succeeds, and the invoke afterwards will behave normal, it doesn't behave like almost instant response before, check the code to see if there are some modifications to lower the efficiency
- [x] Explain the KPI meaning and mechanism behind "CHANGES", how user can benefit from this KPI
- [x] Improve KPI calculation efficiency
- [x] Add a quick action "Benchmark with general knowledge" that queries the selected model using only general knowledge and compares the output with the agent's contextual response. Rate which answer is better with rationale and improvement suggestions, and apply current quick-action enable/disable rules.
- [x] When I select other AI companion LLM model from the available models dropdown box, the token consumption metrics section should change to relevant data accordingly, and the model name on AI companion header should also change to reflect the change
- [x] In AI companion settings, when clicking Test Connection, show progress state and disable repeated clicks until the test finishes
- [x] You should restrict generated title within 20 words to avoid too long title
- [x] Keep AI companion progress indicator, notifications on a fixed area (just above the quick action area) to leave a clean window for valuable AI companion output (Don't mix the system notification with valuable content together)
- [x] Disable the timeout notification. Only show timeout notification while waiting for response from LLM model and disable it once received content and start processing streaming output
- [x] Add an expand icon button to AI companion panel header to make it expand wider as 50/50 with agent chat panel, this icon button click will restore the default width
- [x] Allow editing registered AI Companion models and add Appearance toggles for user messages and metric information

### Agent Message Speaking
- [x] Speak the message
- [x] Receive audio command and convert to text and send

### Project Organization
- [x] Scan all codebase to make sure legacy icon code has been completely removed and migrated to new unified SVG icon manager solution
- [x] Add KPI icon to SVG library named 'kpi'
- [x] Change the button icon of toggleLLMPanelBtn to 'kpi' and change the name to togglerightpanelbtn
- [x] Clean up test HTML files in project, delete those not necessary and move rest needed to keep to test folder
- [x] Clean markdown files, just keep README and TODO in the root, and move rest to docs folder, keep component-relevant docs in component folder
- [x] Review all documents, make sure they reflect the latest status (except changelog), remove deprecated content, make it well organized, easy to read, simple and clean
- [x] Backfill iteration history docs and align all design docs to current DirectLineService baseline (Batch 3 complete state + Batch 8-12 full planning docs)

## Recently Completed (August 2025)

### ✅ Project Organization & Documentation Cleanup
- **Icon System Unification**: Successfully migrated all legacy icon code to unified SVG icon manager
- **KPI Icon Integration**: Added KPI icon to SVG library and updated button functionality
- **Button Updates**: Changed toggleLLMPanelBtn to togglerightpanelbtn with KPI icon
- **Test File Organization**: Organized 34 test files into structured directories (components/, features/, icons/, ui/)
- **Documentation Restructure**: Moved all documentation to organized docs/ folder structure
- **README Modernization**: Updated main README to reflect current project state and clean architecture
- **Legacy Code Removal**: Cleaned up deprecated files and outdated content

### ✅ Icon System & UI Improvements
- **Unified Icon Management**: Implemented consistent SVG icon system across all components
- **Async Icon Loading**: Added proper fallback mechanisms for icon loading
- **Performance Optimization**: Reduced icon-related code complexity and improved loading times
- **Visual Consistency**: Ensured consistent iconography throughout the application

## Current Status
The project is now well-organized with:
- ✅ Clean file structure with proper documentation organization
- ✅ Unified icon system with consistent styling
- ✅ Structured test suite for better maintainability
- ✅ Updated documentation reflecting current implementation
- ✅ Streamlined codebase with reduced technical debt

## Next Priority
- [x] Local D2E delegated Router with one-click Connect, persistent multi-turn chat history, no-Entra third-party REST/SSE validation page, and real New Agent verification (Batch 26)
- [x] Router admin console at `/admin` — bilingual sign-in, delegated identity management, live log stream, traffic metrics, conversation management, one-click restart, and log/metrics/diagnostics export (Batch 27)
- [x] Router verification page rebuilt as a transport-only copy of the direct-connect page, backed by a loopback-session Activity passthrough, so `export raw` diffing detects any Router change to the D2E data structure (Batch 28)
- [ ] Color theme implementation for enhanced user customization
- [ ] AI companion panel expansion functionality
- [ ] Continue feature development based on user feedback
- [ ] AutoQA: Automated quality assurance testing for agents (personality, test dimensions, exit conditions, per-agent test case persistence)
- [ ] Technical debt cleanup: consolidate metadata styling between legacy (`message-metadata`) and unified (`unified-message-metadata`) selectors
- [x] Upgrade to enhanced Web Speech API with better voice selection and natural speech parameters
- [x] Add local AI models support (Transformers.js with Whisper and SpeechT5)
- [x] Add Azure Speech Services integration as premium option
- [x] Multi-provider speech engine with quality/performance trade-offs
- [x] Real-time streaming speech - Start speaking while text is streaming instead of waiting for completion

### DirectLine
- [x] Agent initialization parameters — In agent settings, allow defining custom init parameters per agent. On new session start, prompt user to fill values via overlay form, then pass to DirectLine startConversation event.
- [x] Print directline response into console so i can know what data returned for better debug.
- [x] Enable Copilot Studio DirectLine streaming opt-in with `deliveryMode: "stream"` and unify DirectLine streaming lifecycle handling via shared helpers + `StreamAssembler`.
- [x] Support adaptive card submission - ✅ **COMPLETED**: Enhanced with modal display and full response handling
    - ✅ **IMPROVED**: White background for optimal readability
    - ✅ **IMPROVED**: MCSChat-style close button matching application design
    - ✅ **IMPROVED**: Full form visibility with proper scrolling for long forms
    - ✅ **IMPROVED**: Common reusable module for entire MCSChat application
    - ✅ **IMPROVED**: Better responsive design and mobile support
    - ✅ **IMPROVED**: Immediate modal close on submit button click
- [ ] Sometimes miss the returned entity when initiate the conversation, to investigate with directline protocal to see if there's some shcema didn't appropriately processed, find out why it's happened.

### File Upload (Batch 16)
- [x] Implement file selection preview UI (file icon, name, size, remove button, drag-and-drop)
- [x] File size validation (4MB DirectLine limit)
- [x] Render attachment cover card in user message bubble
- [x] Add document attachment card renderer (PDF/Word/Excel/PPT with type-specific icons)
- [x] Implement DirectLine REST upload API (multipart/form-data with progress tracking)
- [x] Upload progress bar in file preview area
- [x] Upload state management (button disable/enable, error handling)
- [ ] Verify end-to-end file upload with Copilot Studio Agent
- [ ] Mobile layout adaptation for file preview and progress

### Image Paste & Send (Batch 19)
- [ ] Support paste image from clipboard (Ctrl/Cmd+V) with preview and send
- [ ] Convert pasted image to File object and reuse existing file upload pipeline

### Home Page Enhancement (Batch 20)
- [ ] Change home title to "Copilot Studio Agent Hub"
- [ ] Add description field to agent configuration (new/edit)
- [ ] Display agent description on home page cards
- [ ] Enlarge agent cards to accommodate description and richer stats

### Technical Debt Phase 1 (Batch 18)
- [x] Archive dead modules: CustomChatInterface, EnhancedChatWidget, chat/ui/MessageRenderer
- [x] Clean versionRegistry and aboutSection references
- [x] Remove commented-out import blocks in application.js

### Technical Debt Roadmap (Batch 21-24)
- [ ] Phase 2: Split aiCompanion.js (11.7K LOC) into 5-6 focused modules; extract application.js sub-handlers
- [ ] Phase 3: Merge messageRenderer + unifiedMessageRenderer into single renderer; merge CSS
- [ ] Phase 4: Consolidate storage utils, notification systems, DOM patterns, localStorage key naming, window globals
- [ ] Phase 5: Continue CSS design token migration (388 hardcoded colors); eliminate 32 !important rules

---

## 任务治理与核销准则

### 缺陷现象与根因定位
待办事项在登记与拆解时须明确用户可见问题表象及对应的上游架构或协议根因，避免把症状描述直接当作实现方案。

### 最小根因修复
执行待办项时优先在既有共享连接器、流式归并器与样式令牌层做减法收敛，完成真实环境或单元验证后再勾选核销。

### 防复发护栏沉淀
所有待办条目统一使用标准 Markdown 任务列表语法（`- [ ]` / `- [x]`）与简明单句结论，配合自动化测试与文档表达质量门禁防止段落粘连或套话回潮。

