#!/usr/bin/env node
'use strict';

const path = require('path');
const ROOT = path.resolve(__dirname, '..');
global.window = {};
require(path.join(ROOT, 'js', 'story.js'));
const STORY = window.STORY;
const state = { label: STORY.start, idx: 0, flags: {}, clues: {} };
const route = [];
let sayLines = 0;
let steps = 0;
let finalEnding = null;

function needOK(need) {
  if (!need) return true;
  if (Array.isArray(need)) return need.every(needOK);
  if (need.startsWith('!')) return !state.flags[need.slice(1)];
  return !!state.flags[need];
}
function choose(label, options) {
  const wanted = {
    c1_first_choice: state.flags.know_chen ? 'c1_lie_good' : 'c1_talk',
    c1_vote_intro: 'c1_vote_c',
    c1_third_decision: 'c1_solve',
    w_q1: 'w_q1_right',
    w_q2: 'w_q2_right',
    w_q3: 'w_q3_d',
    w_q4: 'w_q4_right',
    w_q5: 'w_q5_right',
    w_q6: 'w_q6_right',
    w_q7: 'w_q7_save',
    a1: 'a1_bought',
    a2: 'a3',
    a4_truth1: 'a4_truth1_after',
    a4_truth2: 'a4_truth2_after',
    a4_truth3: 'a4_truth3_after',
    final_choice: 'te_route'
  }[label];
  if (!wanted) throw new Error(`TE 走查遇到未声明抉择: ${label}`);
  const opt = options.find(o => o.goto === wanted && needOK(o.need));
  if (!opt) throw new Error(`TE 走查选项不可用: ${label} -> ${wanted}`);
  return opt;
}
function check(check) {
  if (check === 'strikes') return (state.flags.strikes || 0) >= 3 ? 'be3' : null;
  if (check === 'vote') return state.flags.vote_a ? 'c1_third_a' : (state.flags.vote_b ? 'c1_third_b' : 'c1_third_c');
  if (check === 'letter') return state.flags.has_letter ? 'ep_letter' : null;
  throw new Error(`未知 check: ${check}`);
}
function assert(ok, msg) { if (!ok) throw new Error(msg); }

while (!finalEnding && steps < 1600) {
  steps++;
  const cmds = STORY.labels[state.label];
  assert(cmds, `未知章节 ${state.label}`);
  const c = cmds[state.idx++];
  assert(c, `指令越界 ${state.label}[${state.idx - 1}]`);
  if (c.say) { sayLines++; continue; }
  if (c.bg || c.bgm !== undefined || c.fx !== undefined || c.chapter || c.show || c.hide || c.cg !== undefined) continue;
  if (c.set) { Object.assign(state.flags, c.set); continue; }
  if (c.add) { Object.keys(c.add).forEach(k => { state.flags[k] = (state.flags[k] || 0) + c.add[k]; }); continue; }
  if (c.clue) { state.clues[c.clue.id] = c.clue; continue; }
  if (c.goto) { state.label = c.goto; state.idx = 0; continue; }
  if (c.check) {
    const target = check(c.check);
    if (target) { state.label = target; state.idx = 0; }
    continue;
  }
  if (c.choice) {
    const opt = choose(state.label, c.choice);
    route.push(`${state.label} -> ${opt.goto}`);
    if (opt.set) Object.assign(state.flags, opt.set);
    Object.keys(opt.add || {}).forEach(k => { state.flags[k] = (state.flags[k] || 0) + opt.add[k]; });
    if (opt.goto) { state.label = opt.goto; state.idx = 0; }
    continue;
  }
  if (c.ending) { finalEnding = c.ending.id; continue; }
  throw new Error(`未处理指令 ${JSON.stringify(c)}`);
}

assert(finalEnding === 'te', `最终结局应为 te，实际 ${finalEnding}`);
assert(state.flags.vote_c, 'vote_c 未生效');
assert(state.flags.nameless && state.flags.name_back, '名字抵押/赎回链未生效');
assert(state.flags.has_bell, '更夫铜铃未取得');
assert(state.flags.has_letter && !state.flags.has_ticket, '情书购入或车票消耗未生效');
assert(state.flags.gengfu_truth, '更夫身份揭示未触发');
assert((state.flags.sold_count || 0) === 0, 'TE 最优路线不应抵押真实');
assert((state.flags.strikes || 0) === 0, 'TE 最优路线不应留更');
assert(state.flags.refused_death, '拒收死亡未生效');
assert(state.clues.letter && state.clues.bell && state.clues.ticket, '关键信物未记录');
assert(route.includes('c1_third_decision -> c1_solve'), '未经过代笔人话术反杀');
assert(route.includes('w_q5 -> w_q5_right'), '第五问未选择帽子逻辑正解');
assert(route.includes('w_q6 -> w_q6_right'), '第六问未选择良性谎言');
assert(route.includes('w_q7 -> w_q7_save'), '第七问未完成立场抉择');
assert(route.includes('a2 -> a3'), 'TE 路线未避开死亡证明竞价陷阱');

console.log('=== 《置信之间》TE 最优路线走查 ===');
console.log(route.join('\n'));
console.log(`PASS：抵达 TE「拒收者」；指令 ${steps} 步；路线台词 ${sayLines} 句。`);
console.log('旗标核验：vote_c ✓  nameless→name_back ✓  has_bell ✓  has_letter ✓  gengfu_truth ✓  refused_death ✓');
console.log('资源核验：半张车票已消耗 ✓  情书已取得 ✓  留更 0 ✓  真实抵押 0 ✓');
