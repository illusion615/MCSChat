import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
    DEFAULT_HOST,
    isAllowedLocalOrigin,
    isPrivateOrReservedIp,
    isBlockedHostname,
    resolvePublicTarget,
    fetchPublicPage,
    resolveSafeStaticPath,
    createChatServer,
    startChatServer,
} = require('../../chat-server.js');
const {
    BIND_HOST,
    createOllamaProxy,
    startOllamaProxy,
} = require('../../ollama-proxy.js');

function rawHttpRequest({ port, method = 'GET', rawPath = '/', headers = {}, body = null }) {
    return new Promise((resolve, reject) => {
        const req = http.request(
            {
                hostname: '127.0.0.1',
                port,
                method,
                path: rawPath,
                headers,
            },
            (res) => {
                const chunks = [];
                res.on('data', (chunk) => chunks.push(chunk));
                res.on('end', () => {
                    resolve({
                        statusCode: res.statusCode,
                        headers: res.headers,
                        body: Buffer.concat(chunks).toString('utf8'),
                    });
                });
            }
        );
        req.on('error', reject);
        if (body) req.write(body);
        req.end();
    });
}

async function closeServer(server) {
    if (!server.listening) return;
    server.close();
    await once(server, 'close');
}

test('startChatServer and startOllamaProxy bind strictly to 127.0.0.1 loopback by default', async () => {
    assert.equal(DEFAULT_HOST, '127.0.0.1');
    assert.equal(BIND_HOST, '127.0.0.1');

    const chatSrv = startChatServer({ port: 0 });
    await once(chatSrv, 'listening');
    try {
        assert.equal(chatSrv.address().address, '127.0.0.1');
    } finally {
        await closeServer(chatSrv);
    }

    const ollamaSrv = startOllamaProxy({ port: 0 });
    await once(ollamaSrv, 'listening');
    try {
        assert.equal(ollamaSrv.address().address, '127.0.0.1');
    } finally {
        await closeServer(ollamaSrv);
    }
});

test('static server serves index/assets inside rootDir and blocks path traversal, dotfiles, and escaping symlinks', async () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mcschat-static-root-'));
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcschat-outside-'));

    fs.writeFileSync(path.join(tempRoot, 'index.html'), '<h1>MCSChat Test</h1>');
    fs.mkdirSync(path.join(tempRoot, 'assets'));
    fs.writeFileSync(path.join(tempRoot, 'assets', 'app.js'), 'console.log("ok");');
    fs.writeFileSync(path.join(tempRoot, '.env.local'), 'SECRET=topsecret');
    fs.mkdirSync(path.join(tempRoot, '.git'));
    fs.writeFileSync(path.join(tempRoot, '.git', 'config'), '[core]');

    const outsideSecret = path.join(outsideDir, 'secret.txt');
    fs.writeFileSync(outsideSecret, 'OUTSIDE_SECRET');
    fs.symlinkSync(outsideSecret, path.join(tempRoot, 'leak-link.txt'));

    const server = createChatServer({ rootDir: tempRoot });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const port = server.address().port;

    try {
        const rootResp = await rawHttpRequest({ port, rawPath: '/' });
        assert.equal(rootResp.statusCode, 200);
        assert.match(rootResp.body, /MCSChat Test/);

        const assetResp = await rawHttpRequest({ port, rawPath: '/assets/app.js' });
        assert.equal(assetResp.statusCode, 200);
        assert.match(assetResp.body, /console\.log/);

        // Raw parent directory traversal
        for (const attackPath of [
            '/../secret.txt',
            '/../../etc/passwd',
            '/%2e%2e/secret.txt',
            '/%2e%2e%2f%2e%2e%2fetc/passwd',
            '/assets/../../secret.txt',
            '/assets%5c..%5c..%5csecret.txt',
            '/.env.local',
            '/.git/config',
            '/leak-link.txt',
        ]) {
            const resp = await rawHttpRequest({ port, rawPath: attackPath });
            assert.equal(resp.statusCode, 403, `Expected 403 for ${attackPath}, got ${resp.statusCode}`);
            assert.equal(resp.body.includes('OUTSIDE_SECRET'), false);
            assert.equal(resp.body.includes('topsecret'), false);
        }

        const missing = await rawHttpRequest({ port, rawPath: '/assets/nonexistent.js' });
        assert.equal(missing.statusCode, 404);

        // Unit check on resolveSafeStaticPath directly
        assert.equal(resolveSafeStaticPath('/../etc/passwd', tempRoot).error, 'FORBIDDEN');
        assert.equal(resolveSafeStaticPath('/%E0%A4%A', tempRoot).error, 'BAD_REQUEST');
    } finally {
        await closeServer(server);
        fs.rmSync(tempRoot, { recursive: true, force: true });
        fs.rmSync(outsideDir, { recursive: true, force: true });
    }
});

