import { validateLiveConfig } from './profiles.js';

function loadLibrary(src, globalName, signal) {
    if (signal.aborted) return Promise.reject(signal.reason);
    if (window[globalName]) return Promise.resolve();
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        const cleanup = () => {
            signal.removeEventListener('abort', cancel);
            script.onload = script.onerror = null;
        };
        const cancel = () => {
            cleanup();
            script.remove();
            reject(signal.reason);
        };
        script.src = src;
        script.onload = () => {
            cleanup();
            if (window[globalName]) resolve();
            else reject(new Error(`${globalName} did not initialize.`));
        };
        script.onerror = () => {
            cleanup();
            script.remove();
            reject(new Error(`Could not load ${globalName}. Check CDN access.`));
        };
        signal.addEventListener('abort', cancel, { once: true });
        document.head.append(script);
    });
}

export async function connectLive(profile, values, onEvent, signal) {
    const config = validateLiveConfig(profile, values);
    const isDirectLine = profile.transport === 'dl';
    let credential = config.credential;
    if (isDirectLine && config.credentialSource === 'tokenEndpoint') {
        const response = await fetch(config.tokenEndpoint, { signal, credentials: 'omit' });
        if (!response.ok) throw new Error(`Token endpoint returned HTTP ${response.status}. Check the URL and channel access policy.`);
        let result;
        try { result = await response.json(); }
        catch (error) {
            if (error instanceof SyntaxError) throw new Error('The token endpoint did not return valid JSON.');
            throw error;
        }
        if (typeof result?.token !== 'string' || !result.token.trim()) {
            throw new Error('The token endpoint response must contain a non-empty token string.');
        }
        credential = result.token.trim();
    }
    await loadLibrary(
        isDirectLine
            ? 'https://unpkg.com/botframework-directlinejs@0.15.8/dist/directline.js'
            : 'https://cdn.jsdelivr.net/npm/@azure/msal-browser@3.28.0/lib/msal-browser.min.js',
        isDirectLine ? 'DirectLine' : 'msal', signal
    );
    const module = isDirectLine
        ? await import('../../src/components/directline/DirectLineService.js')
        : await import('../../src/components/directline/DirectEngineConnector.js');
    if (signal.aborted) throw signal.reason;
    const connector = isDirectLine
        ? new module.DirectLineService({
            credentialType: config.credentialSource === 'secret' ? 'secret' : 'token',
            enableStreaming: profile.enableStreaming,
        })
        : new module.DirectEngineConnector();
    const subscriptions = [];
    let closed = false;
    let rejectConnection;
    const listen = (name, handler) => {
        connector.on(name, handler);
        subscriptions.push([name, handler]);
    };
    const close = () => {
        if (closed) return;
        closed = true;
        signal.removeEventListener('abort', cancel);
        for (const [name, handler] of subscriptions) connector.off(name, handler);
        connector.disconnect();
    };
    const cancel = () => {
        rejectConnection?.(signal.reason);
        close();
    };
    signal.addEventListener('abort', cancel, { once: true });
    let timer;
    try {
        await new Promise((resolve, reject) => {
            rejectConnection = reject;
            timer = setTimeout(() => reject(new Error('Connection timed out. Check Agent and authentication configuration.')), 25_000);
            listen('connected', resolve);
            listen('error', error => {
                if (rejectConnection) rejectConnection(error);
                else onEvent('error', error);
            });
            for (const name of ['message', 'messageChunk', 'streamCancelled', 'typing', 'informative', 'reasoning', 'toolCall', 'greetingTimeout']) {
                listen(name, value => onEvent(name, value));
            }
            listen('statusChange', () => {
                if (connector.getStatus() === 'disconnected') {
                    const error = new Error('Transport disconnected. Connect again before sending.');
                    if (rejectConnection) rejectConnection(error);
                    else onEvent('error', error);
                }
            });
            connector.connect(isDirectLine ? credential : config).then(accepted => {
                if (!accepted) reject(new Error('Connection was rejected. Check the configuration.'));
            }, reject);
        });
        rejectConnection = null;
        if (signal.aborted) throw signal.reason;
        return { send: text => connector.sendMessage(text), close };
    } catch (error) {
        close();
        throw error;
    } finally {
        clearTimeout(timer);
    }
}
