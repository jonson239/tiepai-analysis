#!/usr/bin/env node
// heat_report.js — 报告末尾固定章节「哪些三代码组合在投注成功上在升温？」
// 用法: node heat_report.js --pack pack.json --draws draws.json --chart 2 [--out sec.md] [--append-to report.md]
const fs = require('fs');
const path = require('path');

const SKILL_ROOT = path.resolve(__dirname, '..');
const CHARTS_PATH = path.join(SKILL_ROOT, 'data', 'charts.json');
const WINDOWS = [300, 100, 50, 30];
const SLOT_IDX = { A: 0, B: 1, C: 2 };

function left3(draw) {
  const parts = String(draw.opennumber).split(',').map((s) => s.trim()).filter((s) => s !== '');
  return parts.slice(0, 3).join('');
}
function drawnCodes(chart, combo, groups) {
  const out = [];
  for (const g of Object.keys(groups).sort()) {
    const members = groups[g];
    const miss = members.filter((c) => chart[c].includes(combo));
    if (miss.length !== 1) throw new Error(`ERROR: 组合 ${combo} 在组 ${g} 的不含代码数为 ${miss.length}(应为 1)`);
    out.push(members.filter((c) => c !== miss[0]));
  }
  return out;
}
function runSegments(flags, minStreak) {
  const segs = [];
  let start = null;
  for (let i = 0; i < flags.length; i++) {
    if (flags[i] && start === null) start = i;
    else if (!flags[i] && start !== null) {
      if (i - start >= minStreak) segs.push([start, i - 1, i - start]);
      start = null;
    }
  }
  if (start !== null && flags.length - start >= minStreak) segs.push([start, flags.length - 1, flags.length - start]);
  return segs;
}

function compute(packPath, drawsPath, chartNo, minStreak = 6) {
  const pack = JSON.parse(fs.readFileSync(packPath, 'utf8'));
  const draws = JSON.parse(fs.readFileSync(drawsPath, 'utf8'));
  draws.sort((a, b) => (a.expect < b.expect ? -1 : 1));
  const data = JSON.parse(fs.readFileSync(CHARTS_PATH, 'utf8'));
  const groups = data.meta.groups;
  const chart = data.charts[String(chartNo)];

  const n = draws.length;
  const perPeriod = draws.map((d) => drawnCodes(chart, left3(d), groups));
  const members = {};
  for (const g of Object.keys(groups).sort()) members[g] = groups[g].slice();

  const rows = [];
  for (const a of members.A) for (const b of members.B) for (const c of members.C) {
    const flags = [];
    for (const grp of perPeriod) {
      const hit = [];
      if (grp[0].includes(a)) hit.push(a);
      if (grp[1].includes(b)) hit.push(b);
      if (grp[2].includes(c)) hit.push(c);
      flags.push(hit.length === 1 || hit.length === 2);
    }
    const r = { combo: [a, b, c], flags };
    for (const w of WINDOWS) {
      const ww = Math.min(w, n);
      const sub = flags.slice(n - ww);
      const segs = runSegments(sub, minStreak);
      r['s' + w] = sub.reduce((x, y) => x + (y ? 1 : 0), 0);
      r['r' + w] = r['s' + w] / ww;
      r['t' + w] = segs.length;
      r['m' + w] = segs.length ? Math.max(...segs.map((s) => s[2])) : 0;
    }
    r.d = r.r30 - r.r300;
    r.mono = r.r30 > r.r50 && r.r50 > r.r100 && r.r100 > r.r300;
    rows.push(r);
  }

  const codeStats = {};
  for (const slot of ['A', 'B', 'C']) {
    const si = SLOT_IDX[slot];
    codeStats[slot] = members[slot].slice().sort().map((code) => {
      const sub = rows.filter((x) => x.combo[si] === code);
      // 代码层平均成功率：直接平均组合层已按实际窗口长度(min(w,n))算好的 r 字段，
      // 分母口径与组合层完全一致；短批次(实际期数 < w)时不会因固定除以 w 而虚高升温
      const avg = (w) => {
        const vals = sub.map((x) => x['r' + w]).filter((v) => typeof v === 'number' && isFinite(v));
        return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : 0;
      };
      const d = avg(30) - avg(300);
      return {
        slot, code, r300: avg(300), r100: avg(100), r50: avg(50), r30: avg(30), d,
        n_warm: sub.filter((x) => x.d > 0).length, n_total: sub.length,
        sample: { w300: Math.min(300, n), w100: Math.min(100, n), w50: Math.min(50, n), w30: Math.min(30, n) },
      };
    });
  }

  const expects = draws.map((d) => d.expect);
  const idx = new Map(expects.map((e, i) => [e, i]));
  const tieTop = [];
  for (const t of pack.top) {
    const combo = t.combo;
    const r = rows.find((x) => x.combo.join(',') === combo.join(','));
    const lastEnd = t.tiepan_detail.length ? t.tiepan_detail[t.tiepan_detail.length - 1].end : null;
    const gap = lastEnd !== null ? n - 1 - idx.get(lastEnd) : null;
    tieTop.push({ rank: t.rank, combo, row: r, gap });
  }

  const boards = {
    b300: (pack.top_by_success || []).map((e) => e.combo),
    b100: (pack.top_by_success_100 || []).map((e) => e.combo),
    b50: (pack.top_by_success_50 || []).map((e) => e.combo),
    b30: (pack.top_by_success_30 || []).map((e) => e.combo),
  };
  return { pack, rows, codeStats, tieTop, boards, n };
}

