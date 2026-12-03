// Public entry for Unified Chat Component
// Registers <unified-chat> and re-exports core utilities

import { UnifiedChat } from './ui/UnifiedChat.js';
import { MessageRenderer, markdownSnapshot } from './ui/MessageRenderer.js';
import { EventBus } from './core/EventBus.js';
import { MessageQueue } from './core/MessageQueue.js';
import { StateManager } from './core/StateManager.js';
import { BaseAdapter } from './adapters/BaseAdapter.js';

export {
  UnifiedChat,
  MessageRenderer,
  markdownSnapshot,
  EventBus,
  MessageQueue,
  StateManager,
  BaseAdapter,
};

export function registerUnifiedChat(registry = globalThis.customElements) {
  if (registry && typeof registry.get === 'function' && typeof registry.define === 'function') {
    if (!registry.get('unified-chat')) {
      registry.define('unified-chat', UnifiedChat);
    }
  }
  return UnifiedChat;
}

registerUnifiedChat();