test('SSRF target validator blocks loopback, RFC1918, link-local metadata, IPv6 private/mapped, and DNS rebinding', async () => {
    for (const blockedIp of [
        '127.0.0.1',
        '127.0.1.1',
        '0.0.0.0',
        '10.0.0.5',
        '172.16.0.1',
        '172.31.255.254',
        '192.168.1.10',
        '169.254.169.254',
        '100.64.0.1',
        '::1',
        '::',
        'fe80::1',
        'fc00::1',
        'fd12:3456:789a::1',
        '::ffff:127.0.0.1',
        '::ffff:169.254.169.254',
        '::ffff:7f00:1',
    ]) {
        assert.equal(isPrivateOrReservedIp(blockedIp), true, `${blockedIp} must be classified as private/reserved`);
    }

    assert.equal(isPrivateOrReservedIp('93.184.216.34'), false);
    assert.equal(isPrivateOrReservedIp('2606:2800:220:1:248:1893:25c8:1946'), false);

    assert.equal(isBlockedHostname('localhost'), true);
    assert.equal(isBlockedHostname('api.localhost'), true);
    assert.equal(isBlockedHostname('printer.local'), true);
    assert.equal(isBlockedHostname('metadata.google.internal'), true);
    assert.equal(isBlockedHostname('example.com'), false);

    // Direct private URLs fail with 403
    for (const badUrl of [
        'http://localhost:8090/admin',
        'http://127.0.0.1:11434/api/tags',
        'http://169.254.169.254/latest/meta-data/',
        'http://192.168.1.1/',
        'http://[::1]:8080/',
    ]) {
        await assert.rejects(
            () => resolvePublicTarget(badUrl),
            (err) => err.statusCode === 403
        );
    }

    // Hostname resolving to an internal IP via DNS is blocked
    const rebindLookup = async () => [{ address: '10.24.0.8', family: 4 }];
    await assert.rejects(
        () => resolvePublicTarget('https://rebind.attacker.example/page', rebindLookup),
        (err) => err.statusCode === 403
    );

    // Non-http protocols and embedded credentials fail with 400
    await assert.rejects(
        () => resolvePublicTarget('file:///etc/passwd'),
        (err) => err.statusCode === 400
    );
    await assert.rejects(
        () => resolvePublicTarget('https://user:pass@example.com/'),
        (err) => err.statusCode === 400
    );
});

