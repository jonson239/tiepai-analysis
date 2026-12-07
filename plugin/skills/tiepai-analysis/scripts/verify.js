#!/usr/bin/env node
// verify.js — 独立复算并逐格对账报告文本
// 用法: node verify.js <report.md> <draws.json> --chart N [--period-style short]
const fs = require('fs');
const path = require('path');

const SKILL_ROOT = path.resolve(__dirname, '..');
const CHARTS_PATH = path.join(SKILL_ROOT, 'data', 'charts.json');
const DEFAULT_MIN_STREAK = 6;

// 铁牌门槛口径：命令行 --min-streak 优先，其次 --pack 里的 min_streak，最后回落默认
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
  return DEFAULT_MIN_STREAK;
}

function left3(draw) {
  return String(draw.opennumber).split(',').map((s) => s.trim()).filter((s) => s !== '').slice(0, 3).join('');
}
function drawnCodes(chart, combo, groups) {
  const out = [];
  for (const g of Object.keys(groups).sort()) {
    const members = groups[g];
    const miss = members.filter((c) => chart[c].includes(combo));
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
function windowStats(flags, minStreak) {
  const segs = runSegments(flags, minStreak);
  return { success: flags.reduce((a, b) => a + (b ? 1 : 0), 0), tiepan: segs.length, longest: segs.length ? Math.max(...segs.map((s) => s[2])) : 0 };
}

function parseArgs(argv) {
  const a = { _: [] };
  for (let i = 2; i < argv.length; i++) {
    const t = argv[i];
    if (t.startsWith('--')) a[t.replace(/^--/, '')] = argv[i + 1];
    else a._.push(t);
  }
  return a;
}

function main() {
  const args = parseArgs(process.argv);
  const reportPath = args._[0];
  const drawsPath = args._[1];
  const chartNo = Number(args.chart);
  const pstyle = args['period-style'] || 'short';
  const MIN_STREAK = resolveMinStreak(args);

  const text = fs.readFileSync(reportPath, 'utf8');
  const draws = JSON.parse(fs.readFileSync(drawsPath, 'utf8'));
  draws.sort((a, b) => (a.expect < b.expect ? -1 : 1));
  const data = JSON.parse(fs.readFileSync(CHARTS_PATH, 'utf8'));
  const groups = data.meta.groups;
  const chart = data.charts[String(chartNo)];
  const n = draws.length;
  const P = (s) => (pstyle === 'short' ? s.slice(-5) : s);

  const perPeriod = draws.map((d) => drawnCodes(chart, left3(d), groups));
  const members = {};
  for (const g of Object.keys(groups).sort()) members[g] = groups[g].slice();

  const combos = [];
  for (const a of members.A) for (const b of members.B) for (const c of members.C) combos.push([a, b, c]);
  const calc = {};
  for (const combo of combos) {
    const flags = [], hits = [];
    for (const grp of perPeriod) {
      const hit = [];
      if (grp[0].includes(combo[0])) hit.push(combo[0]);
      if (grp[1].includes(combo[1])) hit.push(combo[1]);
      if (grp[2].includes(combo[2])) hit.push(combo[2]);
      hits.push(hit);
      flags.push(hit.length === 1 || hit.length === 2);
    }
    const segs = runSegments(flags, MIN_STREAK);
    const windows = {};
    for (const w of [300, 100, 50, 30]) {
      const ww = Math.min(w, n);
      windows[w] = windowStats(flags.slice(n - ww), MIN_STREAK);
    }
    calc[combo.join(',')] = {
      combo, flags, hits, success: flags.reduce((x, y) => x + (y ? 1 : 0), 0),
      segs, windows,
      longest: segs.length ? Math.max(...segs.map((s) => s[2])) : 0,
    };
  }

  // 固定三段，与 tiepan.js 的 segmentBounds 口径一致（短批次时后段为空段但仍占一列）
  const segsBounds = [];
  const frontEnd = Math.min(100, n), midEnd = Math.min(200, n);
  segsBounds.push(['前段', 0, frontEnd]);
  segsBounds.push(['中段', frontEnd, midEnd]);
  segsBounds.push(['后段', midEnd, n]);

  const fails = [];
  const check = (cond, msg) => { if (!cond) fails.push(msg); };

  // 1. 铁牌榜（9 列）
  const lines = text.split('\n');
  const rows9 = lines.filter((l) => /^\|\s*\d+\s*\|/.test(l) && l.trim().replace(/^\||\|$/g, '').split('|').length === 9);
  check(rows9.length === 5, `铁牌榜应为 5 行，实际 ${rows9.length}`);
  rows9.forEach((line, i) => {
    const c = line.trim().replace(/^\||\|$/g, '').split('|').map((s) => s.trim());
    const key = c[1].replace(/\s+/g, '');
    const r = calc[key];
    check(!!r, `铁牌榜第 ${i + 1} 行组合 ${key} 不存在`);
    if (!r) return;
    check(Number(c[2]) === r.segs.length, `铁牌榜 ${key} 铁牌数 ${c[2]} ≠ ${r.segs.length}`);
    check(Number(c[3]) === r.success, `铁牌榜 ${key} 总成功期 ${c[3]} ≠ ${r.success}`);
    check(Number(c[4]) === r.longest, `铁牌榜 ${key} 单次最长 ${c[4]} ≠ ${r.longest}`);
    const sc = segsBounds.map(([, s, e]) => r.segs.filter((x) => s <= x[0] && x[0] < e).length);
    check(Number(c[5]) === sc[0] && Number(c[6]) === sc[1] && Number(c[7]) === sc[2],
      `铁牌榜 ${key} 三段 ${c[5]}/${c[6]}/${c[7]} ≠ ${sc.join('/')}`);
  });

  // 2. 四张 6 列表
  const boards = [[300, '300期总投注成功次数'], [100, '近100期投注成功次数'], [50, '近50期投注成功次数'], [30, '近30期投注成功次数']];
  for (const [w, title] of boards) {
    const idx = lines.findIndex((l) => l.includes(`📊 ${title}`));
    check(idx >= 0, `缺少表 ${title}`);
    if (idx < 0) continue;
    const rows6 = [];
    for (let i = idx + 1; i < lines.length && rows6.length < 5; i++) {
      if (!lines[i].startsWith('|')) { if (rows6.length) break; else continue; }
      const cells = lines[i].trim().replace(/^\||\|$/g, '').split('|').map((s) => s.trim());
      if (cells.length !== 6) break;
      if (!/^\d+$/.test(cells[0])) continue;
      rows6.push(cells);
    }
    check(rows6.length === 5, `${title} 应为 5 行，实际 ${rows6.length}`);
    rows6.forEach((c, i) => {
      const key = c[1].replace(/\s+/g, '');
      const r = calc[key];
      check(!!r, `${title} 第 ${i + 1} 行组合 ${key} 不存在`);
      if (!r) return;
      const st = r.windows[w];
      check(Number(c[2]) === st.success, `${title} ${key} 总成功期 ${c[2]} ≠ ${st.success}`);
      check(c[3] === `${(st.success / Math.min(w, n) * 100).toFixed(1)}%`, `${title} ${key} 成功率 ${c[3]} 计算不符`);
      check(Number(c[4]) === st.tiepan, `${title} ${key} 铁牌数 ${c[4]} ≠ ${st.tiepan}`);
      check(Number(c[5]) === st.longest, `${title} ${key} 单次最长 ${c[5]} ≠ ${st.longest}`);
    });
    // 排序口径：成功期降序 → 铁牌数降序 → 组合字典序
    for (let i = 1; i < rows6.length; i++) {
      const a = calc[rows6[i - 1][1].replace(/\s+/g, '')].windows[w];
      const b = calc[rows6[i][1].replace(/\s+/g, '')].windows[w];
      const ka = rows6[i - 1][1].replace(/\s+/g, ''), kb = rows6[i][1].replace(/\s+/g, '');
      const ok = a.success > b.success || (a.success === b.success && (a.tiepan > b.tiepan || (a.tiepan === b.tiepan && ka <= kb)));
      check(ok, `${title} 第 ${i}→${i + 1} 行排序不符合口径（${ka} → ${kb}）`);
    }
  }

  // 3. 各组合块：一、 与 三、明细
  const blocks = text.split(/ 第 \d+ 名：组合 /).slice(1);
  check(blocks.length === 5, `组合块应为 5 个，实际 ${blocks.length}`);
  blocks.forEach((blk, bi) => {
    const head = blk.slice(0, blk.indexOf('（A:'));
    const key = head.replace(/\s+/g, '');
    const r = calc[key];
    check(!!r, `组合块 ${bi + 1} 的组合 ${key} 不存在`);
    if (!r) return;
    const m1 = /一、铁牌总数：(\d+) 个（总成功 (\d+) 期，单次最长 (\d+) 期）/.exec(blk);
    check(!!m1, `组合块 ${key} 缺少「一、铁牌总数」行`);
    if (m1) {
      check(Number(m1[1]) === r.segs.length, `组合块 ${key} 铁牌数 ${m1[1]} ≠ ${r.segs.length}`);
      check(Number(m1[2]) === r.success, `组合块 ${key} 总成功 ${m1[2]} ≠ ${r.success}`);
      check(Number(m1[3]) === r.longest, `组合块 ${key} 单次最长 ${m1[3]} ≠ ${r.longest}`);
    }
    const cm = blk.split('```')[1] || '';
    const segLines = cm.split('\n').filter((l) => /^第 \d+ 个铁牌：/.test(l));
    check(segLines.length === r.segs.length, `组合块 ${key} 明细铁牌条数 ${segLines.length} ≠ ${r.segs.length}`);
    r.segs.forEach(([x, y, L], j) => {
      const line = segLines[j] || '';
      check(line.includes(`${P(draws[x].expect)} 期 – ${P(draws[y].expect)} 期（连续成功 ${L} 期）`),
        `组合块 ${key} 第 ${j + 1} 个铁牌起止/长度不符：${line.trim()}`);
      for (let k = x; k <= y; k++) {
        const hit = r.hits[k];
        const expect = `${P(draws[k].expect)} 期 (${hit.join(', ')}:${hit.length}个) → 成功`;
        check(line.includes(expect) || cm.includes(expect), `组合块 ${key} 第 ${j + 1} 个铁牌明细缺 ${expect}`);
      }
    });
  });

  // 3.5 报告声明的铁牌门槛必须与本次复算门槛一致
  const thr = /铁牌门槛：连续成功 ≥ (\d+) 期/.exec(text);
  check(!!thr, '报告缺少「铁牌门槛」声明行');
  if (thr) check(Number(thr[1]) === MIN_STREAK, `报告声明铁牌门槛 ${thr[1]} 期 ≠ 本次复算门槛 ${MIN_STREAK} 期`);

  // 4. 下注清单：代码方向必须真的踩在热代码上，且槽位与组合一致
  const hotLine = lines.find((l) => l.includes('本批热代码'));
  check(!!hotLine, '报告缺少「本批热代码」行，无法核对代码方向');
  const hot = {};
  if (hotLine) {
    for (const part of hotLine.replace(/^.*：/, '').split('、')) {
      const m = /^([ABC])=(\S+)$/.exec(part.trim().replace(/[。．.,，]/g, ''));
      if (m) hot[m[1]] = m[2].split('/').filter((x) => x && x !== '无');
    }
  }
  const slotIdx = { A: 0, B: 1, C: 2 };
  for (const line of lines.filter((l) => /^\|\s*(?:\d+|避开)\s*\|/.test(l) && l.includes('踩在热代码'))) {
    const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((s) => s.trim());
    const combo = cells[1].split(',').map((s) => s.trim());
    const m = /踩在热代码\s*(.+?)\s*上/.exec(cells[2] || '');
    if (!m) continue;
    for (const part of m[1].split('、')) {
      const pm = /^([ABC])=(\d+)$/.exec(part.trim());
      check(!!pm, `下注清单 ${combo.join(',')} 的代码方向「${part}」格式不对`);
      if (!pm) continue;
      check((hot[pm[1]] || []).includes(pm[2]), `下注清单 ${combo.join(',')} 称 ${pm[1]}=${pm[2]} 踩热代码，但 ${pm[1]} 组热代码里没有 ${pm[2]}`);
      check(combo[slotIdx[pm[1]]] === pm[2], `下注清单 ${combo.join(',')} 的 ${pm[1]} 槽位实际是 ${combo[slotIdx[pm[1]]]}，与理由里的 ${pm[2]} 不一致`);
    }
  }

  // 5. 占位符必须全部替换
  check(!/\{\{MOMENTUM/.test(text), '报告里还有未替换的 {{MOMENTUM_n}} 占位符');

  if (fails.length) {
    console.log(`失败 ${fails.length} 项`);
    fails.slice(0, 30).forEach((f) => console.log('  - ' + f));
    process.exit(1);
  }
  console.log('ALL PASS');
}

main();
