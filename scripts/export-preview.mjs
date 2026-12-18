import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { posix } from 'node:path';

const root = new URL('../', import.meta.url);
const read = name => readFile(new URL(name, root), 'utf8');

async function modules(dir) {
  const entries = await readdir(new URL(dir + '/', root), { withFileTypes: true });
  return (await Promise.all(entries.map(entry => {
    const path = dir + '/' + entry.name;
    return entry.isDirectory() ? modules(path) : entry.name.endsWith('.js') ? [path] : [];
  }))).flat();
}

const paths = await modules('src');
const imports = Object.fromEntries(await Promise.all(paths.map(async path => {
  const code = (await read(path)).replace(
    /^(\s*import\s+.+?\s+from\s+)(['"])(\.\.?\/[^'"]+)\2/gm,
    (_, prefix, quote, target) => prefix + quote + 'preview/' + posix.join(posix.dirname(path), target.split('?')[0]) + quote
  );
  return ['preview/' + path, 'data:text/javascript;base64,' + Buffer.from(code).toString('base64')];
})));

const styles = await Promise.all(['base', 'views', 'workbench', 'items', 'updateTables'].map(name => read('styles/' + name + '.css')));
const html = (await read('index.html'))
  .replace(/  <link rel="stylesheet" href="\.\/styles\/[^"]+">\r?\n/g, '')
  .replace(/  <script type="module" src="\.\/src\/app\.js(?:\?[^\"]*)?"><\/script>/, () =>
    '<style>\n' + styles.join('\n') + '\n</style>\n<script type="importmap">' + JSON.stringify({ imports }) + '</script>')
  .replace('</body>', () => '<script type="module">\n' +
    'globalThis.PM_STANDALONE_PREVIEW = true;\n' +
    'if (location.hash.startsWith("#v1.")) {\n' +
    '  const report = document.createElement("main");\n' +
    '  report.id = "report"; report.className = "view-stack";\n' +
    '  document.body.className = "report-page"; document.body.replaceChildren(report);\n' +
    '  await import("preview/src/report.js");\n' +
    '} else { await import("preview/src/app.js"); }\n' +
    '</script>\n</body>');
await mkdir(new URL('exports/', root), { recursive: true });
await writeFile(new URL('exports/PM-Workbench-Preview.html', root), html);

