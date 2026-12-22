// Static server for a built dist/ that behaves like the Netlify site where the tests care: extensionless URLs, the
// headers in dist/_headers and 404.html with status 404. Redirect rules are not applied.
// Usage: npm run e2e:serve -- [root=dist] [port=8080]
import http from 'node:http';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || 'dist');
const port = Number(process.argv[3] || 8080);
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml' };

const rules = [];
const headersFile = path.join(root, '_headers');
if (existsSync(headersFile)) {
    for (const line of readFileSync(headersFile, 'utf8').split(/\r?\n/)) {
        if (!line.trim() || line.trim().startsWith('#')) continue;
        if (!/^\s/.test(line)) {
            rules.push({ test: new RegExp(`^${line.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`), headers: {} });
        } else {
            const i = line.indexOf(':');
            // Plain-http localhost has no HTTPS to upgrade to.
            rules.at(-1).headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim().replace(/;?\s*upgrade-insecure-requests/, '');
        }
    }
}
const isFile = (f) => existsSync(f) && statSync(f).isFile();

http.createServer((req, res) => {
    let pathname;
    try {
        pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
        res.writeHead(400).end();
        return;
    }
    const target = path.join(root, pathname);
    const inside = target === root || target.startsWith(root + path.sep);
    const hit = inside && !/^\/_(headers|redirects)$/.test(pathname) && [target, `${target}.html`, path.join(target, 'index.html')].find(isFile);
    const headers = {};
    for (const r of rules) if (r.test.test(pathname)) Object.assign(headers, r.headers);
    const file = hit || (isFile(path.join(root, '404.html')) && path.join(root, '404.html'));
    headers['content-type'] = TYPES[path.extname(file || '')] || 'application/octet-stream';
    if (!headers['cache-control'] || !hit) headers['cache-control'] = 'no-cache';
    res.writeHead(hit ? 200 : 404, headers);
    if (file) createReadStream(file).pipe(res);
    else res.end();
}).listen(port, '127.0.0.1', () => console.log(`serving ${root} on http://localhost:${port}`));
