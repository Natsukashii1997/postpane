// 本仓库自己的规则检查：只驿窗用、共用 check-rules（agent-kit git-hooks/）里没有的两条。
// 通用的几条（时间显示、只监听本机、依赖白名单、LESSONS「升级」行等）在共用实现里，设置在 scripts/hooks.json。
// 推送前钩子跑 node --test tests/*.test.mjs，这个文件随之必经。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const RULES = {
  page: 'ChatGPT 页面长什么样（选择器、属性名、按钮文字）只许写在插件的适配文件 page.js（画面）、data.js（对话数据）、mark.js 里，别的插件文件调用它们（#548，docs/接力规范.md 第 6 节）；页面一改只改这一处',
  shell: 'shell 脚本里变量后面紧跟中文要写成 ${变量}：macOS 自带的 bash 3.2 在 UTF-8 语言环境下会把中文字节当成变量名的一部分，set -u 下直接退出（L-83）',
};
// 插件里认 ChatGPT 页面的写法：只许在适配文件里（#548）。网址、域名不算页面结构。
const PAGE_DIR = 'src/apps/chrome-extension';
const PAGE_OK = ['page.js', 'data.js', 'mark.js'];
const PAGE = /querySelector|\.closest\(|\.matches\(|aria-label|data-testid|data-chatgpt|data-user-message|data-turn|ProseMirror|contenteditable|backend-api/;
const EXTS = ['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx'];
// shell 脚本：$变量 后面直接跟非 ASCII 字符（L-83）
const SHELL_DIRS = ['scripts', '.agents/skills'];
const SHELL = /\$[A-Za-z_][A-Za-z0-9_]*[^\x00-\x7F]/;
// 跳过的目录和改前的 scripts/check-rules.mjs 一样：页面规则跳过构建产物，shell 规则只跳过 node_modules（#553 审查 P2-01）
const PAGE_SKIP = ['node_modules', 'dist', 'target'];
const SHELL_SKIP = ['node_modules'];

function walk(dir, skip, keep) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap(entry => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return skip.includes(entry.name) ? [] : walk(file, skip, keep);
    return keep(file, entry.name) ? [file] : [];
  });
}

// .sh 文件，和第一行是 bash/sh 的无扩展名脚本（scripts/hooks/pre-push）
const isShell = (file, name) => name.endsWith('.sh') || (!path.extname(name) && /^#!.*\b(ba)?sh\b/.test(fs.readFileSync(file, 'utf8').split('\n', 1)[0]));

export function checkProjectRules(root) {
  const found = [];
  const scan = (files, kind, re) =>
    files.forEach(file => fs.readFileSync(file, 'utf8').split('\n').forEach((text, i) => {
      if (re.test(text)) found.push({ file: path.relative(root, file), line: i + 1, kind, rule: RULES[kind], text: text.trim() });
    }));
  // 插件目录下、不在测试目录里、又不是适配文件的源码
  const pageDir = path.join(root, PAGE_DIR);
  scan(walk(pageDir, PAGE_SKIP, (file, name) => {
    const rel = path.relative(pageDir, file);
    return EXTS.includes(path.extname(name)) && !rel.split(path.sep).includes('test') && !PAGE_OK.includes(rel);
  }), 'page', PAGE);
  scan(SHELL_DIRS.flatMap(dir => walk(path.join(root, dir), SHELL_SKIP, isShell)), 'shell', SHELL);
  return found;
}

function sandbox(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'project-rules-'));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  try {
    return checkProjectRules(root).map(v => `${v.file}:${v.line} ${v.kind}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('仓库符合本仓库自己的规则', () => {
  const found = checkProjectRules(process.cwd());
  assert.deepEqual(found.map(v => `${v.file}:${v.line}  ${v.text}\n  ↳ ${v.rule}`), []);
});

test('shell 脚本里变量后面紧跟中文的抓得到，写成 ${变量} 的不误报（L-83）', () => {
  // 真实样本：摘自改前的 .agents/skills/postpane-round/scripts/install.sh 第 91 行
  assert.deepEqual(sandbox({
    '.agents/skills/x/scripts/install.sh': 'echo "装前 $OLD，已备份到 $BACKUP"\necho "装前 ${OLD}，已备份到 $BACKUP"\n',
    'scripts/hooks/pre-push': '#!/bin/bash\necho "分支 $BRANCH：推送"\n',
    'scripts/hooks/note': 'not a script $X：\n',
  }), ['scripts/hooks/pre-push:2 shell', '.agents/skills/x/scripts/install.sh:1 shell']);
});

test('shell 规则也查 dist、target 下的脚本，只跳过 node_modules；页面规则照旧跳过三者（#553 审查 P2-01）', () => {
  assert.deepEqual(sandbox({
    'scripts/dist/install.sh': 'echo "$OLD，备份完成"\n',
    'scripts/target/run.sh': 'echo "$OLD，备份完成"\n',
    'scripts/node_modules/x/install.sh': 'echo "$OLD，备份完成"\n',
    'src/apps/chrome-extension/dist/content.js': 'document.querySelector(".ProseMirror");\n',
    'src/apps/chrome-extension/target/content.js': 'document.querySelector(".ProseMirror");\n',
  }), ['scripts/dist/install.sh:1 shell', 'scripts/target/run.sh:1 shell']);
});

test('认网页的写法只许在插件的适配文件里：别的插件文件出现选择器各报一次，适配文件和测试不误报', () => {
  // 真实样本：content.js 在 #548 之前自己写着按钮文字属性
  assert.deepEqual(sandbox({
    'src/apps/chrome-extension/content.js': 'observer.observe(document, {\n  attributeFilter: ["aria-label"],\n});\nconst box = document.querySelector(".ProseMirror");\n',
    'src/apps/chrome-extension/background.js': 'const HOME = "https://chatgpt.com/";\n',
    'src/apps/chrome-extension/page.js': 'const SEL = { composer: \'.ProseMirror[contenteditable="true"]\' };\n',
    'src/apps/chrome-extension/data.js': 'const API = "/backend-api/";\n',
    'src/apps/chrome-extension/test/page.test.mjs': 'document.querySelector("[data-user-message-bubble]");\n',
  }), ['src/apps/chrome-extension/content.js:2 page', 'src/apps/chrome-extension/content.js:4 page']);
});
