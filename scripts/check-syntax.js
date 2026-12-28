#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const JS_DIRECTORIES = [
  '.',
  'aliyun-backend',
  'aliyun-backend/routes',
  'aliyun-backend/deploy',
  'scripts',
  'scripts/comma-preview',
  '.agents/skills/agent-change-log/scripts',
];
const HTML_DIRECTORIES = ['.'];
const EXTENSIONS = new Set(['.js', '.cjs', '.mjs']);

function collectFiles(dirs, predicate) {
  const found = [];
  for (const relDir of dirs) {
    const absDir = path.join(ROOT, relDir);
    if (!fs.existsSync(absDir)) continue;
    const entries = fs.readdirSync(absDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (!predicate(entry.name)) continue;
      found.push(path.join(absDir, entry.name));
    }
  }
  return found.sort();
}

function checkInlineHtmlScripts(htmlFiles) {
  let inlineCount = 0;
  const scriptPattern = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  for (const htmlFile of htmlFiles) {
    const html = fs.readFileSync(htmlFile, 'utf8');
    let match;
    while ((match = scriptPattern.exec(html)) !== null) {
      const attrs = match[1] || '';
      const code = match[2] || '';
      if (/\bsrc\s*=/i.test(attrs)) continue;
      if (!code.trim()) continue;
      const typeMatch = attrs.match(/\btype\s*=\s*["']?([^"'\s>]+)/i);
      const type = typeMatch ? typeMatch[1].toLowerCase() : 'text/javascript';
      if (type !== 'text/javascript' && type !== 'application/javascript') continue;
      const lineOffset = html.slice(0, match.index).split('\n').length - 1;
      // Parse inline script syntax without executing any code.
      new vm.Script(code, {
        filename: path.relative(ROOT, htmlFile),
        lineOffset,
      });
      inlineCount += 1;
    }
  }
  return inlineCount;
}

function main() {
  const jsFiles = collectFiles(JS_DIRECTORIES, (name) => EXTENSIONS.has(path.extname(name)));
  if (!jsFiles.length) {
    console.error('No JavaScript files found to syntax-check.');
    process.exit(1);
  }
  for (const file of jsFiles) {
    execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  }
  const htmlFiles = collectFiles(HTML_DIRECTORIES, (name) => name.toLowerCase().endsWith('.html'));
  const inlineCount = checkInlineHtmlScripts(htmlFiles);
  console.log(`Syntax check passed (${jsFiles.length} JS files, ${inlineCount} inline HTML scripts).`);
}

main();
