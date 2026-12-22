// Compares two screenshot folders made by shots.mjs. Fails when any image differs, has another size or is missing.
// Usage: npm run e2e:diff -- <before> <after>       Difference images are written to <after>-diff/.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { importTool, finish } from './lib/browser.mjs';

const [before, after] = process.argv.slice(2);
if (!before || !after) {
    console.error('Usage: pixel-diff.mjs <before> <after>');
    process.exit(2);
}
const { PNG } = await importTool('pngjs');
const pixelmatch = await importTool('pixelmatch');
const list = (dir) => readdirSync(dir).filter((f) => f.endsWith('.png'));
const files = [...new Set([...list(before), ...list(after)])].sort();
const problems = [];
if (!files.length) problems.push('no screenshots to compare');
for (const f of files) {
    const [a, b] = [path.join(before, f), path.join(after, f)];
    if (!existsSync(a) || !existsSync(b)) {
        problems.push(`${f}: only in ${existsSync(a) ? before : after}`);
        continue;
    }
    const [A, B] = [a, b].map((p) => PNG.sync.read(readFileSync(p)));
    if (A.width !== B.width || A.height !== B.height) {
        problems.push(`${f}: size ${A.width}x${A.height} became ${B.width}x${B.height}`);
        continue;
    }
    const D = new PNG({ width: A.width, height: A.height });
    const px = pixelmatch(A.data, B.data, D.data, A.width, A.height, { threshold: 0.1 });
    if (!px) continue;
    mkdirSync(`${after}-diff`, { recursive: true });
    writeFileSync(path.join(`${after}-diff`, f), PNG.sync.write(D));
    problems.push(`${f}: ${px} px differ`);
}
finish('Pixel diff', problems, `${files.length} screenshots identical`);
