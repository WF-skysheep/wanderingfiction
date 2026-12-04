#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const CHANGES_DIR = path.join(REPO_ROOT, '.agents', 'changes');
const INDEX_PATH = path.join(CHANGES_DIR, 'INDEX.md');
const VALID_SCOPES = new Set([
  'frontend',
  'backend',
  'trade',
  'db',
  'deploy',
  'android',
  'fullstack',
  'tooling',
]);
const VALID_DEPLOY = new Set([
  'local-only',
  'committed-local',
  'deployed-aliyun',
]);

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      args[key] = next;
      i += 1;
    } else {
      args[key] = true;
    }
  }
  return args;
}

function shanghaiParts(date = new Date()) {
  const formatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const formatted = formatter.format(date).replace(',', '');
  const [ymd, hms] = formatted.split(' ');
  const hm = hms.slice(0, 5).replace(':', '');
  return {
    iso: `${ymd} ${hms} +08:00`,
    date: ymd,
    stamp: `${ymd}-${hm}`,
  };
}

function safeGit(cmd, trimLeading = true) {
  try {
    const out = execSync(cmd, { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return trimLeading ? out.trim() : out.replace(/[\r\n]+$/, '');
  } catch {
    return '';
  }
}

function detectChangedFiles() {
  const statusOut = safeGit('git status --porcelain -uall', false);
  if (!statusOut.trim()) {
    const lastCommitFiles = safeGit('git show --pretty="" --name-only HEAD');
    return lastCommitFiles ? lastCommitFiles.split('\n').map((s) => s.trim()).filter(Boolean) : [];
  }
  const files = new Set();
  for (const rawLine of statusOut.split('\n')) {
    if (rawLine.length < 4) continue;
    const filePart = rawLine.slice(3).trim();
    const cleaned = filePart.includes(' -> ') ? filePart.split(' -> ').pop().trim() : filePart;
    if (cleaned && !cleaned.startsWith('.agents/changes/')) {
      files.add(cleaned.replace(/^"|"$/g, ''));
    }
  }
  return Array.from(files);
}

function ensureIndexFile() {
  fs.mkdirSync(CHANGES_DIR, { recursive: true });
  if (fs.existsSync(INDEX_PATH)) return;
  const header = [
    '# Agent Code Change Log Index',
    '',
    '> 本索引记录仓库每次代码修改的结构化交接信息（按时间倒序排列，最新在最上方）。',
    '> - **修改代码前**：先浏览本表最近记录，了解前序 Agent 的改动与未发布状态。',
    '> - **修改代码后**：按 `.agents/skills/agent-change-log/SKILL.md` 生成新记录并更新本索引。',
    '',
    '| 时间 (Asia/Shanghai) | 范围 | 发布状态 | 摘要 | 详情文档 |',
    '| :--- | :--- | :--- | :--- | :--- |',
    '',
  ].join('\n');
  fs.writeFileSync(INDEX_PATH, header, 'utf8');
}

function insertIndexRow({ time, scope, deploy, summary, fileName }) {
  ensureIndexFile();
  const content = fs.readFileSync(INDEX_PATH, 'utf8');
  const escapedSummary = summary.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
  const row = `| ${time} | \`${scope}\` | \`${deploy}\` | ${escapedSummary} | [${fileName}](./${fileName}) |`;

  const lines = content.split('\n');
  const separatorIdx = lines.findIndex((line) => line.startsWith('| :---'));
  if (separatorIdx === -1) {
    lines.push(row);
  } else {
    const existingIdx = lines.findIndex((line) => line.includes(`./${fileName})`));
    if (existingIdx !== -1) {
      lines[existingIdx] = row;
    } else {
      lines.splice(separatorIdx + 1, 0, row);
    }
  }
  fs.writeFileSync(INDEX_PATH, lines.join('\n'), 'utf8');
}

function verifyChangeLog(targetPath) {
  const abs = path.resolve(REPO_ROOT, String(targetPath));
  const errors = [];
  if (!fs.existsSync(abs)) {
    console.error(`ERROR: File does not exist: ${abs}`);
    process.exit(1);
  }
  const text = fs.readFileSync(abs, 'utf8');
  if (/<!--\s*TODO:/i.test(text)) {
    errors.push('Change log still contains unfilled <!-- TODO: ... --> placeholders.');
  }
  const requiredHeadings = [
    '## 1. 变更背景与目标 (Why)',
    '## 2. 核心改动定位 (Where & What)',
    '## 3. 契约与联动影响 (Contracts & Side Effects)',
    '## 4. 验证与发布状态 (Verification & Deploy)',
    '## 5. 后续 Agent 注意事项 (Invariants & Gotchas)',
  ];
  for (const heading of requiredHeadings) {
    if (!text.includes(heading)) {
      errors.push(`Missing required section heading: "${heading}"`);
    }
  }
  if (!fs.existsSync(INDEX_PATH)) {
    errors.push(`Missing index file: ${INDEX_PATH}`);
  } else {
    const indexText = fs.readFileSync(INDEX_PATH, 'utf8');
    const baseName = path.basename(abs);
    if (!indexText.includes(`./${baseName}`)) {
      errors.push(`INDEX.md does not contain a link to ./${baseName}`);
    }
  }

  if (errors.length) {
    console.error('VALIDATION FAILED:\n- ' + errors.join('\n- '));
    process.exit(1);
  }
  console.log(`OK: Verified ${path.relative(REPO_ROOT, abs)} and INDEX.md entry.`);
}

function printUsageAndExit(msg) {
  if (msg) console.error(`Error: ${msg}\n`);
  console.error(
    'Usage:\n' +
    '  Create: node .agents/skills/agent-change-log/scripts/new-change-log.js --slug <kebab-slug> --scope <frontend|backend|trade|db|deploy|android|fullstack|tooling> --summary "<one-line summary>" [--deploy <local-only|committed-local|deployed-aliyun>]\n' +
    '  Verify: node .agents/skills/agent-change-log/scripts/new-change-log.js --verify <path-to-md>'
  );
  process.exit(1);
}

function main() {
  const args = parseArgs(process.argv);
  if (args.verify) {
    verifyChangeLog(args.verify);
    return;
  }

  const rawSlug = String(args.slug || '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  const scope = String(args.scope || 'fullstack').trim().toLowerCase();
  const summary = String(args.summary || '').trim();
  const deploy = String(args.deploy || 'local-only').trim().toLowerCase();

  if (!rawSlug) printUsageAndExit('--slug is required (e.g. --slug fix-auth-race)');
  if (!VALID_SCOPES.has(scope)) {
    printUsageAndExit(`Invalid --scope "${scope}". Allowed: ${Array.from(VALID_SCOPES).join(', ')}`);
  }
  if (!VALID_DEPLOY.has(deploy)) {
    printUsageAndExit(`Invalid --deploy "${deploy}". Allowed: ${Array.from(VALID_DEPLOY).join(', ')}`);
  }
  if (!summary) printUsageAndExit('--summary is required');

  const time = shanghaiParts();
  const headSha = safeGit('git rev-parse --short HEAD') || 'unknown';
  const changedFiles = detectChangedFiles();
  const fileName = `${time.stamp}-${rawSlug}.md`;
  const filePath = path.join(CHANGES_DIR, fileName);

  const filesYaml = changedFiles.length
    ? changedFiles.map((f) => `  - "${f}"`).join('\n')
    : '  - "<!-- TODO: 填写修改的相对文件路径 -->"';
  const filesBullets = changedFiles.length
    ? changedFiles.map((f) => `- \`${f}\`：<!-- TODO: 说明修改的函数/路由/选择器及行为变化 -->`).join('\n')
    : '- `path/to/file`：<!-- TODO: 说明修改的函数/路由/选择器及行为变化 -->';

  const markdown = [
    '---',
    `timestamp: "${time.iso}"`,
    `scope: "${scope}"`,
    `deploy_status: "${deploy}"`,
    `base_commit: "${headSha}"`,
    `summary: "${summary.replace(/"/g, '\\"')}"`,
    'files_changed:',
    filesYaml,
    '---',
    '',
    `# ${summary}`,
    '',
    '## 1. 变更背景与目标 (Why)',
    '',
    '<!-- TODO: 说明触发本次修改的用户需求或问题根因，以及选定当前实现方案的理由 -->',
    '',
    '## 2. 核心改动定位 (Where & What)',
    '',
    filesBullets,
    '',
    '## 3. 契约与联动影响 (Contracts & Side Effects)',
    '',
    '- **API / 数据结构 / SQLite 迁移**：<!-- TODO: 写明接口出入参、db.js 表字段或 localStorage 变化；若无填“无” -->',
    '- **前端静态资源缓存号 (`?v=`)**：<!-- TODO: 若改动了 .css/.js，写明已同步更新的 HTML ?v= 参数；若未涉及填“不涉及” -->',
    '- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：<!-- TODO: 若用户可见功能流程有变，写明是否已同步 CORE_GUIDE；若未涉及填“不涉及” -->',
    '',
    '## 4. 验证与发布状态 (Verification & Deploy)',
    '',
    '- **已执行检查**：<!-- TODO: 如 npm run check / npm test / 手工或冒烟测试结果 -->',
    `- **Git 状态**：基准提交 \`${headSha}\`（<!-- TODO: 说明是否已本地 git commit；严禁 git push -->）`,
    `- **线上部署状态**：\`${deploy}\`（<!-- TODO: 说明是否已发布至阿里云 39.97.40.93:/var/www/wanderingfiction -->）`,
    '',
    '## 5. 后续 Agent 注意事项 (Invariants & Gotchas)',
    '',
    '- <!-- TODO: 列出后续 Agent 修改相关代码时不可破坏的约束、潜在边界条件或未完成的后续步骤 -->',
    '',
  ].join('\n');

  fs.mkdirSync(CHANGES_DIR, { recursive: true });
  fs.writeFileSync(filePath, markdown, 'utf8');
  insertIndexRow({
    time: time.iso.slice(0, 16),
    scope,
    deploy,
    summary,
    fileName,
  });

  console.log(`Created: ${path.relative(REPO_ROOT, filePath)}`);
  console.log(`Updated: ${path.relative(REPO_ROOT, INDEX_PATH)}`);
}

main();
