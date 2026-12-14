// ==UserScript==
// @name         GF2 艾莫號 2048 自動
// @namespace    https://gf2-h5.haoplay.com/
// @version      1.1
// @description  自動開始 GF2 艾莫號縫補大作戰 2048 小遊戲並完成指定合格局數（≥10磅）
// @homepageURL  https://github.com/Yohilo/gf2-elmo-2048-auto
// @downloadURL  https://raw.githubusercontent.com/Yohilo/gf2-elmo-2048-auto/main/gf2-2048-auto.user.js
// @updateURL    https://raw.githubusercontent.com/Yohilo/gf2-elmo-2048-auto/main/gf2-2048-auto.user.js
// @match        https://gf2-h5.haoplay.com/elmo-patch-up/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  // 防止重複注入：若已存在實例，直接顯示面板並結束
  if (window.__gf2Auto) {
    if (typeof window.__gf2Auto.showPanel === 'function') {
      window.__gf2Auto.showPanel();
    }
    return;
  }

  // ===== 核心設定 =====
  const CFG = {
    TARGET_GAMES: 3,    // 預設目標合格局數
    MIN_SCORE: 100,     // 10 磅 = 板上數值總和 ≥ 100
    SAFE_SCORE: 80,     // 達到 80 分後切換為快速結束模式，節省時間
    DO_SHARE: true,     // 完成目標局數後自動觸發分享任務
    MOVE_DELAY: 40,     // 每次出招後額外等待 (ms)
    MAX_ATTEMPTS: 8     // 最多遊玩局數上限，防止異常無限重試
  };

  // ===== 運行狀態 =====
  const state = {
    running: false,
    stopRequested: false,
    minimized: false,
    qualifiedCount: 0,
    attemptCount: 0,
    currentMoves: 0,
    currentSum: 0,
    logs: []
  };

  // ===== 工具函式 =====
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function isVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function findVisible(selector) {
    const list = document.querySelectorAll(selector);
    for (let i = 0; i < list.length; i++) {
      if (isVisible(list[i])) return list[i];
    }
    return null;
  }

  // ===== 分享活動連結任務 =====
  async function doShareTask(vm) {
    let targetVm = vm || getVm();
    if (!targetVm) {
      targetVm = await ensureOnGamePage();
    }
    if (!targetVm) {
      setStatus('請先登入並進入活動頁');
      addLog('❌ 找不到遊戲畫面，無法執行分享任務');
      return false;
    }

    setStatus('正在執行分享任務...');
    try {
      const shareBtn = findVisible('.btn-icon-tryagain');
      if (shareBtn) {
        shareBtn.click();
      } else if (typeof targetVm.taskShareClick === 'function') {
        targetVm.taskShareClick();
      }
    } catch (_) {
      // 忽略剪貼簿權限例外，改由後方 timeout fallback 處理
    }

    // 輪詢 taskShareShow，最多等 2 秒確認原生複製與分享流程是否成功
    let sharedShown = false;
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline) {
      if (targetVm.taskShareShow) {
        sharedShown = true;
        break;
      }
      await sleep(100);
    }

    if (!sharedShown && typeof targetVm.getTaskShare === 'function') {
      try {
        targetVm.getTaskShare();
        addLog('已直接呼叫分享任務');
      } catch (err) {
        addLog(`⚠ 直接呼叫分享任務失敗: ${err && err.message ? err.message : err}`);
      }
    }

    await sleep(1000);
    if (targetVm.taskShareShow) {
      if (typeof targetVm.taskShareReturnClick === 'function') {
        targetVm.taskShareReturnClick();
      } else {
        targetVm.taskShareShow = false;
      }
    }

    setStatus('分享任務已觸發');
    addLog('🔗 分享任務已觸發，請到任務中心確認');
    return true;
  }

  async function runShareOnly() {
    if (state.running) return;
    state.stopRequested = false;
    setRunningUI(true);
    try {
      const vm = getVm() || await ensureOnGamePage();
      if (state.stopRequested) {
        setStatus('已停止');
        return;
      }
      if (!vm) {
        setStatus('請先登入並進入活動頁');
        addLog('❌ 找不到遊戲畫面，請先登入後再試');
        return;
      }
      const ok = await doShareTask(vm);
      if (ok) {
        setStatus('分享完成 ✅');
      }
    } catch (err) {
      console.error('[GF2-Auto]', err);
      setStatus('分享發生錯誤，請查看 Console');
      addLog(`❌ 分享錯誤: ${err && err.message ? err.message : err}`);
    } finally {
      setRunningUI(false);
    }
  }

  function boardSum(board) {
    let s = 0;
    for (let i = 0; i < board.length; i++) s += board[i] || 0;
    return s;
  }

  // 取得遊戲 Vue 實例
  function getVm() {
    const el = document.querySelector('.game-page');
    const vm = el && el.__vue__;
    if (vm && Array.isArray(vm.board) && typeof vm.move === 'function') {
      return vm;
    }
    return null;
  }

  // ===== 分享活動連結任務 =====
  async function doShareTask(vm) {
    let targetVm = vm || getVm();
    if (!targetVm) {
      targetVm = await ensureOnGamePage();
    }
    if (!targetVm) {
      setStatus('請先登入並進入活動頁');
      addLog('❌ 找不到遊戲畫面，無法執行分享任務');
      return false;
    }

    setStatus('正在執行分享任務...');
    try {
      const shareBtn = findVisible('.btn-icon-tryagain');
      if (shareBtn) {
        shareBtn.click();
      } else if (typeof targetVm.taskShareClick === 'function') {
        targetVm.taskShareClick();
      }
    } catch (_) {
      // 忽略剪貼簿權限例外，改由後方 timeout fallback 處理
    }

    // 輪詢 taskShareShow，最多等 2 秒確認原生複製與分享流程是否成功
    let sharedShown = false;
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline) {
      if (targetVm.taskShareShow) {
        sharedShown = true;
        break;
      }
      await sleep(100);
    }

    if (!sharedShown && typeof targetVm.getTaskShare === 'function') {
      try {
        targetVm.getTaskShare();
        addLog('已直接呼叫分享任務');
      } catch (err) {
        addLog(`⚠ 直接呼叫分享任務失敗: ${err && err.message ? err.message : err}`);
      }
    }

    await sleep(1000);
    if (targetVm.taskShareShow) {
      if (typeof targetVm.taskShareReturnClick === 'function') {
        targetVm.taskShareReturnClick();
      } else {
        targetVm.taskShareShow = false;
      }
    }

    setStatus('分享任務已觸發');
    addLog('🔗 分享任務已觸發，請到任務中心確認');
    return true;
  }

  async function runShareOnly() {
    if (state.running) return;
    state.stopRequested = false;
    setRunningUI(true);
    try {
      const vm = getVm() || await ensureOnGamePage();
      if (state.stopRequested) {
        setStatus('已停止');
        return;
      }
      if (!vm) {
        setStatus('請先登入並進入活動頁');
        addLog('❌ 找不到遊戲畫面，請先登入後再試');
        return;
      }
      const ok = await doShareTask(vm);
      if (ok) {
        setStatus('分享完成 ✅');
      }
    } catch (err) {
      console.error('[GF2-Auto]', err);
      setStatus('分享發生錯誤，請查看 Console');
      addLog(`❌ 分享錯誤: ${err && err.message ? err.message : err}`);
    } finally {
      setRunningUI(false);
    }
  }

  // 從頁面任何 Vue 元素尋找 $router，並跳轉至 /<region>/game
  function findVueRouter() {
    const candidates = document.querySelectorAll('#app, #app > *, main, div');
    for (let i = 0; i < candidates.length; i++) {
      const v = candidates[i].__vue__;
      if (v) {
        if (v.$router) return v.$router;
        if (v.$root && v.$root.$router) return v.$root.$router;
      }
    }
    return null;
  }

  // ===== 分享活動連結任務 =====
  async function doShareTask(vm) {
    let targetVm = vm || getVm();
    if (!targetVm) {
      targetVm = await ensureOnGamePage();
    }
    if (!targetVm) {
      setStatus('請先登入並進入活動頁');
      addLog('❌ 找不到遊戲畫面，無法執行分享任務');
      return false;
    }

    setStatus('正在執行分享任務...');
    try {
      const shareBtn = findVisible('.btn-icon-tryagain');
      if (shareBtn) {
        shareBtn.click();
      } else if (typeof targetVm.taskShareClick === 'function') {
        targetVm.taskShareClick();
      }
    } catch (_) {
      // 忽略剪貼簿權限例外，改由後方 timeout fallback 處理
    }

    // 輪詢 taskShareShow，最多等 2 秒確認原生複製與分享流程是否成功
    let sharedShown = false;
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline) {
      if (targetVm.taskShareShow) {
        sharedShown = true;
        break;
      }
      await sleep(100);
    }

    if (!sharedShown && typeof targetVm.getTaskShare === 'function') {
      try {
        targetVm.getTaskShare();
        addLog('已直接呼叫分享任務');
      } catch (err) {
        addLog(`⚠ 直接呼叫分享任務失敗: ${err && err.message ? err.message : err}`);
      }
    }

    await sleep(1000);
    if (targetVm.taskShareShow) {
      if (typeof targetVm.taskShareReturnClick === 'function') {
        targetVm.taskShareReturnClick();
      } else {
        targetVm.taskShareShow = false;
      }
    }

    setStatus('分享任務已觸發');
    addLog('🔗 分享任務已觸發，請到任務中心確認');
    return true;
  }

  async function runShareOnly() {
    if (state.running) return;
    state.stopRequested = false;
    setRunningUI(true);
    try {
      const vm = getVm() || await ensureOnGamePage();
      if (state.stopRequested) {
        setStatus('已停止');
        return;
      }
      if (!vm) {
        setStatus('請先登入並進入活動頁');
        addLog('❌ 找不到遊戲畫面，請先登入後再試');
        return;
      }
      const ok = await doShareTask(vm);
      if (ok) {
        setStatus('分享完成 ✅');
      }
    } catch (err) {
      console.error('[GF2-Auto]', err);
      setStatus('分享發生錯誤，請查看 Console');
      addLog(`❌ 分享錯誤: ${err && err.message ? err.message : err}`);
    } finally {
      setRunningUI(false);
    }
  }

  function getRegionFromPath() {
    const m = window.location.pathname.match(/elmo-patch-up\/(\w+)/);
    return m ? m[1] : 'asia';
  }

  // ===== 2048 模擬與 AI 策略（嚴格對齊遊戲內部 mergeLine 規則）=====
  const DIRS = ['left', 'right', 'up', 'down'];
  const DIR_KEY = {
    left: 'ArrowLeft',
    right: 'ArrowRight',
    up: 'ArrowUp',
    down: 'ArrowDown'
  };

  function getLineIndexes(dir, lineIdx) {
    const res = [];
    for (let i = 0; i < 4; i++) {
      if (dir === 'left') res.push(4 * lineIdx + i);
      else if (dir === 'right') res.push(4 * lineIdx + (3 - i));
      else if (dir === 'up') res.push(4 * i + lineIdx);
      else res.push(4 * (3 - i) + lineIdx);
    }
    return res;
  }

  // 模擬單行合併（與 bundle 一致：只有 value < 2048 才可合併）
  function simulateMove(board, dir) {
    const next = new Array(16).fill(0);
    let changed = false;
    let mergeCount = 0;
    let mergeValue = 0;

    for (let line = 0; line < 4; line++) {
      const idxs = getLineIndexes(dir, line);
      const nonZero = [];
      for (let i = 0; i < 4; i++) {
        const v = board[idxs[i]] || 0;
        if (v) nonZero.push(v);
      }

      const out = [];
      for (let i = 0; i < nonZero.length; i++) {
        const cur = nonZero[i];
        const nxt = nonZero[i + 1];
        if (nxt && cur === nxt && cur < 2048) {
          const merged = cur * 2;
          out.push(merged);
          mergeCount++;
          mergeValue += merged;
          i++;
        } else {
          out.push(cur);
        }
      }
      while (out.length < 4) out.push(0);

      for (let i = 0; i < 4; i++) {
        const pos = idxs[i];
        next[pos] = out[i];
        if (next[pos] !== (board[pos] || 0)) changed = true;
      }
    }

    let empty = 0;
    for (let i = 0; i < 16; i++) {
      if (!next[i]) empty++;
    }

    return { changed, board: next, empty, mergeCount, mergeValue };
  }

  // 評估盤面優劣（一般衝分模式）
  // 結合：空格數 + 蛇形權重 / 單調性 + 最大方塊角落獎勵 + 平滑度
  const SNAKE_WEIGHT = [
    15, 14, 13, 12,
     8,  9, 10, 11,
     7,  6,  5,  4,
     0,  1,  2,  3
  ];

  function evalBoard(board) {
    let empty = 0;
    let maxVal = 0;
    let maxIdx = 0;
    let snakeScore = 0;
    let smoothness = 0;

    for (let i = 0; i < 16; i++) {
      const v = board[i] || 0;
      if (v === 0) {
        empty++;
      } else {
        const lv = Math.log2(v);
        snakeScore += v * SNAKE_WEIGHT[i];
        if (v > maxVal) {
          maxVal = v;
          maxIdx = i;
        }
        const r = i >> 2;
        const c = i & 3;
        if (c < 3 && board[i + 1]) {
          smoothness -= Math.abs(lv - Math.log2(board[i + 1]));
        }
        if (r < 3 && board[i + 4]) {
          smoothness -= Math.abs(lv - Math.log2(board[i + 4]));
        }
      }
    }

    // 單調性：計算左右及上下方向的遞增/遞減一致性
    let monoLR = [0, 0];
    let monoUD = [0, 0];
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 3; c++) {
        const a = board[4 * r + c] ? Math.log2(board[4 * r + c]) : 0;
        const b = board[4 * r + c + 1] ? Math.log2(board[4 * r + c + 1]) : 0;
        if (a > b) monoLR[0] += b - a;
        else if (b > a) monoLR[1] += a - b;
      }
    }
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 3; r++) {
        const a = board[4 * r + c] ? Math.log2(board[4 * r + c]) : 0;
        const b = board[4 * (r + 1) + c] ? Math.log2(board[4 * (r + 1) + c]) : 0;
        if (a > b) monoUD[0] += b - a;
        else if (b > a) monoUD[1] += a - b;
      }
    }
    const monotonicity = Math.max(monoLR[0], monoLR[1]) + Math.max(monoUD[0], monoUD[1]);

    // 最大方塊位於左上角 (index 0) 加分
    const cornerBonus = maxIdx === 0 ? maxVal * 6 : (maxIdx === 3 || maxIdx === 12 || maxIdx === 15 ? maxVal * 1.5 : 0);

    return empty * 270 + monotonicity * 45 + smoothness * 12 + snakeScore * 0.6 + cornerBonus;
  }

  // 輕量級 Depth-2 Expectimax（只抽樣放入 2，計算時間極短 < 5ms）
  function expectimaxBestMove(board) {
    const validMoves = [];
    for (let i = 0; i < DIRS.length; i++) {
      const sim = simulateMove(board, DIRS[i]);
      if (sim.changed) validMoves.push({ dir: DIRS[i], sim });
    }
    if (validMoves.length === 0) return null;
    if (validMoves.length === 1) return validMoves[0].dir;

    let bestDir = validMoves[0].dir;
    let bestScore = -Infinity;

    for (let m = 0; m < validMoves.length; m++) {
      const afterPlayer = validMoves[m].sim.board;
      const empties = [];
      for (let i = 0; i < 16; i++) {
        if (!afterPlayer[i]) empties.push(i);
      }

      if (empties.length === 0) {
        const sc = evalBoard(afterPlayer);
        if (sc > bestScore) {
          bestScore = sc;
          bestDir = validMoves[m].dir;
        }
        continue;
      }

      // 抽樣最多 6 個空格放 2，兼顧速度與穩定度
      const step = empties.length > 6 ? Math.ceil(empties.length / 6) : 1;
      let total = 0;
      let samples = 0;

      for (let e = 0; e < empties.length; e += step) {
        const b2 = afterPlayer.slice();
        b2[empties[e]] = 2;

        let maxChild = -Infinity;
        let hasChildMove = false;
        for (let d = 0; d < DIRS.length; d++) {
          const sim2 = simulateMove(b2, DIRS[d]);
          if (sim2.changed) {
            hasChildMove = true;
            const sc = evalBoard(sim2.board);
            if (sc > maxChild) maxChild = sc;
          }
        }
        total += hasChildMove ? maxChild : evalBoard(b2) - 10000;
        samples++;
      }

      const avg = total / samples + validMoves[m].sim.mergeValue * 0.5;
      if (avg > bestScore) {
        bestScore = avg;
        bestDir = validMoves[m].dir;
      }
    }

    return bestDir;
  }

  // 快速結束模式：達標後盡快填滿棋盤結算
  function fastFinishMove(board) {
    let bestDir = null;
    let minEmpty = Infinity;
    let minMerges = Infinity;

    for (let i = 0; i < DIRS.length; i++) {
      const sim = simulateMove(board, DIRS[i]);
      if (!sim.changed) continue;
      if (
        sim.empty < minEmpty ||
        (sim.empty === minEmpty && sim.mergeCount < minMerges)
      ) {
        minEmpty = sim.empty;
        minMerges = sim.mergeCount;
        bestDir = DIRS[i];
      }
    }
    return bestDir;
  }

  function chooseNextMove(board, excludeDir) {
    const sum = boardSum(board);
    const dir = sum >= CFG.SAFE_SCORE ? fastFinishMove(board) : expectimaxBestMove(board);
    if (!dir) return null;
    if (excludeDir && dir === excludeDir) {
      // 若剛才的方向卡住，改選其他可用方向
      for (let i = 0; i < DIRS.length; i++) {
        if (DIRS[i] !== excludeDir && simulateMove(board, DIRS[i]).changed) {
          return DIRS[i];
        }
      }
    }
    return dir;
  }

  // ===== 浮動控制面板 UI =====
  const ui = {};

  function buildUI() {
    const style = document.createElement('style');
    style.id = 'gf2-auto-style';
    style.textContent = `
      #gf2-auto-panel {
        position: fixed;
        right: 16px;
        bottom: 16px;
        width: 300px;
        max-width: 90vw;
        background: rgba(20, 22, 28, 0.94);
        backdrop-filter: blur(10px);
        color: #f3f4f6;
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 12px;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans TC", sans-serif;
        font-size: 13px;
        z-index: 2147483647;
        overflow: hidden;
        user-select: none;
      }
      #gf2-auto-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 12px;
        background: rgba(255, 255, 255, 0.06);
        border-bottom: 1px solid rgba(255, 255, 255, 0.08);
        cursor: move;
      }
      #gf2-auto-title {
        font-weight: 600;
        font-size: 13.5px;
        letter-spacing: 0.3px;
        color: #fbbf24;
      }
      #gf2-auto-min-btn {
        background: transparent;
        border: none;
        color: #9ca3af;
        cursor: pointer;
        font-size: 14px;
        line-height: 1;
        padding: 2px 6px;
        border-radius: 4px;
      }
      #gf2-auto-min-btn:hover {
        background: rgba(255, 255, 255, 0.1);
        color: #fff;
      }
      #gf2-auto-body {
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      #gf2-auto-panel.minimized #gf2-auto-body {
        display: none;
      }
      .gf2-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
      }
      .gf2-label {
        color: #9ca3af;
        font-size: 12px;
      }
      .gf2-val {
        font-weight: 600;
        color: #f9fafb;
        text-align: right;
      }
      .gf2-status-badge {
        padding: 4px 8px;
        border-radius: 6px;
        background: rgba(251, 191, 36, 0.14);
        color: #fcd34d;
        font-size: 12px;
        font-weight: 500;
        word-break: break-word;
      }
      .gf2-controls {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      #gf2-target-input {
        width: 56px;
        padding: 5px 6px;
        border-radius: 6px;
        border: 1px solid rgba(255, 255, 255, 0.2);
        background: rgba(0, 0, 0, 0.35);
        color: #fff;
        font-size: 13px;
        text-align: center;
      }
      #gf2-toggle-btn {
        flex: 1;
        padding: 7px 12px;
        border: none;
        border-radius: 8px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        transition: opacity 0.15s, transform 0.1s;
        background: #fbbf24;
        color: #111827;
      }
      #gf2-toggle-btn.stop {
        background: #ef4444;
        color: #fff;
      }
      #gf2-toggle-btn:active {
        transform: scale(0.98);
      }
      .gf2-share-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .gf2-checkbox-label {
        display: flex;
        align-items: center;
        gap: 6px;
        color: #d1d5db;
        font-size: 12px;
        cursor: pointer;
      }
      #gf2-share-only-btn {
        padding: 4px 8px;
        border: 1px solid rgba(255, 255, 255, 0.18);
        border-radius: 6px;
        background: rgba(255, 255, 255, 0.08);
        color: #e5e7eb;
        font-size: 11.5px;
        cursor: pointer;
        white-space: nowrap;
      }
      #gf2-share-only-btn:hover:not(:disabled) {
        background: rgba(255, 255, 255, 0.15);
      }
      #gf2-share-only-btn:disabled,
      #gf2-share-checkbox:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      #gf2-log-list {
        max-height: 128px;
        overflow-y: auto;
        background: rgba(0, 0, 0, 0.3);
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 8px;
        padding: 6px 8px;
        font-size: 11.5px;
        line-height: 1.5;
        color: #d1d5db;
      }
      .gf2-log-item {
        border-bottom: 1px dashed rgba(255, 255, 255, 0.07);
        padding: 2px 0;
      }
      .gf2-log-item:last-child {
        border-bottom: none;
      }
    `;
    document.head.appendChild(style);

    const panel = document.createElement('div');
    panel.id = 'gf2-auto-panel';
    panel.innerHTML = `
      <div id="gf2-auto-header">
        <span id="gf2-auto-title">🍅 GF2 2048 自動</span>
        <button id="gf2-auto-min-btn" title="縮小/展開">－</button>
      </div>
      <div id="gf2-auto-body">
        <div class="gf2-status-badge" id="gf2-status">待機中</div>
        <div class="gf2-row">
          <span class="gf2-label">合格局數 (≥10磅)</span>
          <span class="gf2-val" id="gf2-progress">0 / 3</span>
        </div>
        <div class="gf2-row">
          <span class="gf2-label">本局分數 / 步數</span>
          <span class="gf2-val" id="gf2-score">0 (0.0 磅) · 0 步</span>
        </div>
        <div class="gf2-controls">
          <label class="gf2-label" for="gf2-target-input">目標</label>
          <input id="gf2-target-input" type="number" min="1" max="20" value="${CFG.TARGET_GAMES}" />
          <button id="gf2-toggle-btn">▶ 開始</button>
        </div>
        <div class="gf2-share-row">
          <label class="gf2-checkbox-label">
            <input id="gf2-share-checkbox" type="checkbox" ${CFG.DO_SHARE ? 'checked' : ''} />
            <span>完成後自動分享</span>
          </label>
          <button id="gf2-share-only-btn" type="button">🔗 只做分享任務</button>
        </div>
        <div id="gf2-log-list"><div class="gf2-log-item" style="color:#6b7280">尚無結算紀錄</div></div>
      </div>
    `;
    document.body.appendChild(panel);

    ui.panel = panel;
    ui.header = panel.querySelector('#gf2-auto-header');
    ui.minBtn = panel.querySelector('#gf2-auto-min-btn');
    ui.status = panel.querySelector('#gf2-status');
    ui.progress = panel.querySelector('#gf2-progress');
    ui.score = panel.querySelector('#gf2-score');
    ui.targetInput = panel.querySelector('#gf2-target-input');
    ui.toggleBtn = panel.querySelector('#gf2-toggle-btn');
    ui.shareCheckbox = panel.querySelector('#gf2-share-checkbox');
    ui.shareOnlyBtn = panel.querySelector('#gf2-share-only-btn');
    ui.logList = panel.querySelector('#gf2-log-list');

    // 縮小/展開
    ui.minBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.minimized = !state.minimized;
      ui.panel.classList.toggle('minimized', state.minimized);
      ui.minBtn.textContent = state.minimized ? '＋' : '－';
    });

    // 目標局數修改
    ui.targetInput.addEventListener('change', () => {
      const val = parseInt(ui.targetInput.value, 10);
      CFG.TARGET_GAMES = Number.isFinite(val) && val >= 1 ? Math.min(20, val) : 3;
      ui.targetInput.value = String(CFG.TARGET_GAMES);
      updateStatsUI();
    });

    // 開始 / 停止按鈕
    ui.toggleBtn.addEventListener('click', () => {
      if (state.running) {
        requestStop();
      } else {
        startAutomation();
      }
    });

    // 自動分享勾選框
    ui.shareCheckbox.addEventListener('change', () => {
      CFG.DO_SHARE = Boolean(ui.shareCheckbox.checked);
    });

    // 單獨執行分享任務按鈕
    ui.shareOnlyBtn.addEventListener('click', () => {
      if (!state.running) {
        runShareOnly();
      }
    });

    // 拖動面板（支援滑鼠與觸控）
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let origLeft = 0;
    let origTop = 0;

    const onStart = (clientX, clientY) => {
      dragging = true;
      const rect = panel.getBoundingClientRect();
      panel.style.left = rect.left + 'px';
      panel.style.top = rect.top + 'px';
      panel.style.right = 'auto';
      panel.style.bottom = 'auto';
      startX = clientX;
      startY = clientY;
      origLeft = rect.left;
      origTop = rect.top;
    };

    const onMove = (clientX, clientY) => {
      if (!dragging) return;
      const dx = clientX - startX;
      const dy = clientY - startY;
      const maxX = Math.max(0, window.innerWidth - panel.offsetWidth);
      const maxY = Math.max(0, window.innerHeight - panel.offsetHeight);
      panel.style.left = Math.min(maxX, Math.max(0, origLeft + dx)) + 'px';
      panel.style.top = Math.min(maxY, Math.max(0, origTop + dy)) + 'px';
    };

    const onEnd = () => { dragging = false; };

    ui.header.addEventListener('mousedown', (e) => {
      if (e.target === ui.minBtn) return;
      onStart(e.clientX, e.clientY);
    });
    window.addEventListener('mousemove', (e) => onMove(e.clientX, e.clientY));
    window.addEventListener('mouseup', onEnd);

    ui.header.addEventListener('touchstart', (e) => {
      if (e.target === ui.minBtn) return;
      const t = e.touches[0];
      onStart(t.clientX, t.clientY);
    }, { passive: true });
    window.addEventListener('touchmove', (e) => {
      if (!dragging) return;
      const t = e.touches[0];
      onMove(t.clientX, t.clientY);
    }, { passive: true });
    window.addEventListener('touchend', onEnd);
  }

  function setStatus(msg) {
    if (ui.status) ui.status.textContent = msg;
  }

  function updateStatsUI() {
    if (!ui.progress || !ui.score) return;
    ui.progress.textContent = `${state.qualifiedCount} / ${CFG.TARGET_GAMES}`;
    const weight = (Math.round(state.currentSum) / 10).toFixed(1);
    ui.score.textContent = `${state.currentSum} (${weight} 磅) · ${state.currentMoves} 步`;
  }

  function addLog(text) {
    state.logs.push(text);
    if (!ui.logList) return;
    ui.logList.innerHTML = '';
    for (let i = state.logs.length - 1; i >= 0; i--) {
      const div = document.createElement('div');
      div.className = 'gf2-log-item';
      div.textContent = state.logs[i];
      ui.logList.appendChild(div);
    }
  }

  function setRunningUI(running) {
    state.running = running;
    if (!ui.toggleBtn) return;
    if (running) {
      ui.toggleBtn.textContent = '■ 停止';
      ui.toggleBtn.classList.add('stop');
      ui.targetInput.disabled = true;
      if (ui.shareCheckbox) ui.shareCheckbox.disabled = true;
      if (ui.shareOnlyBtn) ui.shareOnlyBtn.disabled = true;
    } else {
      ui.toggleBtn.textContent = '▶ 開始';
      ui.toggleBtn.classList.remove('stop');
      ui.targetInput.disabled = false;
      if (ui.shareCheckbox) ui.shareCheckbox.disabled = false;
      if (ui.shareOnlyBtn) ui.shareOnlyBtn.disabled = false;
    }
  }

  function requestStop() {
    state.stopRequested = true;
    setStatus('正在停止...');
  }

  // ===== 自動化主流程 =====
  async function ensureOnGamePage() {
    if (getVm()) return getVm();

    setStatus('正在前往遊戲頁...');
    const router = findVueRouter();
    if (router && typeof router.push === 'function') {
      const region = getRegionFromPath();
      try {
        router.push(`/${region}/game`);
      } catch (_) {
        // 忽略重複導航錯誤
      }
    }

    const deadline = Date.now() + 10000;
    while (Date.now() < deadline && !state.stopRequested) {
      const vm = getVm();
      if (vm) return vm;
      await sleep(250);
    }
    return null;
  }

  // ===== 分享活動連結任務 =====
  async function doShareTask(vm) {
    let targetVm = vm || getVm();
    if (!targetVm) {
      targetVm = await ensureOnGamePage();
    }
    if (!targetVm) {
      setStatus('請先登入並進入活動頁');
      addLog('❌ 找不到遊戲畫面，無法執行分享任務');
      return false;
    }

    setStatus('正在執行分享任務...');
    try {
      const shareBtn = findVisible('.btn-icon-tryagain');
      if (shareBtn) {
        shareBtn.click();
      } else if (typeof targetVm.taskShareClick === 'function') {
        targetVm.taskShareClick();
      }
    } catch (_) {
      // 忽略剪貼簿權限例外，改由後方 timeout fallback 處理
    }

    // 輪詢 taskShareShow，最多等 2 秒確認原生複製與分享流程是否成功
    let sharedShown = false;
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline) {
      if (targetVm.taskShareShow) {
        sharedShown = true;
        break;
      }
      await sleep(100);
    }

    if (!sharedShown && typeof targetVm.getTaskShare === 'function') {
      try {
        targetVm.getTaskShare();
        addLog('已直接呼叫分享任務');
      } catch (err) {
        addLog(`⚠ 直接呼叫分享任務失敗: ${err && err.message ? err.message : err}`);
      }
    }

    await sleep(1000);
    if (targetVm.taskShareShow) {
      if (typeof targetVm.taskShareReturnClick === 'function') {
        targetVm.taskShareReturnClick();
      } else {
        targetVm.taskShareShow = false;
      }
    }

    setStatus('分享任務已觸發');
    addLog('🔗 分享任務已觸發，請到任務中心確認');
    return true;
  }

  async function runShareOnly() {
    if (state.running) return;
    state.stopRequested = false;
    setRunningUI(true);
    try {
      const vm = getVm() || await ensureOnGamePage();
      if (state.stopRequested) {
        setStatus('已停止');
        return;
      }
      if (!vm) {
        setStatus('請先登入並進入活動頁');
        addLog('❌ 找不到遊戲畫面，請先登入後再試');
        return;
      }
      const ok = await doShareTask(vm);
      if (ok) {
        setStatus('分享完成 ✅');
      }
    } catch (err) {
      console.error('[GF2-Auto]', err);
      setStatus('分享發生錯誤，請查看 Console');
      addLog(`❌ 分享錯誤: ${err && err.message ? err.message : err}`);
    } finally {
      setRunningUI(false);
    }
  }

  async function ensureStarted(vm) {
    if (vm.hasStarted) return true;

    // 關閉開始對話框並觸發倒數
    if (vm.showStartDialog) {
      setStatus('點擊開始遊戲...');
      const startBtn = findVisible('.start-dialog .btn-icon-start-game-yellow');
      if (startBtn) {
        startBtn.click();
      } else if (typeof vm.startGame === 'function') {
        vm.startGame();
      }
      await sleep(150);
    }

    if (!vm.hasStarted && vm.countdownNumber == null && typeof vm.startGame === 'function') {
      vm.startGame();
    }

    setStatus('等待 3 秒倒數...');
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline && !state.stopRequested) {
      if (vm.hasStarted) return true;
      await sleep(150);
    }
    return Boolean(vm.hasStarted);
  }

  function dispatchMove(vm, dir) {
    if (typeof vm.move === 'function') {
      vm.move(dir);
      return;
    }
    // Fallback：觸發鍵盤事件
    const key = DIR_KEY[dir];
    if (key) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    }
  }

  async function playOneGame(vm) {
    state.currentMoves = 0;
    let lastBoardStr = vm.board.join(',');
    let stuckPolls = 0;
    let excludeDir = null;

    while (!state.stopRequested) {
      // 檢查是否結算
      const overOverlay = findVisible('.game-over-overlay');
      if (vm.gameOver || overOverlay) {
        return true;
      }

      // 等待動畫結束
      if (vm.isAnimating) {
        await sleep(30);
        continue;
      }

      // 若遊戲因異常回到未開始狀態，嘗試重啟
      if (!vm.hasStarted) {
        const ok = await ensureStarted(vm);
        if (!ok) return false;
      }

      const curBoard = vm.board.slice();
      const curBoardStr = curBoard.join(',');
      if (curBoardStr === lastBoardStr && state.currentMoves > 0) {
        stuckPolls++;
        if (stuckPolls >= 50) {
          addLog(`⚠ 偵測到板面停滯 (${stuckPolls} 次輪詢)，嘗試改用鍵盤方向鍵`);
          const altDir = chooseNextMove(curBoard, excludeDir);
          if (altDir) {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: DIR_KEY[altDir], bubbles: true }));
            excludeDir = altDir;
          }
          stuckPolls = 0;
          await sleep(150);
          continue;
        }
      } else {
        stuckPolls = 0;
        excludeDir = null;
        lastBoardStr = curBoardStr;
      }

      state.currentSum = boardSum(curBoard);
      updateStatsUI();

      const modeTag = state.currentSum >= CFG.SAFE_SCORE ? '快速結算' : '衝分中';
      setStatus(`第 ${state.attemptCount + 1} 局遊玩中（${modeTag}）`);

      const dir = chooseNextMove(curBoard, excludeDir);
      if (!dir) {
        // 理論上無法移動時遊戲會於 finishMove 觸發結算，稍微等候
        await sleep(120);
        if (vm.gameOver || findVisible('.game-over-overlay')) return true;
        stuckPolls++;
        if (stuckPolls >= 30) return false;
        continue;
      }

      dispatchMove(vm, dir);
      state.currentMoves++;
      updateStatsUI();

      await sleep(CFG.MOVE_DELAY);
    }

    return false;
  }

  async function startAutomation() {
    if (state.running) return;
    state.stopRequested = false;
    state.qualifiedCount = 0;
    state.attemptCount = 0;
    state.currentMoves = 0;
    state.currentSum = 0;
    state.logs = [];
    if (ui.logList) ui.logList.innerHTML = '';

    setRunningUI(true);
    updateStatsUI();

    try {
      const vm = await ensureOnGamePage();
      if (state.stopRequested) {
        setStatus('已停止');
        return;
      }
      if (!vm) {
        setStatus('請先登入並進入活動頁');
        addLog('❌ 找不到遊戲畫面，請先登入後再按開始');
        return;
      }

      while (
        !state.stopRequested &&
        state.qualifiedCount < CFG.TARGET_GAMES &&
        state.attemptCount < CFG.MAX_ATTEMPTS
      ) {
        // 若上一局還停留在結算畫面，先重開新一局
        if (vm.gameOver || findVisible('.game-over-overlay')) {
          const retryBtn = findVisible('.have-btn');
          if (retryBtn) {
            retryBtn.click();
          } else if (typeof vm.newGame === 'function') {
            vm.newGame();
          }
          await sleep(1000);
        }

        const started = await ensureStarted(vm);
        if (!started || state.stopRequested) {
          if (!state.stopRequested) {
            setStatus('無法開始遊戲，請確認頁面狀態');
            addLog('❌ 開始遊戲逾時');
          }
          break;
        }

        const finished = await playOneGame(vm);
        if (state.stopRequested) break;
        if (!finished) {
          addLog('⚠ 本局未能正常結算，中止任務');
          setStatus('發生異常已中止');
          break;
        }

        // 等待 API 回傳 taskPlayGameInfo 填入
        setStatus('結算中，等待伺服器紀錄...');
        await sleep(800);

        state.attemptCount++;
        const finalSum = vm.score > 0 ? vm.score : boardSum(vm.board);
        const weight = vm.tomatoCount != null ? vm.tomatoCount : Math.round(finalSum) / 10;
        const percent = vm.taskPlayGameInfo && vm.taskPlayGameInfo.percent != null
          ? String(vm.taskPlayGameInfo.percent)
          : '--';

        state.currentSum = finalSum;
        const passed = finalSum >= CFG.MIN_SCORE;
        if (passed) state.qualifiedCount++;

        const apiWarn = percent === '--' ? ' ⚠(API異常，請到任務中心核對)' : ` (超越 ${percent}%)`;
        const icon = passed ? '✅' : '❌';
        addLog(`${icon} 第 ${state.attemptCount} 局：${finalSum} 分 / ${weight} 磅${apiWarn}`);
        updateStatsUI();

        if (state.qualifiedCount >= CFG.TARGET_GAMES) {
          if (CFG.DO_SHARE) {
            await doShareTask(vm);
            setStatus('完成 ✅（含分享）');
          } else {
            setStatus('完成 ✅');
          }
          break;
        }

        if (state.attemptCount >= CFG.MAX_ATTEMPTS) {
          setStatus(`已達上限 ${CFG.MAX_ATTEMPTS} 局，停止`);
          break;
        }

        // 準備下一局
        setStatus('準備下一局...');
        const haveBtn = findVisible('.have-btn');
        if (haveBtn) {
          haveBtn.click();
        } else if (typeof vm.newGame === 'function') {
          vm.newGame();
        }
        await sleep(1000);
      }

      if (state.stopRequested) {
        setStatus('已停止');
      }
    } catch (err) {
      console.error('[GF2-Auto]', err);
      setStatus('發生錯誤，請查看 Console');
      addLog(`❌ 錯誤: ${err && err.message ? err.message : err}`);
    } finally {
      setRunningUI(false);
    }
  }

  // 初始化 UI 並掛載全域參照
  buildUI();
  window.__gf2Auto = {
    start: startAutomation,
    stop: requestStop,
    showPanel: () => {
      state.minimized = false;
      if (ui.panel) {
        ui.panel.style.display = 'block';
        ui.panel.classList.remove('minimized');
      }
      if (ui.minBtn) ui.minBtn.textContent = '－';
    }
  };
})();