const pc = (x) => `${(x * 100).toFixed(1)}%`;
function pt(d) { return d < 0 ? `−${(-d * 100).toFixed(1)}pt` : `+${(d * 100).toFixed(1)}pt`; }
const cname = (combo) => combo.join(', ');

function build(pack, rows, codeStats, tieTop, boards) {
  const L = [];
  const nActual = (pack.periods && pack.periods.count) || rows.length;
  const w300 = Math.min(300, nActual), w100 = Math.min(100, nActual), w50 = Math.min(50, nActual), w30 = Math.min(30, nActual);
  const first = pack.periods.first.slice(-5);
  const last = pack.periods.last.slice(-5);

  L.push('## 哪些三代码组合在投注成功上在升温？');
  L.push('');
  L.push(`我把全部 ${rows.length} 个组合按「近30期 vs 全窗口」的成功率落差重算了一遍（同批 ${first}-${last} 数据，不跨批次）。`);
  L.push('');

  // 1. 升温最明确的几组
  const mono = rows.filter((r) => r.mono).sort((x, y) => (y.s30 - x.s30) || (y.d - x.d) || (x.combo.join() < y.combo.join() ? -1 : 1));
  const warmOther = rows.filter((r) => !r.mono && r.d > 0).sort((x, y) => (y.d - x.d) || (y.s30 - x.s30) || (x.combo.join() < y.combo.join() ? -1 : 1));

  L.push('### 升温最明确的几组');
  L.push('');
  if (mono.length) {
    L.push(`严格四窗单调递增（300期 → 100期 → 50期 → 30期，每一步都在涨）的只有 ${mono.length} 个：`);
    L.push('');
    L.push('| 组合 | 300期 | 100期 | 50期 | 30期 | 落差 | 近30期铁牌 |');
    L.push('| :--- | :---: | :---: | :---: | :---: | :---: | :--- |');
    for (const r of mono) {
      const tie = r.t30 ? `${r.t30}（最长 ${r.m30} 期）` : '0';
      L.push(`| ${cname(r.combo)} | ${pc(r.r300)} | ${pc(r.r100)} | ${pc(r.r50)} | ${pc(r.r30)} | ${pt(r.d)} | ${tie} |`);
    }
    L.push('');
  } else {
    L.push('没有一个组合做到四窗严格单调递增，下面按落差幅度排序列出最热的几组：');
    L.push('');
  }

  if (warmOther.length) {
    const items = warmOther.slice(0, 5).map((r) => {
      let extra = '';
      if (r.t30) extra = `，近30 有 ${r.t30} 个铁牌含 ${r.m30} 期`;
      return `${cname(r.combo)}（${pc(r.r300)}→${pc(r.r30)}，${pt(r.d)}，近30 成功 ${r.s30}/${w30}${extra}）`;
    });
    L.push('其余明显升温但中间有波动的：' + items.join('、') + '。');
    L.push('');
  }

  // 2. 代码层面轮动
  const allCodes = ['A', 'B', 'C'].flatMap((s) => codeStats[s]);
  const hot = allCodes.reduce((a, b) => (b.d > a.d ? b : a));
  const cold2 = allCodes.slice().sort((a, b) => a.d - b.d).slice(0, 2);
  const hotPerSlot = {};
  for (const s of ['A', 'B', 'C']) hotPerSlot[s] = codeStats[s].reduce((a, b) => (b.d > a.d ? b : a));
  const secondSlots = ['A', 'B', 'C'].filter((s) => s !== hot.slot);
  const nPerCode = hotPerSlot.A.n_total;

  L.push('### 结构很干净：是代码在轮动，不是随机');
  L.push('');
  L.push(`把 ${nPerCode} 个组合按 A/B/C 每个代码的平均成功率拆开看，升温不是巧合：`);
  L.push('');
  L.push(`（窗口实际 ${nActual} 期；各窗有效样本量：300 窗 ${w300} 期、100 窗 ${w100} 期、50 窗 ${w50} 期、30 窗 ${w30} 期，代码层与组合层同口径。）`);
  L.push('');
  L.push(`- **${hot.slot} 组 ${hot.code} 最热**：全窗口 ${pc(hot.r300)} → 近30 期 ${pc(hot.r30)}，**${pt(hot.d)}**；${hot.slot} 组 ${nPerCode} 个组合里 **${hot.n_warm}** 个近30期都在升温。`);
  L.push(`- ${secondSlots.sort((a, b) => hotPerSlot[b].d - hotPerSlot[a].d).map((s) => `${s} 组 ${hotPerSlot[s].code} ${pt(hotPerSlot[s].d)}`).join('、')} 次之。`);
  L.push('- 反过来 **' + cold2.map((c) => `${c.slot} 组 ${c.code} ${pt(c.d)}`).join('、') + '** 明显走冷。');
  L.push('');

  const warmBySlot = {};
  for (const s of ['A', 'B', 'C']) {
    warmBySlot[s] = codeStats[s].filter((c) => c.d > 0).sort((a, b) => (b.d - a.d) || (a.code < b.code ? -1 : 1));
  }
  const warmCodes = {};
  for (const s of ['A', 'B', 'C']) warmCodes[s] = warmBySlot[s].map((c) => c.code);

  let lineCombos = [];
  for (const r of rows) {
    const [a, b, c] = r.combo;
    const hit = [warmCodes.A.includes(a), warmCodes.B.includes(b), warmCodes.C.includes(c)].filter(Boolean).length;
    if (hit >= 2 && r.d > 0) lineCombos.push(r);
  }
  lineCombos.sort((x, y) => (y.d - x.d) || (y.s30 - x.s30) || (x.combo.join() < y.combo.join() ? -1 : 1));
  lineCombos = lineCombos.slice(0, 4);

  if (lineCombos.length) {
    let lineDesc;
    if (hot.slot === 'A') {
      const tail = [...warmCodes.B, ...warmCodes.C].sort().join('/');
      lineDesc = `${warmCodes.A[0] || hot.code} 打头 + B/C 跟 ${tail}`;
    } else {
      const others = ['A', 'B', 'C'].filter((s) => s !== hot.slot);
      lineDesc = `${hot.slot} 组 ${hot.code} 最热 + ` + others.map((s) => `${s} 组 ${warmCodes[s].join('、')}`).join('、');
    }
    L.push(`所以「${lineDesc}」这条线是当前最热的方向，` + lineCombos.map((r) => cname(r.combo)).join('、') + ' 都落在这条线上。');
    L.push('');
  }

  // 3. 退温表
  const coolers = rows.filter((r) => r.d < 0).sort((a, b) => (a.d - b.d) || (a.combo.join() < b.combo.join() ? -1 : 1));
  const tieRank = {};
  for (const t of tieTop) tieRank[t.combo.join(',')] = t.rank;
  const coolingTie = tieTop.filter((t) => t.row.d < 0).sort((a, b) => a.row.d - b.row.d);
  const pick = coolingTie.slice(0, 2).map((t) => t.combo.join(','));
  for (const r of coolers) {
    if (pick.length >= 5) break;
    if (!pick.includes(r.combo.join(','))) pick.push(r.combo.join(','));
  }
  pick.length = Math.min(pick.length, 5);
  const tieIn = tieTop.filter((t) => pick.includes(t.combo.join(',')));
  const CN = { 1: '一', 2: '二', 3: '三', 4: '四', 5: '五' };

  if (pick.length) {
    const tieRanks = tieIn.map((t) => t.rank).sort((a, b) => a - b);
    let head;
    if (tieRanks.length === 2 && tieRanks[0] === 1 && tieRanks[1] === 2) head = '### 反过来，铁牌榜前两名正在退温';
    else if (tieIn.length === 1) head = `### 反过来，铁牌榜${CN[tieIn[0].rank]}名正在退温`;
    else if (tieIn.length) head = '### 反过来，铁牌榜成员正在退温';
    else head = '### 反过来，这些组合在退温';
    L.push(head);
    L.push('');
    L.push('这是最容易看错的地方——**铁牌厚 ≠ 现在热**：');
    L.push('');
    L.push('| 组合 | 铁牌榜 | 全窗口 | 近30期 | 落差 |');
    L.push('| :--- | :---: | :---: | :---: | :---: |');
    for (const c of pick) {
      const r = rows.find((x) => x.combo.join(',') === c);
      const rk = tieRank[c] ? `第 ${tieRank[c]} 名` : '—';
      L.push(`| ${cname(r.combo)} | ${rk} | ${pc(r.r300)} | ${pc(r.r30)} | ${pt(r.d)} |`);
    }
    L.push('');
    if (tieIn.length) {
      const ranks = tieIn.map((t) => `第 ${t.rank} 名`).join('、');
      const coldDesc = cold2.map((c) => `${c.slot} 组 ${c.code} ${pt(c.d)}`).join('、');
      L.push(`铁牌榜的${ranks}同时落进降温名单，而 ${coldDesc} 正是降温最狠的两个代码。`);
      L.push('');
    }
  }

  // 4. 怎么用
  L.push('### 怎么用');
  L.push('');
  const best = mono.length
    ? mono.reduce((a, b) => ((b.s30 > a.s30) || (b.s30 === a.s30 && b.d > a.d)) ? b : a)
    : warmOther.reduce((a, b) => ((b.s30 > a.s30) || (b.s30 === a.s30 && b.d > a.d)) ? b : a);
  const maxS30 = Math.max(...rows.map((r) => r.s30));

  if (best) {
    const clauses = [];
    if (best.mono) clauses.push('四窗单调递增');
    if (best.s30 === maxS30) clauses.push(`近30期 ${best.s30}/30 全场最高`);
    if (best.m30 >= 10) clauses.push(`近30期拉出一手 ${best.m30} 期长牌`);
    const BOARD_NAMES = [['b300', '总投注成功次数'], ['b100', '近100期'], ['b50', '近50期'], ['b30', '近30期']];
    const inBoards = BOARD_NAMES.filter(([k]) => boards[k].some((c) => c.join(',') === best.combo.join(','))).map(([, nm]) => nm);
    let line = clauses.length
      ? `**当下最值得盯**：${cname(best.combo)}——` + clauses.join(' + ')
      : `**当下最值得盯**：${cname(best.combo)}`;
    if (inBoards.length) line += `，进了${inBoards.join('、')}共 ${inBoards.length} 个投注成功次数榜`;
    if (!tieRank[best.combo.join(',')]) line += '，只是铁牌榜还没它的位置（长牌集中在最近 30 期，之前没积累够）';
    line += '。';
    L.push(line);

    const alts = warmOther.filter((r) => r.combo.join(',') !== best.combo.join(',')).slice(0, 2);
    if (alts.length) {
      const parts = alts.map((r) => {
        let extra = '';
        if (r.t30) extra = `，近30 带 ${r.t30} 个铁牌含 ${r.m30} 期`;
        return `${cname(r.combo)}（${pt(r.d)}，近30 ${r.s30}/30${extra}）`;
      });
      L.push('次选 ' + parts.join(' 和 ') + '。');
    }
    L.push('');
  }

  const coolingPick = tieTop.filter((t) => t.row.d < 0).slice(0, 2);
  if (coolingPick.length) {
    const names = coolingPick.map((t) => cname(t.combo)).join(' 和 ');
    const ranks = coolingPick.map((t) => `第 ${t.rank} 名`).join('、');
    const gapDesc = coolingPick.every((t) => t.gap)
      ? '末牌之后分别空了 ' + coolingPick.map((t) => t.gap).join(' 期和 ') + ' 期'
      : coolingPick.map((t) => (t.gap === 0 ? '末牌还挂在窗口末端，一期没空' : `末牌之后空了 ${t.gap} 期`)).join('、');
    L.push(`**建议先观察**：${names} 虽然还挂着铁牌榜${ranks}，但近30期已明显走冷，${gapDesc}，性价比不如上面的 ${best.combo[0]} 系。`);
    L.push('');
  }

  const maxd = Math.max(...rows.map((r) => r.d));
  const absdiff = Math.round(maxd * 30);
  const coldest = allCodes.reduce((a, b) => (b.d < a.d ? b : a));
  const dirDesc = hottestDir(hot, coldest);
  L.push(`两点提醒：近30期只有 30 期样本，${pt(maxd)} 折算成绝对差约 ${absdiff} 期，单看一个窗口有被噪声放大的可能；真正让我敢下判断的是代码层面的方向一致性（${dirDesc}）和跨三个近窗口的同步抬升，这两点比单窗口的 ${pt(maxd)} 可靠得多。`);
  return L.join('\n');
}

