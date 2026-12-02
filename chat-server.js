// Local development HTTP server for the MCSChat app
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const dns = require('dns');
const net = require('net');

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 8080;
const MAX_PROXY_REDIRECTS = 3;
const MAX_PROXY_BODY_BYTES = 2 * 1024 * 1024; // 2 MB

const STATIC_ROOT = fs.realpathSync(path.resolve(__dirname));

const BLOCKED_DOT_PREFIXES = ['.git', '.env', '.delivery-board', '.pi', '.vscode', '.github', '.copilot-azure'];

const MIME_TYPES = Object.freeze({
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf'
});

/**
 * Validate whether a browser Origin header comes from a local loopback page.
 * Allows http(s)://localhost[:port], http(s)://127.0.0.1[:port], and http(s)://[::1][:port].
 */
function isAllowedLocalOrigin(origin) {
    if (typeof origin !== 'string' || !origin.trim()) return false;
    try {
        const parsed = new URL(origin);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
        const host = parsed.hostname.toLowerCase();
        return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
    } catch (err) {
        return false;
    }
}

/**
 * Shared single-source loopback CORS guard used by local dev servers and proxies.
 * Non-local browser origins receive no Access-Control-Allow-Origin header and return false.
 */
function applyLocalCorsHeaders(req, res, methods = 'GET, OPTIONS') {
    const origin = req.headers.origin;
    res.setHeader('Vary', 'Origin');
    if (!origin) return true;
    if (!isAllowedLocalOrigin(origin)) return false;
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', methods);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    res.setHeader('Access-Control-Max-Age', '86400');
    return true;
}

function sendJson(res, statusCode, payload) {
    res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(payload));
}

/**
 * Check whether an IPv4 or IPv6 literal belongs to loopback, private, link-local,
 * carrier-grade NAT, cloud metadata, multicast, or unspecified address space.
 */
