import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = dirname(fileURLToPath(import.meta.url));
const sdkOverride = process.env.HH_CLIENT_SDK_ENTRY;
const bundleOut = join(root, 'mobile', 'app.bundle.js');

if (sdkOverride || existsSync(join(root, 'node_modules', '@hh', 'client-sdk'))) {
  await build({
    entryPoints: [join(root, 'mobile', 'app.mjs')],
    bundle: true,
    minify: true,
    platform: 'browser',
    format: 'esm',
    ...(sdkOverride ? { alias: { '@hh/client-sdk': sdkOverride } } : {}),
    outfile: bundleOut,
  });
} else if (!existsSync(bundleOut)) {
  throw new Error('Missing mobile/app.bundle.js and @hh/client-sdk; set HH_CLIENT_SDK_ENTRY to rebuild.');
}

const pkgPath = join(root, 'package.json');
const pkg = JSON.parse(await readFile(pkgPath, 'utf8'));
for (const file of pkg.hhPlugin?.ui?.files ?? []) {
  const bytes = await readFile(join(root, 'ui', file.path));
  file.sha256 = createHash('sha256').update(bytes).digest('hex');
}
await writeFile(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
console.info('Built mobile/app.bundle.js and synced UI digests.');
