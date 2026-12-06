/* ============================================================
 * 《置信之间》Between Beliefs · 原创视觉小说引擎
 * 指令：say / choice(need,set,add,goto,tag) / set / add / clue /
 *       bg / bgm / show / hide / fx / chapter / cg / ending / goto
 * 扩展：check(strikes/vote/letter) 用于可验证的剧情状态迁移。
 * ============================================================ */
(function () {
  'use strict';

  const ASSET = {
    bg: id => `assets/bg/${id}.png`,
    char: (name, expr) => `assets/chars/cut/${name}_${expr}.png`,
    cg: id => `assets/cg/${id}.png`,
    bgm: id => `assets/bgm/${id}.mp3`
  };
  const SPRITES = {
    cenbo: ['normal'],
    gengfu: ['normal'],
    shenzheng: ['normal', 'smile', 'soft']
  };
  const CHAR_NAMES = {
    cenbo: '岑伯', gengfu: '更夫', shenzheng: '沈证',
    system: '【置信之间】', narr: '', xiaoman: '小满', yuan: '鸢姐',
    laozhou: '老周', driver: '黑影司机', ke: '剪影买家', seller: '拍卖师',
    buyer_gray: '灰裘买家', buyer_missing: '缺指买家'
  };
  const ENDINGS = STORY.endings;
  const STORE = {
    cfg: 'bb_config', unlock: 'bb_unlock', auto: 'bb_auto',
    choice: 'bb_choice', save: i => `bb_save_${i}`
  };
  function readJSON(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key) || JSON.stringify(fallback)); }
    catch (e) { return fallback; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 隐私模式下静默降级 */ }
  }

  const S = {
    screen: 'title', label: null, idx: 0,
    flags: {}, clues: {}, chars: {}, bg: null, bgm: null, cg: null,
    playerName: '温笺', chapterTitle: '',
    typing: false, typeTimer: null, fullText: '', typeKind: null,
    waitingChoice: false, auto: false, autoTimer: null, skip: false,
    hidden: false, currentPreview: '', lastChoice: null
  };
  const CFG = Object.assign({ textSpeed: 30, bgmVolume: 0.45, autoDelay: 2500 }, readJSON(STORE.cfg, {}));
  const UNLOCK = readJSON(STORE.unlock, {});
  const $ = id => document.getElementById(id);
  const el = {
    title: $('title-screen'), game: $('game-screen'), ending: $('ending-screen'),
    bgA: $('bg-a'), bgB: $('bg-b'), charLayer: $('char-layer'), cgLayer: $('cg-layer'),
    chapterCard: $('chapter-card'), fxLayer: $('fx-layer'), toast: $('toast'),
    dialog: $('dialog-box'), dName: $('dialog-name'), dText: $('dialog-text'), dNext: $('next-indicator'),
    choiceBox: $('choice-box'), toolbar: $('toolbar'), modal: $('modal'), modalContent: $('modal-content'),
    endBg: $('ending-bg'), endTitle: $('ending-title'), endText: $('ending-text'), endType: $('ending-type'),
    hudChapter: $('hud-chapter'), hudState: $('hud-state')
  };

  const bgmAudio = new Audio();
  bgmAudio.loop = true;
  bgmAudio.preload = 'auto';
  let audioUnlocked = false;
  function saveCfg() { writeJSON(STORE.cfg, CFG); }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function currentName() { return (S.flags.nameless && !S.flags.name_back) ? '代笔者' : (S.playerName || '温笺'); }
  function fillName(text) { return String(text).replace(/\{name\}/g, currentName()); }

  function playBGM(id) {
    if (S.bgm === id) return;
    S.bgm = id;
    if (!id) { bgmAudio.pause(); bgmAudio.removeAttribute('src'); bgmAudio.load(); return; }
    bgmAudio.src = ASSET.bgm(id);
    bgmAudio.volume = CFG.bgmVolume;
    if (audioUnlocked) bgmAudio.play().catch(() => {});
  }
  document.addEventListener('pointerdown', () => {
    if (!audioUnlocked) {
      audioUnlocked = true;
      if (S.bgm) bgmAudio.play().catch(() => {});
    }
  }, { passive: true });

  let actx = null;
  function noiseBurst() {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const dur = 0.12, sr = actx.sampleRate;
      const buf = actx.createBuffer(1, Math.floor(sr * dur), sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.08 * (1 - i / data.length);
      const src = actx.createBufferSource();
      src.buffer = buf; src.connect(actx.destination); src.start();
    } catch (e) { /* WebAudio 不可用时静默 */ }
  }

  let fxTimer = null;
  function setFX(fx) {
    clearTimeout(fxTimer);
    el.fxLayer.className = '';
    if (!fx) return;
    el.fxLayer.classList.add(`fx-${fx}`);
    if (fx === 'glitch') noiseBurst();
    if (fx === 'shake' || fx === 'glitch' || fx === 'white') {
      fxTimer = setTimeout(() => el.fxLayer.classList.remove(`fx-${fx}`), fx === 'white' ? 1750 : 650);
    }
  }
  let toastTimer = null;
  function toast(text) {
    el.toast.textContent = text;
    el.toast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('visible'), 2400);
  }

  let bgActive = el.bgA;
  function renderBG(id, instant) {
    if (!id) return;
    const next = bgActive === el.bgA ? el.bgB : el.bgA;
    next.style.backgroundImage = `url("${ASSET.bg(id)}")`;
    if (instant) {
      next.style.transition = 'none'; bgActive.style.transition = 'none';
      next.style.opacity = 1; bgActive.style.opacity = 0;
      requestAnimationFrame(() => { next.style.transition = ''; bgActive.style.transition = ''; });
    } else { next.style.opacity = 1; bgActive.style.opacity = 0; }
    bgActive = next;
  }
  function renderChars() {
    Object.keys(SPRITES).forEach(name => {
      let node = $(`char-${name}`);
      const info = S.chars[name];
      if (!info) {
        if (node) { node.classList.add('char-out'); setTimeout(() => { if (node && !S.chars[name]) node.remove(); }, 420); }
        return;
      }
      const src = ASSET.char(name, info.expr || 'normal');
      if (!node) {
        node = document.createElement('img');
        node.id = `char-${name}`; node.className = 'char-sprite char-in'; node.alt = CHAR_NAMES[name];
        node.src = src; el.charLayer.appendChild(node);
        requestAnimationFrame(() => requestAnimationFrame(() => node.classList.remove('char-in')));
      } else if (node.getAttribute('src') !== src) {
        const img = new Image();
        img.onload = () => { if (S.chars[name] && node) node.src = src; };
        img.src = src;
      }
      node.dataset.pos = info.pos || 'center';
    });
  }
  function highlightSpeaker(who) {
    Object.keys(SPRITES).forEach(name => {
      const node = $(`char-${name}`);
      if (!node) return;
      if (who === 'narr' || who === 'system') node.classList.remove('dim');
      else node.classList.toggle('dim', who !== name);
    });
  }
  function showCG(id) {
    S.cg = id || null;
    if (!id) { el.cgLayer.classList.remove('visible'); return; }
    el.cgLayer.style.backgroundImage = `url("${ASSET.cg(id)}")`;
    el.cgLayer.classList.add('visible');
  }

  function typeText(text, kind) {
    clearInterval(S.typeTimer);
    S.typing = true; S.fullText = text; S.typeKind = kind || null;
    el.dText.textContent = '';
    el.dText.classList.remove('lie-line', 'truth-line');
    el.dNext.style.visibility = 'hidden';
    let i = 0;
    const speed = S.skip ? 3 : CFG.textSpeed;
    S.typeTimer = setInterval(() => {
      i++;
      el.dText.textContent = text.slice(0, i);
      if (i >= text.length) finishType();
    }, speed);
  }
  function finishType() {
    clearInterval(S.typeTimer);
    S.typing = false;
    el.dText.textContent = S.fullText;
    if (S.typeKind === 'lie') {
      el.dText.classList.add('lie-line');
      setTimeout(() => el.dText.classList.remove('lie-line'), 800);
    } else if (S.typeKind === 'truth') el.dText.classList.add('truth-line');
    el.dNext.style.visibility = 'visible';
  }

  function flagVal(k) { return S.flags[k]; }
  function needOK(need) {
    if (!need) return true;
    if (Array.isArray(need)) return need.every(needOK);
    if (need.startsWith('!')) return !flagVal(need.slice(1));
    return !!flagVal(need);
  }
  function applyAdd(add) {
    if (!add) return;
    Object.keys(add).forEach(k => { S.flags[k] = (S.flags[k] || 0) + add[k]; });
  }
  function updateHUD() {
    el.hudChapter.textContent = S.chapterTitle || 'BETWEEN BELIEFS';
    const parts = [];
    if (S.flags.name_back) parts.push('名字已赎回');
    else if (S.flags.nameless) parts.push('已抵押：名字');
    else parts.push('信度待证');
    if (S.flags.strikes) parts.push(`留更 ${S.flags.strikes}/3`);
    if (S.flags.sold_count) parts.push(`真实抵押 ${S.flags.sold_count}/3`);
    if (S.flags.has_letter) parts.push('情书已认领');
    el.hudState.textContent = parts.join(' · ');
  }

  function snapshot() {
    const chars = {};
    Object.keys(S.chars).forEach(k => { chars[k] = { ...S.chars[k] }; });
    return {
      label: S.label, idx: S.idx, flags: { ...S.flags }, clues: { ...S.clues }, chars,
      bg: S.bg, bgm: S.bgm, cg: S.cg, playerName: S.playerName, chapterTitle: S.chapterTitle,
      preview: S.currentPreview, time: new Date().toLocaleString('zh-CN', { hour12: false })
    };
  }
  function currentCheckpoint() { return S.waitingChoice && S.lastChoice ? S.lastChoice : snapshot(); }
  function quickSave() {
    if (S.label && S.screen === 'game') writeJSON(STORE.auto, currentCheckpoint());
    $('btn-continue').classList.remove('disabled');
  }

  function run() {
    if (S.screen !== 'game') return;
    let guard = 0;
    while (S.screen === 'game') {
      if (++guard > 800) { console.error('指令溢出', S.label, S.idx); return; }
      const cmds = STORY.labels[S.label];
      if (!cmds) { console.error('未知章节', S.label); return; }
      if (S.idx >= cmds.length) { console.error('章节越界', S.label, S.idx); return; }
      const c = cmds[S.idx];
      if (c.say) {
        renderSay(c); S.idx++; quickSave(); updateHUD(); return;
      }
      S.idx++;
      if (c.bg) { renderBG(c.bg); S.bg = c.bg; }
      else if (c.bgm !== undefined) playBGM(c.bgm);
      else if (c.set) { Object.assign(S.flags, c.set); updateHUD(); }
      else if (c.add) { applyAdd(c.add); updateHUD(); }
      else if (c.clue) { S.clues[c.clue.id] = c.clue; toast('获得信物 · ' + c.clue.name); }
      else if (c.show) {
        const prev = S.chars[c.show] || {};
        S.chars[c.show] = { expr: c.expr || prev.expr || 'normal', pos: c.pos || prev.pos || 'center' };
        renderChars();
      }
      else if (c.hide) { delete S.chars[c.hide]; renderChars(); }
      else if (c.chapter) {
        showChapter(c.chapter, c.title); S.chapterTitle = `${c.chapter} · ${c.title}`; updateHUD();
      }
      else if (c.fx !== undefined) setFX(c.fx);
      else if (c.check) {
        if (c.check === 'strikes' && (S.flags.strikes || 0) >= 3) { S.label = 'be3'; S.idx = 0; }
        else if (c.check === 'vote') {
          S.label = S.flags.vote_a ? 'c1_third_a' : (S.flags.vote_b ? 'c1_third_b' : 'c1_third_c');
          S.idx = 0;
        } else if (c.check === 'letter' && S.flags.has_letter) { S.label = 'ep_letter'; S.idx = 0; }
      }
      else if (c.choice) { renderChoice(c.choice); return; }
      else if (c.goto) { S.label = c.goto; S.idx = 0; }
      else if (c.cg !== undefined) showCG(c.cg);
      else if (c.ending) { showEnding(c.ending); return; }
    }
  }

  function renderSay(c) {
    el.choiceBox.classList.remove('visible');
    el.dialog.classList.remove('hidden-ui'); S.hidden = false;
    let name = c.say === 'you' ? currentName() : (CHAR_NAMES[c.say] || '');
    el.dName.textContent = name;
    el.dName.style.display = name ? '' : 'none';
    el.dName.dataset.who = c.say; el.dialog.dataset.who = c.say;
    highlightSpeaker(c.say);
    const text = fillName(c.text);
    S.currentPreview = text.slice(0, 44);
    typeText(text, c.truth ? 'truth' : (c.lie ? 'lie' : null));
  }
  function advance() {
    if (S.screen !== 'game' || S.waitingChoice || el.modal.classList.contains('visible')) return;
    if (S.typing) { finishType(); return; }
    run();
    if (S.auto) scheduleAuto();
  }
  function scheduleAuto() {
    clearTimeout(S.autoTimer);
    if (!S.auto) return;
    S.autoTimer = setTimeout(() => {
      if (S.auto && !S.typing && !S.waitingChoice && S.screen === 'game' && !el.modal.classList.contains('visible')) advance();
      else if (S.auto) scheduleAuto();
    }, S.skip ? 150 : CFG.autoDelay);
  }

  function renderChoice(options) {
    S.waitingChoice = true;
    clearTimeout(S.autoTimer);
    el.dNext.style.visibility = 'hidden';
    el.choiceBox.innerHTML = '';
    const checkpoint = snapshot();
    checkpoint.idx = Math.max(0, S.idx - 1);
    S.lastChoice = checkpoint;
    writeJSON(STORE.choice, checkpoint);
    const available = options.filter(o => needOK(o.need));
    if (!available.length) { console.error('无可用选项', S.label, S.idx); return; }
    available.forEach(opt => {
      const btn = document.createElement('button');
      btn.className = 'choice-btn';
      if (opt.tag) {
        const tag = document.createElement('span');
        tag.className = `choice-tag ${opt.tag}`;
        tag.textContent = opt.tag === 'lie' ? '谎言' : '真话';
        btn.appendChild(tag);
      }
      btn.appendChild(document.createTextNode(fillName(opt.text)));
      btn.onclick = e => {
        e.stopPropagation();
        applyAdd(opt.add);
        if (opt.set) Object.assign(S.flags, opt.set);
        S.waitingChoice = false;
        el.choiceBox.classList.remove('visible');
        if (opt.goto) { S.label = opt.goto; S.idx = 0; }
        updateHUD(); run();
        if (S.auto) scheduleAuto();
      };
      el.choiceBox.appendChild(btn);
    });
    el.choiceBox.classList.add('visible');
  }
  function showChapter(ch, title) {
    el.chapterCard.innerHTML = `<div class="chapter-jp">${esc(ch)}</div><div class="chapter-name">${esc(title)}</div><div class="chapter-line"></div>`;
    el.chapterCard.classList.add('visible');
    setTimeout(() => el.chapterCard.classList.remove('visible'), 2200);
  }

  function showEnding(endingRef) {
    const meta = ENDINGS.find(e => e.id === endingRef.id);
    if (!meta) { console.error('未知结局', endingRef.id); return; }
    stopAuto();
    UNLOCK[meta.id] = true; writeJSON(STORE.unlock, UNLOCK);
    if (meta.cg) el.endBg.style.backgroundImage = `url("${ASSET.cg(meta.cg)}")`;
    else el.endBg.style.backgroundImage = S.bg ? `url("${ASSET.bg(S.bg)}")` : '';
    el.endType.textContent = meta.type === 'BE' ? 'BAD END' : (meta.type === 'TE' ? 'TRUE END' : 'NORMAL END');
    el.endType.dataset.type = meta.type;
    el.endTitle.textContent = meta.title;
    el.endText.textContent = fillName(meta.text);
    switchScreen('ending');
  }

  function restore(data) {
    if (!data || !STORY.labels[data.label]) { toTitle(); return; }
    stopAuto();
    S.label = data.label; S.idx = data.idx;
    S.flags = { ...(data.flags || {}) }; S.clues = { ...(data.clues || {}) };
    S.chars = {}; Object.keys(data.chars || {}).forEach(k => { S.chars[k] = { ...data.chars[k] }; });
    S.bg = data.bg; S.playerName = data.playerName || '温笺'; S.chapterTitle = data.chapterTitle || '';
    S.waitingChoice = false; S.hidden = false; S.lastChoice = readJSON(STORE.choice, null);
    switchScreen('game');
    el.charLayer.innerHTML = ''; renderChars();
    if (S.bg) renderBG(S.bg, true);
    S.bgm = null; playBGM(data.bgm || null);
    showCG(data.cg || null); setFX(null);
    el.dialog.classList.remove('hidden-ui'); el.toolbar.classList.remove('hidden-ui');
    updateHUD(); run();
  }

  function openModal(html) { el.modalContent.innerHTML = html; el.modal.classList.add('visible'); clearTimeout(S.autoTimer); }
  function closeModal() { el.modal.classList.remove('visible'); if (S.auto) scheduleAuto(); }
  function slotHTML(mode) {
    let rows = '';
    for (let i = 1; i <= 6; i++) {
      const d = readJSON(STORE.save(i), null);
      rows += `<div class="slot ${d ? '' : 'empty'}" data-slot="${i}">
        <div class="slot-no">${String(i).padStart(2, '0')}</div><div class="slot-info">
        <div class="slot-chapter">${d ? esc(d.chapterTitle || '未知章节') : '—— 空存档 ——'}</div>
        <div class="slot-preview">${d ? esc(d.preview || '') : ''}</div>
        <div class="slot-time">${d ? esc(d.time || '') : ''}</div></div></div>`;
    }
    return `<div class="modal-title">${mode === 'save' ? '保存进度' : '读取进度'}</div><div class="slot-list">${rows}</div>
      <button class="modal-close" onclick="BB.closeModal()">关闭</button>`;
  }
  function openSlots(mode) {
    openModal(slotHTML(mode));
    el.modalContent.querySelectorAll('.slot').forEach(node => {
      node.onclick = () => {
        const i = +node.dataset.slot;
        if (mode === 'save') {
          if (!S.label || S.screen !== 'game') return;
          writeJSON(STORE.save(i), currentCheckpoint()); closeModal(); toast(`已保存至档位 ${i}`);
        } else {
          const d = readJSON(STORE.save(i), null);
          if (d) { closeModal(); restore(d); }
        }
      };
    });
  }
  function openClues() {
    const list = Object.values(S.clues);
    const body = list.length ? list.map(c => `<div class="clue-item"><div class="clue-name">◇ ${esc(c.name)}</div><div class="clue-desc">${esc(c.desc)}</div></div>`).join('')
      : '<div class="clue-empty">尚未持有信物。被相信的东西，才会留下重量。</div>';
    const state = `<div class="gallery-tip">当前称呼：${esc(currentName())}　·　留更：${S.flags.strikes || 0}/3　·　真实抵押：${S.flags.sold_count || 0}/3</div>`;
    openModal(`<div class="modal-title">信物与抵押</div>${state}${body}<button class="modal-close" onclick="BB.closeModal()">关闭</button>`);
  }
  function openGallery() {
    const cards = ENDINGS.map(ed => {
      const un = UNLOCK[ed.id];
      return `<div class="cg-card ${un ? '' : 'locked'}" data-end="${un ? ed.id : ''}">${un ?
        `${ed.cg ? `<img src="${ASSET.cg(ed.cg)}" alt="${esc(ed.title)}">` : '<div class="cg-be-mark">◇</div>'}<div class="cg-name"><b>${ed.type}</b>${ed.title}</div>` :
        `<div class="cg-lock">？<br><span>${ed.type} · 未解锁</span></div>`}</div>`;
    }).join('');
    openModal(`<div class="modal-title">结局图鉴</div><div class="cg-grid">${cards}</div>
      <div class="gallery-tip">已解锁 ${ENDINGS.filter(e => UNLOCK[e.id]).length} / ${ENDINGS.length}<br>结局并非句点。你可以回到最近一次抉择，改写供词。</div>
      <button class="modal-close" onclick="BB.closeModal()">关闭</button>`);
    el.modalContent.querySelectorAll('.cg-card').forEach(node => {
      node.onclick = () => {
        const ed = ENDINGS.find(e => e.id === node.dataset.end);
        if (!ed) return;
        openModal(`<div class="modal-title">${ed.type} · ${ed.title}</div>${ed.cg ? `<img class="cg-full" src="${ASSET.cg(ed.cg)}">` : '<div class="cg-be-mark big">◇</div>'}
          <div class="gallery-tip">${esc(ed.hint)}</div><button class="modal-close" onclick="BB.closeModal()">关闭</button>`);
      };
    });
  }
  function openConfig() {
    openModal(`<div class="modal-title">设置</div>
      <div class="cfg-row"><span>文字速度</span><input id="cfg-speed" type="range" min="8" max="80" value="${CFG.textSpeed}"><span id="cfg-speed-v">${CFG.textSpeed}ms</span></div>
      <div class="cfg-row"><span>音乐音量</span><input id="cfg-vol" type="range" min="0" max="100" value="${Math.round(CFG.bgmVolume * 100)}"><span id="cfg-vol-v">${Math.round(CFG.bgmVolume * 100)}%</span></div>
      <div class="cfg-row"><span>自动播放间隔</span><input id="cfg-auto" type="range" min="800" max="6000" step="200" value="${CFG.autoDelay}"><span id="cfg-auto-v">${(CFG.autoDelay / 1000).toFixed(1)}s</span></div>
      <button class="modal-close" onclick="BB.closeModal()">关闭</button>`);
    $('cfg-speed').oninput = e => { CFG.textSpeed = +e.target.value; $('cfg-speed-v').textContent = `${CFG.textSpeed}ms`; saveCfg(); };
    $('cfg-vol').oninput = e => { CFG.bgmVolume = +e.target.value / 100; bgmAudio.volume = CFG.bgmVolume; $('cfg-vol-v').textContent = `${e.target.value}%`; saveCfg(); };
    $('cfg-auto').oninput = e => { CFG.autoDelay = +e.target.value; $('cfg-auto-v').textContent = `${(CFG.autoDelay / 1000).toFixed(1)}s`; saveCfg(); };
  }
  function openNameInput() {
    openModal(`<div class="modal-title">签 收 来 信</div><div class="name-tip">代笔者的落款是什么？<br>留空则使用默认名字「温笺」。名字一旦签下，就可能被收走。</div>
      <input id="name-input" maxlength="8" placeholder="温笺" autocomplete="off">
      <button class="modal-close primary" id="name-ok">以此名签收</button><button class="modal-close" onclick="BB.closeModal()">返回</button>`);
    const input = $('name-input');
    input.value = S.playerName === '温笺' ? '' : S.playerName;
    $('name-ok').onclick = () => { S.playerName = input.value.trim() || '温笺'; closeModal(); newGame(); };
    input.onkeydown = e => { if (e.key === 'Enter') $('name-ok').click(); };
    setTimeout(() => input.focus(), 50);
  }

  function switchScreen(name) {
    S.screen = name;
    el.title.classList.toggle('visible', name === 'title');
    el.game.classList.toggle('visible', name === 'game');
    el.ending.classList.toggle('visible', name === 'ending');
    if (name !== 'game') stopAuto();
  }
  function newGame() {
    S.label = STORY.start; S.idx = 0; S.flags = {}; S.clues = {}; S.chars = {};
    S.bg = null; S.chapterTitle = ''; S.waitingChoice = false; S.hidden = false; S.lastChoice = null;
    try { localStorage.removeItem(STORE.choice); localStorage.removeItem(STORE.auto); } catch (e) {}
    el.charLayer.innerHTML = ''; el.choiceBox.classList.remove('visible');
    switchScreen('game'); playBGM(null); showCG(null); setFX(null); updateHUD(); run();
  }
  function toTitle() {
    stopAuto(); switchScreen('title'); playBGM('between');
    $('btn-continue').classList.toggle('disabled', !readJSON(STORE.auto, null));
  }
  function stopAuto() {
    S.auto = false; S.skip = false; clearTimeout(S.autoTimer);
    $('btn-auto').classList.remove('active'); $('btn-skip').classList.remove('active');
  }

  $('btn-start').onclick = openNameInput;
  $('btn-continue').onclick = () => { const d = readJSON(STORE.auto, null); if (d) restore(d); };
  $('btn-load').onclick = () => openSlots('load');
  $('btn-gallery').onclick = openGallery;
  $('btn-config').onclick = openConfig;
  $('t-save').onclick = e => { e.stopPropagation(); openSlots('save'); };
  $('t-load').onclick = e => { e.stopPropagation(); openSlots('load'); };
  $('t-config').onclick = e => { e.stopPropagation(); openConfig(); };
  $('t-clue').onclick = e => { e.stopPropagation(); openClues(); };
  $('t-title').onclick = e => { e.stopPropagation(); quickSave(); toTitle(); };
  $('btn-auto').onclick = e => {
    e.stopPropagation(); S.auto = !S.auto; if (!S.auto) S.skip = false;
    $('btn-auto').classList.toggle('active', S.auto); $('btn-skip').classList.toggle('active', S.skip);
    if (S.auto) scheduleAuto(); else clearTimeout(S.autoTimer);
  };
  $('btn-skip').onclick = e => {
    e.stopPropagation(); S.skip = !S.skip; S.auto = S.skip;
    $('btn-skip').classList.toggle('active', S.skip); $('btn-auto').classList.toggle('active', S.auto);
    if (S.auto) scheduleAuto(); else clearTimeout(S.autoTimer);
  };
  $('t-hide').onclick = e => {
    e.stopPropagation(); S.hidden = !S.hidden;
    el.dialog.classList.toggle('hidden-ui', S.hidden); el.toolbar.classList.toggle('hidden-ui', S.hidden);
  };
  el.game.addEventListener('click', e => {
    if (e.target.closest('#toolbar') || e.target.closest('#choice-box')) return;
    if (S.hidden) { S.hidden = false; el.dialog.classList.remove('hidden-ui'); el.toolbar.classList.remove('hidden-ui'); return; }
    advance();
  });
  el.modal.addEventListener('click', e => { if (e.target === el.modal) closeModal(); });
  $('end-load').onclick = () => {
    const d = readJSON(STORE.choice, null);
    if (d) restore(d); else { const a = readJSON(STORE.auto, null); if (a) restore(a); else toTitle(); }
  };
  $('end-restart').onclick = openNameInput;
  $('end-title-btn').onclick = toTitle;
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && el.modal.classList.contains('visible')) { closeModal(); return; }
    if (S.screen !== 'game' || el.modal.classList.contains('visible') || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
    if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); advance(); }
    if (e.key === 'Control') S.skip = true;
  });
  document.addEventListener('keyup', e => { if (e.key === 'Control' && !$('btn-skip').classList.contains('active')) S.skip = false; });
  window.addEventListener('blur', () => { if (!$('btn-skip').classList.contains('active')) S.skip = false; });

  Object.keys(SPRITES).forEach(name => SPRITES[name].forEach(expr => { const img = new Image(); img.src = ASSET.char(name, expr); }));
  ['between', 'station', 'bus', 'watchtower', 'auction'].forEach(id => { const img = new Image(); img.src = ASSET.bg(id); });
  ['title', 'ending'].forEach(id => { const img = new Image(); img.src = ASSET.cg(id); });
  $('btn-continue').classList.toggle('disabled', !readJSON(STORE.auto, null));
  switchScreen('title'); playBGM('between');
  window.BB = { closeModal };
})();