function isPrivateOrReservedIp(ip) {
    if (typeof ip !== 'string' || !ip) return true;
    const trimmed = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
    const family = net.isIP(trimmed);
    if (family === 4) {
        const parts = trimmed.split('.').map(Number);
        if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
            return true;
        }
        const [a, b, c] = parts;
        if (a === 0) return true; // 0.0.0.0/8 "this" network
        if (a === 10) return true; // 10.0.0.0/8 RFC1918
        if (a === 127) return true; // 127.0.0.0/8 loopback
        if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
        if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
        if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
        if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
        if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF / TEST-NET-1
        if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmark
        if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
        if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
        if (a >= 224) return true; // multicast & reserved (224.0.0.0/4, 240.0.0.0/4)
        return false;
    }

    if (family === 6) {
        if (trimmed === '::' || trimmed === '::1') return true;
        if (trimmed.startsWith('::ffff:')) {
            const v4Part = trimmed.slice('::ffff:'.length);
            if (net.isIP(v4Part) === 4) return isPrivateOrReservedIp(v4Part);
            const groups = v4Part.split(':');
            if (groups.length === 2) {
                const hi = parseInt(groups[0], 16);
                const lo = parseInt(groups[1], 16);
                if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
                    const reconstructed = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
                    return isPrivateOrReservedIp(reconstructed);
                }
            }
            return true;
        }
        const firstGroup = parseInt(trimmed.split(':')[0] || '0', 16);
        if (Number.isNaN(firstGroup)) return true;
        if ((firstGroup & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
        if ((firstGroup & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
        if ((firstGroup & 0xff00) === 0xff00) return true; // ff00::/8 multicast
        if (trimmed.startsWith('2001:db8:')) return true; // documentation range
        if (trimmed.startsWith('64:ff9b:1:')) return true; // local-use NAT64
        return false;
    }

    return true;
}

function isBlockedHostname(hostname) {
    const lower = String(hostname || '').trim().toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
    if (!lower) return true;
    if (
        lower === 'localhost' ||
        lower.endsWith('.localhost') ||
        lower.endsWith('.local') ||
        lower.endsWith('.internal') ||
        lower.endsWith('.home.arpa') ||
        lower === 'metadata.google.internal'
    ) {
        return true;
    }
    if (net.isIP(lower)) {
        return isPrivateOrReservedIp(lower);
    }
    return false;
}

/**
 * Resolve and validate a target URL so that only public HTTP(S) destinations are
 * reachable, returning the pinned public IP address to prevent DNS rebinding.
 */
async function resolvePublicTarget(rawUrl, lookupFn = dns.promises.lookup) {
    let parsed;
    try {
        parsed = new URL(rawUrl);
    } catch (err) {
        const error = new Error('Invalid URL');
        error.statusCode = 400;
        throw error;
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        const error = new Error('Only http/https URLs are allowed');
        error.statusCode = 400;
        throw error;
    }

    if (parsed.username || parsed.password) {
        const error = new Error('URLs with embedded credentials are not allowed');
        error.statusCode = 400;
        throw error;
    }

    const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
    if (isBlockedHostname(hostname)) {
        const error = new Error('Private, loopback, and internal network targets are forbidden');
        error.statusCode = 403;
        throw error;
    }

    if (net.isIP(hostname)) {
        return { parsed, address: hostname, family: net.isIP(hostname) };
    }

    let records;
    try {
        records = await lookupFn(hostname, { all: true, verbatim: true });
    } catch (err) {
        const error = new Error(`Unable to resolve target host: ${err.code || err.message}`);
        error.statusCode = 502;
        throw error;
    }

    if (!Array.isArray(records) || records.length === 0) {
        const error = new Error('Target host returned no DNS records');
        error.statusCode = 502;
        throw error;
    }

    for (const record of records) {
        if (isPrivateOrReservedIp(record.address)) {
            const error = new Error('Private, loopback, and internal network targets are forbidden');
            error.statusCode = 403;
            throw error;
        }
    }

    return { parsed, address: records[0].address, family: records[0].family };
}

/**
 * Fetch a public URL while pinning the verified DNS resolution and validating every
 * redirect hop against SSRF rules.
 */
async function fetchPublicPage(targetUrl, options = {}) {
    const lookupFn = options.lookupFn || dns.promises.lookup;
    const maxRedirects = options.maxRedirects ?? MAX_PROXY_REDIRECTS;
    let currentUrl = targetUrl;

    for (let hop = 0; hop <= maxRedirects; hop += 1) {
        const { parsed, address, family } = await resolvePublicTarget(currentUrl, lookupFn);
        const client = (options.httpClients && options.httpClients[parsed.protocol]) ||
            (parsed.protocol === 'https:' ? https : http);

        const result = await new Promise((resolve, reject) => {
            const req = client.request(
                {
                    protocol: parsed.protocol,
                    hostname: parsed.hostname,
                    port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
                    path: `${parsed.pathname}${parsed.search}`,
                    method: 'GET',
                    timeout: 10_000,
                    headers: {
                        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
                        'User-Agent': 'MCSChat-LocalDevProxy/1.0'
                    },
                    lookup: (_host, lookupOpts, cb) => {
                        if (lookupOpts && lookupOpts.all) {
                            cb(null, [{ address, family }]);
                        } else {
                            cb(null, address, family);
                        }
                    }
                },
                (proxyRes) => {
                    const status = proxyRes.statusCode || 502;
                    if ([301, 302, 303, 307, 308].includes(status) && proxyRes.headers.location) {
                        proxyRes.resume();
                        resolve({ redirect: new URL(proxyRes.headers.location, parsed).toString() });
                        return;
                    }

                    const chunks = [];
                    let totalBytes = 0;
                    proxyRes.on('data', (chunk) => {
                        totalBytes += chunk.length;
                        if (totalBytes > MAX_PROXY_BODY_BYTES) {
                            req.destroy(new Error('Upstream response exceeded maximum size limit'));
                            return;
                        }
                        chunks.push(chunk);
                    });
                    proxyRes.on('end', () => {
                        resolve({
                            statusCode: status,
                            body: Buffer.concat(chunks).toString('utf8')
                        });
                    });
                }
            );

            req.on('timeout', () => {
                req.destroy(new Error('Upstream request timed out'));
            });
            req.on('error', (err) => reject(err));
            req.end();
        });

        if (result.redirect) {
            currentUrl = result.redirect;
            continue;
        }
        return result;
    }

    const error = new Error('Too many redirects');
    error.statusCode = 502;
    throw error;
}

function isWithinRoot(resolvedRoot, targetPath) {
    const rel = path.relative(resolvedRoot, targetPath);
    return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * Resolve a URL pathname safely inside `rootDir`, rejecting URL decoding tricks,
 * null bytes, hidden dot-directories/dotfiles, parent traversal (`..`), and symlinks
 * escaping outside `rootDir`.
 */
function resolveSafeStaticPath(urlPathname, rootDir = STATIC_ROOT) {
    const rawInput = String(urlPathname || '/');
    let decodedPath;
    try {
        decodedPath = decodeURIComponent(rawInput);
    } catch (err) {
        return { error: 'BAD_REQUEST' };
    }

    if (
        decodedPath.includes('\0') ||
        decodedPath.includes('\\') ||
        /%2e|%2f|%5c/i.test(decodedPath)
    ) {
        return { error: 'FORBIDDEN' };
    }

    const rawSegments = decodedPath.split('/').filter(Boolean);
    if (
        rawSegments.some(
            (seg) => seg === '..' || seg === '.' || seg.startsWith('.') || BLOCKED_DOT_PREFIXES.includes(seg.toLowerCase())
        )
    ) {
        return { error: 'FORBIDDEN' };
    }

    const relativeTarget = rawSegments.length === 0 ? 'index.html' : rawSegments.join(path.sep);
    const resolvedRoot = fs.realpathSync(rootDir);
    const candidatePath = path.resolve(resolvedRoot, relativeTarget);

    if (!isWithinRoot(resolvedRoot, candidatePath)) {
        return { error: 'FORBIDDEN' };
    }
    if (!fs.existsSync(candidatePath)) {
        return { error: 'NOT_FOUND' };
    }

    let realCandidate;
    let stat;
    try {
        realCandidate = fs.realpathSync(candidatePath);
        stat = fs.statSync(realCandidate);
    } catch (err) {
        return { error: 'NOT_FOUND' };
    }

    if (!isWithinRoot(resolvedRoot, realCandidate)) {
        return { error: 'FORBIDDEN' };
    }

    if (stat.isDirectory()) {
        const indexCandidate = path.join(realCandidate, 'index.html');
        if (!fs.existsSync(indexCandidate)) return { error: 'FORBIDDEN' };
        const realIndex = fs.realpathSync(indexCandidate);
        return isWithinRoot(resolvedRoot, realIndex) ? { filePath: realIndex } : { error: 'FORBIDDEN' };
    }

    return stat.isFile() ? { filePath: realCandidate } : { error: 'FORBIDDEN' };
}

function parseRawPathname(rawUrl) {
    const str = String(rawUrl || '/');
    const qIdx = str.indexOf('?');
    const hIdx = str.indexOf('#');
    let end = str.length;
    if (qIdx !== -1 && qIdx < end) end = qIdx;
    if (hIdx !== -1 && hIdx < end) end = hIdx;
    return str.slice(0, end) || '/';
}

function createChatServer(options = {}) {
    const rootDir = options.rootDir ? fs.realpathSync(path.resolve(options.rootDir)) : STATIC_ROOT;
    const lookupFn = options.lookupFn || dns.promises.lookup;

    return http.createServer(async (req, res) => {
        const rawPathname = parseRawPathname(req.url);
        let parsedUrl;
        try {
            parsedUrl = new URL(req.url || '/', `http://${DEFAULT_HOST}:${DEFAULT_PORT}`);
        } catch (err) {
            sendJson(res, 400, { error: 'Malformed request URL' });
            return;
        }

        if (req.method === 'OPTIONS') {
            if (!applyLocalCorsHeaders(req, res, 'GET, OPTIONS')) {
                sendJson(res, 403, { error: 'Cross-origin access denied' });
                return;
            }
            res.writeHead(204);
            res.end();
            return;
        }

        // ── CORS proxy endpoint for website agent public content extraction ──
        if (parsedUrl.pathname === '/api/proxy') {
            if (!applyLocalCorsHeaders(req, res, 'GET, OPTIONS')) {
                sendJson(res, 403, { error: 'Cross-origin access denied' });
                return;
            }
            if (req.method !== 'GET') {
                sendJson(res, 405, { error: 'Method not allowed' });
                return;
            }

            const targetUrl = parsedUrl.searchParams.get('url');
            if (!targetUrl) {
                sendJson(res, 400, { error: 'Missing url parameter' });
                return;
            }

            try {
                const upstream = await fetchPublicPage(targetUrl, { lookupFn });
                res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
                res.end(upstream.body);
            } catch (err) {
                const statusCode = err.statusCode || 502;
                sendJson(res, statusCode, { error: err.message || 'Proxy fetch failed' });
            }
            return;
        }

        // ── Health check for proxy availability detection ──
        if (parsedUrl.pathname === '/api/health') {
            if (!applyLocalCorsHeaders(req, res, 'GET, OPTIONS')) {
                sendJson(res, 403, { error: 'Cross-origin access denied' });
                return;
            }
            sendJson(res, 200, { status: 'ok', proxy: true });
            return;
        }

        // ── Static file serving confined to rootDir ──
        if (req.method !== 'GET' && req.method !== 'HEAD') {
            res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Method not allowed');
            return;
        }

        // Validate against rawPathname BEFORE URL dot-segment collapsing so `/../etc/passwd`
        // and `/%2e%2e/secret` explicitly fail closed with 403 Forbidden instead of silently normalizing.
        const resolved = resolveSafeStaticPath(rawPathname, rootDir);
        if (resolved.error === 'BAD_REQUEST') {
            res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Bad request');
            return;
        }
        if (resolved.error === 'FORBIDDEN') {
            res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Forbidden');
            return;
        }
        if (resolved.error === 'NOT_FOUND' || !resolved.filePath) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('File not found');
            return;
        }

        const extname = String(path.extname(resolved.filePath)).toLowerCase();
        const mimeType = MIME_TYPES[extname] || 'application/octet-stream';

        fs.readFile(resolved.filePath, (error, content) => {
            if (error) {
                const status = error.code === 'ENOENT' ? 404 : 500;
                res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end(status === 404 ? 'File not found' : 'Internal server error');
                return;
            }
            res.writeHead(200, {
                'Content-Type': mimeType,
                'X-Content-Type-Options': 'nosniff'
            });
            res.end(req.method === 'HEAD' ? undefined : content);
        });
    });
}

function startChatServer(options = {}) {
    const port = Number(options.port ?? process.env.PORT ?? DEFAULT_PORT);
    const host = String(options.host ?? DEFAULT_HOST);
    const server = createChatServer(options);
    server.listen(port, host, () => {
        console.log(`Chat app server running at http://${host}:${port}/`);
        console.log('Bound to loopback interface for local development safety.');
    });
    return server;
}

if (require.main === module || (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename))) {
    startChatServer();
}

module.exports = {
    DEFAULT_HOST,
    DEFAULT_PORT,
    isAllowedLocalOrigin,
    applyLocalCorsHeaders,
    isPrivateOrReservedIp,
    isBlockedHostname,
    resolvePublicTarget,
    fetchPublicPage,
    resolveSafeStaticPath,
    createChatServer,
    startChatServer
};
