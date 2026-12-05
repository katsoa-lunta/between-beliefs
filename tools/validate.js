#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
global.window = {};
require(path.join(ROOT, 'js', 'story.js'));
const STORY = window.STORY;
const errors = [];
const assets = new Set(['assets/cg/title.png', 'assets/cg/ending.png']);
const reachedLabels = new Set();
const endingsReached = new Set();
const choiceNodes = new Set();
let statesExplored = 0;

function fail(msg) { if (!errors.includes(msg)) errors.push(msg); }
function sortedFlags(flags) {
  const out = {};
  Object.keys(flags).sort().forEach(k => { out[k] = flags[k]; });
  return out;
}
function key(s) { return `${s.label}|${s.idx}|${JSON.stringify(sortedFlags(s.flags))}`; }
function clone(s) { return { label: s.label, idx: s.idx, flags: { ...s.flags } }; }
function needOK(need, flags) {
  if (!need) return true;
  if (Array.isArray(need)) return need.every(n => needOK(n, flags));
  if (need.startsWith('!')) return !flags[need.slice(1)];
  return !!flags[need];
}
function applyAdd(flags, add) {
  Object.keys(add || {}).forEach(k => { flags[k] = (flags[k] || 0) + add[k]; });
}
function checkGoto(check, flags) {
  if (check === 'strikes') return (flags.strikes || 0) >= 3 ? 'be3' : null;
  if (check === 'vote') return flags.vote_a ? 'c1_third_a' : (flags.vote_b ? 'c1_third_b' : 'c1_third_c');
  if (check === 'letter') return flags.has_letter ? 'ep_letter' : null;
  fail(`未知 check: ${check}`);
  return null;
}

/* 静态结构与链接检查 */
if (!STORY.labels[STORY.start]) fail(`起点不存在: ${STORY.start}`);
const expectedEndings = ['be1', 'be2', 'be3', 'be4', 'ne', 'te'];
const metadata = new Map();
STORY.endings.forEach(e => {
  metadata.set(e.id, e);
  if (e.cg) assets.add(`assets/cg/${e.cg}.png`);
});
expectedEndings.forEach(id => { if (!metadata.has(id)) fail(`缺少结局元数据: ${id}`); });
if (STORY.endings.length !== 6) fail(`结局元数据应为 6 个，实际 ${STORY.endings.length}`);

let sayLines = 0;
let truthTags = 0;
let lieTags = 0;
Object.entries(STORY.labels).forEach(([label, cmds]) => {
  if (!Array.isArray(cmds) || !cmds.length) fail(`空章节: ${label}`);
  cmds.forEach((c, idx) => {
    if (c.say) { sayLines++; if (!c.text) fail(`空台词: ${label}[${idx}]`); }
    if (c.goto && !STORY.labels[c.goto]) fail(`未知跳转: ${label}[${idx}] -> ${c.goto}`);
    if (c.bg) assets.add(`assets/bg/${c.bg}.png`);
    if (c.bgm) assets.add(`assets/bgm/${c.bgm}.mp3`);
    if (c.cg) assets.add(`assets/cg/${c.cg}.png`);
    if (c.show) assets.add(`assets/chars/cut/${c.show}_${c.expr || 'normal'}.png`);
    if (c.ending) {
      if (!c.ending.id || !metadata.has(c.ending.id)) fail(`未知结局指令: ${label}[${idx}]`);
    }
    if (c.choice) {
      if (!Array.isArray(c.choice) || !c.choice.length) fail(`空选项: ${label}[${idx}]`);
      c.choice.forEach((o, oi) => {
        if (o.goto && !STORY.labels[o.goto]) fail(`未知选项跳转: ${label}[${idx}]/选项${oi} -> ${o.goto}`);
        if (o.tag && !['lie', 'truth'].includes(o.tag)) fail(`未知选项标签: ${o.tag}`);
        if (o.tag === 'truth') truthTags++;
        if (o.tag === 'lie') lieTags++;
      });
    }
    if (c.check) {
      ['be3', 'c1_third_a', 'c1_third_b', 'c1_third_c', 'ep_letter'].forEach(target => {
        if (!STORY.labels[target]) fail(`check 所需目标缺失: ${target}`);
      });
    }
  });
});
if (sayLines < 350 || sayLines > 450) fail(`台词数应在 350-450，实际 ${sayLines}`);
if (truthTags !== 3) fail(`拍卖行应有 3 个真话标签，实际 ${truthTags}`);
if (lieTags < 3) fail(`谎言标签不足: ${lieTags}`);