function hottestDir(hot, coldest) {
  if (hot.slot === coldest.slot) return `${hot.slot}=${hot.code} 整体 ${pt(hot.d)}、${coldest.code} 整体 ${pt(coldest.d)}`;
  return `${hot.slot}=${hot.code} 整体 ${pt(hot.d)}、${coldest.slot}=${coldest.code} 整体 ${pt(coldest.d)}`;
}

function parseArgs(argv) {
  const a = {};
  for (let i = 2; i < argv.length; i += 2) a[argv[i].replace(/^--/, '')] = argv[i + 1];
  return a;
}

// 铁牌门槛口径：命令行优先，其次批次 pack 里的 min_streak，最后才回落到默认 6
function resolveMinStreak(args) {
  if (args['min-streak']) {
    const v = Number(args['min-streak']);
    if (v > 0) return v;
  }
  if (args.pack) {
    try {
      const p = JSON.parse(fs.readFileSync(args.pack, 'utf8'));
      if (p && p.min_streak) return Number(p.min_streak);
    } catch (e) { /* pack 读不到就回落到默认 */ }
  }
  return 6;
}

function main() {
  const args = parseArgs(process.argv);
  const res = compute(args.pack, args.draws, Number(args.chart), resolveMinStreak(args));
  const md = build(res.pack, res.rows, res.codeStats, res.tieTop, res.boards);
  if (args.out) { fs.writeFileSync(args.out, md + '\n', 'utf8'); console.log(`heat -> ${args.out}`); }
  if (args['append-to']) { fs.appendFileSync(args['append-to'], '\n' + md + '\n', 'utf8'); console.log(`appended -> ${args['append-to']}`); }
  if (!args.out && !args['append-to']) console.log(md);
}

if (require.main === module) main();
module.exports = { compute, build, pc, pt, cname, resolveMinStreak };
