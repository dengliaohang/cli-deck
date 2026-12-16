const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const i18nPath = path.join(root, 'src', 'renderer', 'i18n.js');
const htmlPath = path.join(root, 'src', 'renderer', 'index.html');
const jsFiles = [
  path.join(root, 'src', 'renderer', 'renderer.js'),
  path.join(root, 'src', 'renderer', 'workflow-view.js')
];

function loadI18n() {
  const code = fs.readFileSync(i18nPath, 'utf8');
  const context = {
    window: {},
    navigator: { language: 'en-US' },
    console
  };
  vm.createContext(context);
  vm.runInContext(code, context, { filename: i18nPath });
  return context.window.i18n;
}

function placeholders(text) {
  return Array.from(String(text).matchAll(/\{(\w+)\}/g), (m) => m[1]).sort();
}

function main() {
  const i18n = loadI18n();
  const keys = i18n.keys();
  const errors = [];

  for (const key of keys) {
    i18n.setLanguage('en', { silent: true });
    const en = i18n.t(key);
    i18n.setLanguage('zh', { silent: true });
    const zh = i18n.t(key);
    if (!en || en === key) {
      errors.push(`empty or missing English message: ${key}`);
    }
    if (!zh || zh === key) {
      errors.push(`empty or missing Chinese message: ${key}`);
    }
    const enVars = placeholders(en).join(',');
    const zhVars = placeholders(zh).join(',');
    if (enVars !== zhVars) {
      errors.push(`placeholder mismatch for ${key}: en=[${enVars}] zh=[${zhVars}]`);
    }
  }

  const html = fs.readFileSync(htmlPath, 'utf8');
  const attrPattern = /data-(?:i18n(?:-placeholder|-title|-aria-label)?|empty-key)="([^"]+)"/g;
  for (const match of html.matchAll(attrPattern)) {
    if (!i18n.has(match[1])) {
      errors.push(`index.html references missing key: ${match[1]}`);
    }
  }

  for (const file of jsFiles) {
    const source = fs.readFileSync(file, 'utf8');
    const literalPattern = /['"]((?:app|common|nav|sidebar|terminals|dialog|settings|status|memory|workflow|duration|error)\.[A-Za-z0-9_.]+)['"]/g;
    const seen = new Set();
    for (const match of source.matchAll(literalPattern)) {
      const key = match[1];
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      if (!i18n.has(key)) {
        errors.push(`${path.basename(file)} references missing key: ${key}`);
      }
    }
  }

  if (errors.length) {
    console.error(errors.join('\n'));
    console.error(`i18n-check-failed (${errors.length} issues)`);
    process.exitCode = 1;
    return;
  }
  console.log(`i18n-check-ok (${keys.length} keys in en + zh)`);
}

main();