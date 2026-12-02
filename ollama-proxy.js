// Loopback-confined CORS proxy for local Ollama development
const http = require('http');
const path = require('path');
const { applyLocalCorsHeaders } = require('./chat-server.js');

const BIND_HOST = '127.0.0.1';
const OLLAMA_HOST = '127.0.0.1';
const OLLAMA_PORT = 11434;
const PROXY_PORT = 3001;

const ALLOWED_METHODS = new Set(['GET', 'POST', 'DELETE', 'HEAD', 'OPTIONS']);

function createOllamaProxy(options = {}) {
    const ollamaHost = options.ollamaHost || OLLAMA_HOST;
    const ollamaPort = Number(options.ollamaPort ?? OLLAMA_PORT);

    return http.createServer((req, res) => {
        if (!applyLocalCorsHeaders(req, res, 'GET, POST, DELETE, HEAD, OPTIONS')) {
            res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: 'Cross-origin access denied' }));
            return;
        }

        if (!ALLOWED_METHODS.has(req.method || '')) {
            res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: 'Method not allowed' }));
            return;
        }

        if (req.method === 'OPTIONS') {
            res.writeHead(204);
            res.end();
            return;
        }

        let parsedUrl;
        try {
            parsedUrl = new URL(req.url || '/', `http://${BIND_HOST}:${PROXY_PORT}`);
        } catch (err) {
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: 'Malformed request URL' }));
            return;
        }

        if (!parsedUrl.pathname.startsWith('/api/')) {
            res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: 'Only /api/* Ollama endpoints are proxied' }));
            return;
        }

        const cleanHeaders = {};
        Object.keys(req.headers).forEach((key) => {
            const lowerKey = key.toLowerCase();
            if (
                lowerKey !== 'host' &&
                lowerKey !== 'origin' &&
                lowerKey !== 'referer' &&
                lowerKey !== 'user-agent' &&
                lowerKey !== 'sec-fetch-site' &&
                lowerKey !== 'sec-fetch-mode' &&
                lowerKey !== 'sec-fetch-dest'
            ) {
                cleanHeaders[key] = req.headers[key];
            }
        });

        if (req.method === 'POST' && !cleanHeaders['content-type']) {
            cleanHeaders['content-type'] = 'application/json';
        }

        const forwardPath = `${parsedUrl.pathname}${parsedUrl.search}`;
        const proxyReq = http.request(
            {
                hostname: ollamaHost,
                port: ollamaPort,
                path: forwardPath,
                method: req.method,
                headers: cleanHeaders
            },
            (proxyRes) => {
                Object.keys(proxyRes.headers).forEach((key) => {
                    const lowerKey = key.toLowerCase();
                    if (!lowerKey.startsWith('access-control-') && lowerKey !== 'vary') {
                        res.setHeader(key, proxyRes.headers[key]);
                    }
                });
                res.writeHead(proxyRes.statusCode || 502);
                proxyRes.pipe(res);
            }
        );

        proxyReq.on('error', (err) => {
            res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(
                JSON.stringify({
                    error: 'Proxy Error',
                    message: err.message,
                    details: 'Failed to connect to local Ollama server'
                })
            );
        });

        req.pipe(proxyReq);
    });
}

function startOllamaProxy(options = {}) {
    const port = Number(options.port ?? process.env.OLLAMA_PROXY_PORT ?? PROXY_PORT);
    const host = String(options.host ?? BIND_HOST);
    const server = createOllamaProxy(options);

    server.listen(port, host, () => {
        console.log(`Ollama CORS proxy running on http://${host}:${port}`);
        console.log(`Forwarding /api/* requests to http://${OLLAMA_HOST}:${OLLAMA_PORT}`);
    });

    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            console.error(`Port ${port} is already in use. Try a different port.`);
        } else {
            console.error('Server error:', err);
        }
    });

    return server;
}

if (require.main === module || (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename))) {
    startOllamaProxy();
}

module.exports = {
    BIND_HOST,
    OLLAMA_HOST,
    OLLAMA_PORT,
    PROXY_PORT,
    createOllamaProxy,
    startOllamaProxy
};
