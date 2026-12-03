export const profiles = Object.freeze({
    'standard-dl': Object.freeze({
        title: 'Standard harness / DirectLine',
        harness: 'standard', transport: 'dl', enableStreaming: true,
        note: 'Connect your Standard Agent over DirectLine. Streaming is requested; actual incremental delivery depends on the Agent and channel.',
    }),
    'standard-dte': Object.freeze({
        title: 'Standard harness / Direct-to-Engine',
        harness: 'standard', transport: 'dte', enableStreaming: true,
        note: 'Live uses delegated Entra sign-in and the existing dataverse-backed route.',
    }),
    'ghcp-dl': Object.freeze({
        title: 'GHCP harness / DirectLine',
        harness: 'ghcp', transport: 'dl', enableStreaming: true,
        note: 'Connect your GHCP Agent over DirectLine. Requests streaming and handles both incremental streaming (when the feature flag is enabled) and complete one-shot replies.',
    }),
    'ghcp-dte': Object.freeze({
        title: 'GHCP harness / Direct-to-Engine',
        harness: 'ghcp', transport: 'dte', enableStreaming: true,
        runtimeFamily: 'agentic3p',
        note: 'Experimental live integration: delegated Entra sign-in with the repository’s agenticruntime/3p route. Not a production-support guarantee.',
    }),
});

export function getProfile(id) {
    if (!Object.hasOwn(profiles, id)) throw new Error(`Unknown example: ${id}`);
    return profiles[id];
}

export function validateLiveConfig(profile, values) {
    if (profile.transport === 'dl') {
        const credentialSource = values.credentialSource;
        if (!['tokenEndpoint', 'token', 'secret'].includes(credentialSource)) {
            throw new Error('Choose a DirectLine credential source.');
        }
        const field = credentialSource === 'tokenEndpoint' ? 'tokenEndpoint' : 'credential';
        if (typeof values[field] !== 'string' || !values[field].trim()) {
            throw new Error(credentialSource === 'tokenEndpoint'
                ? 'Enter your Agent channel token endpoint URL.'
                : `Enter your DirectLine ${credentialSource}.`);
        }
        const value = values[field].trim();
        if (credentialSource === 'tokenEndpoint') {
            let url;
            try { url = new URL(value); }
            catch { throw new Error('The token endpoint must be an absolute HTTP(S) URL.'); }
            const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
            if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) || url.username || url.password) {
                throw new Error('Use HTTPS for the token endpoint (HTTP is allowed only on localhost), without URL credentials.');
            }
        }
        return { credentialSource, [field]: value };
    }
    const fields = ['appClientId', 'tenantId', 'environmentId', 'schemaName'];
    const config = {};
    for (const field of fields) {
        if (typeof values[field] !== 'string' || !values[field].trim()) {
            throw new Error(`Enter ${field} before connecting.`);
        }
        config[field] = values[field].trim();
    }
    if (profile.runtimeFamily) config.runtimeFamily = profile.runtimeFamily;
    return config;
}