test('/api/proxy and /api/health enforce local-only CORS and block SSRF / internal redirects', async () => {
    const server = createChatServer({
        lookupFn: async (host) => {
            if (host === 'rebind-internal.example') {
                return [{ address: '192.168.0.50', family: 4 }];
            }
            return [{ address: '93.184.216.34', family: 4 }];
        },
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const port = server.address().port;

    try {
        // Allowed local origin receives matching Access-Control-Allow-Origin (never wildcard '*')
        const localHealth = await rawHttpRequest({
            port,
            rawPath: '/api/health',
            headers: { Origin: 'http://localhost:5000' },
        });
        assert.equal(localHealth.statusCode, 200);
        assert.equal(localHealth.headers['access-control-allow-origin'], 'http://localhost:5000');

        // Untrusted remote website origin is denied with 403 and no ACAO header
        const evilHealth = await rawHttpRequest({
            port,
            rawPath: '/api/health',
            headers: { Origin: 'https://evil.example.com' },
        });
        assert.equal(evilHealth.statusCode, 403);
        assert.equal(evilHealth.headers['access-control-allow-origin'], undefined);

        const evilProxy = await rawHttpRequest({
            port,
            rawPath: '/api/proxy?url=' + encodeURIComponent('https://example.com'),
            headers: { Origin: 'https://evil.example.com' },
        });
        assert.equal(evilProxy.statusCode, 403);
        assert.equal(evilProxy.headers['access-control-allow-origin'], undefined);

        // Local caller attempting to probe internal network via /api/proxy is denied with 403
        for (const target of [
            'http://127.0.0.1:8090/admin',
            'http://localhost:11434/api/tags',
            'http://169.254.169.254/latest/meta-data/',
            'http://rebind-internal.example/secret',
        ]) {
            const resp = await rawHttpRequest({
                port,
                rawPath: `/api/proxy?url=${encodeURIComponent(target)}`,
                headers: { Origin: 'http://127.0.0.1:8080' },
            });
            assert.equal(resp.statusCode, 403, `Expected 403 for SSRF target ${target}`);
        }
    } finally {
        await closeServer(server);
    }
});

test('fetchPublicPage blocks 302 redirect hops attempting to pivot to internal/loopback endpoints', async () => {
    const fakeHttpClient = {
        request(_opts, cb) {
            const fakeRes = new (require('node:events').EventEmitter)();
            fakeRes.statusCode = 302;
            fakeRes.headers = { location: 'http://169.254.169.254/latest/meta-data/' };
            fakeRes.resume = () => {};
            const req = new (require('node:events').EventEmitter)();
            req.destroy = () => {};
            req.end = () => {
                process.nextTick(() => cb(fakeRes));
            };
            return req;
        },
    };

    await assert.rejects(
        () =>
            fetchPublicPage('http://example.com/start', {
                lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
                httpClients: { 'http:': fakeHttpClient },
            }),
        (err) => err.statusCode === 403
    );
});

test('Ollama proxy restricts CORS to loopback origins and confines forwarding to /api/* paths', async () => {
    const fakeOllama = http.createServer((req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, path: req.url }));
    });
    fakeOllama.listen(0, '127.0.0.1');
    await once(fakeOllama, 'listening');
    const ollamaPort = fakeOllama.address().port;

    const proxy = createOllamaProxy({ ollamaHost: '127.0.0.1', ollamaPort });
    proxy.listen(0, '127.0.0.1');
    await once(proxy, 'listening');
    const proxyPort = proxy.address().port;

    try {
        assert.equal(isAllowedLocalOrigin('http://localhost:8080'), true);
        assert.equal(isAllowedLocalOrigin('http://127.0.0.1:5000'), true);
        assert.equal(isAllowedLocalOrigin('https://malicious.site'), false);

        // Local origin forwarding /api/tags succeeds without wildcard '*'
        const allowed = await rawHttpRequest({
            port: proxyPort,
            rawPath: '/api/tags',
            headers: { Origin: 'http://localhost:8080' },
        });
        assert.equal(allowed.statusCode, 200);
        assert.equal(allowed.headers['access-control-allow-origin'], 'http://localhost:8080');
        assert.deepEqual(JSON.parse(allowed.body), { ok: true, path: '/api/tags' });

        // Foreign browser origin is blocked
        const foreign = await rawHttpRequest({
            port: proxyPort,
            rawPath: '/api/tags',
            headers: { Origin: 'https://attacker.example' },
        });
        assert.equal(foreign.statusCode, 403);
        assert.equal(foreign.headers['access-control-allow-origin'], undefined);

        // Non-/api path is blocked
        const nonApi = await rawHttpRequest({
            port: proxyPort,
            rawPath: '/admin/shutdown',
            headers: { Origin: 'http://localhost:8080' },
        });
        assert.equal(nonApi.statusCode, 403);
    } finally {
        await closeServer(proxy);
        await closeServer(fakeOllama);
    }
});