/* BFS：以“章节 + 指令位置 + 排序后的全部旗标”为状态键 */
const queue = [{ label: STORY.start, idx: 0, flags: {} }];
const visited = new Set();
function enqueue(s) {
  const k = key(s);
  if (visited.has(k)) return false;
  visited.add(k); queue.push(s); return true;
}
enqueue(queue.shift());
const MAX_STATES = 30000;
while (queue.length) {
  if (visited.size > MAX_STATES) { fail(`状态数超过 ${MAX_STATES}`); break; }
  let cur = queue.shift();
  statesExplored++;
  let guard = 0;
  while (cur) {
    if (++guard > 1200) { fail(`单路径指令溢出: ${key(cur)}`); break; }
    reachedLabels.add(cur.label);
    const cmds = STORY.labels[cur.label];
    if (!cmds) { fail(`运行时未知章节: ${cur.label}`); break; }
    if (cur.idx < 0 || cur.idx >= cmds.length) { fail(`指令越界: ${cur.label}[${cur.idx}]`); break; }
    const c = cmds[cur.idx];
    cur.idx++;
    if (c.say || c.bg || c.bgm !== undefined || c.fx !== undefined || c.chapter || c.show || c.hide || c.clue || c.cg !== undefined) continue;
    if (c.set) { Object.assign(cur.flags, c.set); continue; }
    if (c.add) { applyAdd(cur.flags, c.add); continue; }
    if (c.goto) {
      cur.label = c.goto; cur.idx = 0;
      const k = key(cur);
      if (visited.has(k)) break;
      visited.add(k);
      continue;
    }
    if (c.check) {
      const target = checkGoto(c.check, cur.flags);
      if (target) {
        cur.label = target; cur.idx = 0;
        const k = key(cur);
        if (visited.has(k)) break;
        visited.add(k);
      }
      continue;
    }
    if (c.choice) {
      choiceNodes.add(`${cur.label}[${cur.idx - 1}]`);
      const available = c.choice.filter(o => needOK(o.need, cur.flags));
      if (!available.length) fail(`无可选项: ${cur.label}[${cur.idx - 1}] / ${JSON.stringify(sortedFlags(cur.flags))}`);
      available.forEach(o => {
        const next = clone(cur);
        if (o.set) Object.assign(next.flags, o.set);
        applyAdd(next.flags, o.add);
        if (o.goto) { next.label = o.goto; next.idx = 0; }
        const k = key(next);
        if (!visited.has(k)) { visited.add(k); queue.push(next); }
      });
      break;
    }
    if (c.ending) {
      endingsReached.add(c.ending.id);
      break;
    }
    fail(`无法执行的指令: ${cur.label}[${cur.idx - 1}] ${JSON.stringify(c)}`);
    break;
  }
}

Object.keys(STORY.labels).forEach(label => { if (!reachedLabels.has(label)) fail(`不可达章节: ${label}`); });
expectedEndings.forEach(id => { if (!endingsReached.has(id)) fail(`结局不可达: ${id}`); });
assets.forEach(rel => {
  const file = path.join(ROOT, rel);
  if (!fs.existsSync(file)) fail(`素材不存在: ${rel}`);
  else if (!fs.statSync(file).size) fail(`素材为空: ${rel}`);
});

/* CSS 中的静态素材路径也一并检查 */
const cssFile = path.join(ROOT, 'css', 'style.css');
if (fs.existsSync(cssFile)) {
  const css = fs.readFileSync(cssFile, 'utf8');
  const urlRE = /url\(["']?(\.\.\/assets\/[^)"']+)/g;
  let m;
  while ((m = urlRE.exec(css))) {
    const rel = m[1].replace(/^\.\.\//, '');
    if (!fs.existsSync(path.join(ROOT, rel))) fail(`CSS 素材不存在: ${rel}`);
  }
} else fail('缺少 css/style.css');

console.log('=== 《置信之间》BFS 全路径验证 ===');
console.log(`状态键: ${visited.size} | 出队状态: ${statesExplored} | 抉择节点: ${choiceNodes.size}`);
console.log(`可达章节: ${reachedLabels.size}/${Object.keys(STORY.labels).length} | 台词: ${sayLines} | 素材引用: ${assets.size}`);
console.log(`标签: 真话 ${truthTags} | 谎言 ${lieTags}`);
console.log('结局: ' + expectedEndings.map(id => `${endingsReached.has(id) ? '✓' : '✗'}${id}`).join('  '));
if (errors.length) {
  console.error('\nFAIL:');
  errors.forEach(e => console.error('  - ' + e));
  process.exit(1);
}
console.log('PASS：6 结局全部可达；无死链；全部章节可达；全部素材引用存在。');
