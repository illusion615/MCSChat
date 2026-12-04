/**
 * DirectLine Service Component - Entry Point
 * 
 * UI-independent DirectLine communication component with
 * unified MessageEntry model and built-in message queue.
 * 
 * @version 1.0.0
 */

export { DirectLineService, directLineService, EventEmitter, MessageEntry } from './DirectLineService.js';
export { DirectEngineConnector, directEngineConnector } from './DirectEngineConnector.js';
export { LocalRouterConnector, localRouterConnector } from './LocalRouterConnector.js';
