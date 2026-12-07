#!/usr/bin/env node
// tiepan.js — 彩票三代码组合铁牌分析（Node 版）
// 用法: node tiepan.js --chart 2 --rows 300 --top 5 --out report.md --pack pack.json [--save-draws d.json] [--draws-file d.json]
const fs = require('fs');
const path = require('path');
const https = require('https');

const API_URL = 'https://api.qkltj.com/api/draw-result?code={code}&rows={rows}';
const LOTTO_CODE = '6001';
const SKILL_ROOT = path.resolve(__dirname, '..');
const CHARTS_PATH = path.join(SKILL_ROOT, 'data', 'charts.json');

function loadCharts() {
  return JSON.parse(fs.readFileSync(CHARTS_PATH, 'utf8'));
}

function fetchDraws(rows) {
  const url = API_URL.replace('{code}', LOTTO_CODE).replace('{rows}', rows);
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (res) => {
      let buf = '';
      res.on('data', (d) => (buf += d));
      res.on('end', () => {
        try {
          const payload = JSON.parse(buf);
          if (payload.code !== 0) return reject(new Error(`API 返回异常 code=${payload.code} msg=${payload.msg}`));
          const data = payload.data || [];
          data.sort((a, b) => (a.expect < b.expect ? -1 : a.expect > b.expect ? 1 : 0));
          if (data.length < rows) console.error(`[warn] API 只返回 ${data.length} 期(请求 ${rows} 期)`);
          resolve(data);
        } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

// 开奖 5 位数字取左边 3 位
function left3(draw) {
  const parts = String(draw.opennumber).split(',').map((s) => s.trim()).filter((s) => s !== '');
  if (parts.length !== 5) throw new Error(`ERROR: 期 ${draw.expect} 开奖号码格式异常: ${draw.opennumber}`);
  for (const p of parts) if (p.length !== 1 || !/^\d$/.test(p)) throw new Error(`ERROR: 期 ${draw.expect} 开奖号码非单个数字: ${draw.opennumber}`);
  return parts.slice(0, 3).join('');
}

// 每组开出的 3 个代码（该组 4 个代码里恰好 1 个不含此组合）
function drawnCodes(chart, combo, groups) {
  const out = [];
  for (const g of Object.keys(groups).sort()) {
    const members = groups[g];
    const miss = members.filter((c) => chart[c].includes(combo));
    if (miss.length !== 1) throw new Error(`ERROR: 组合 ${combo} 在组 ${g} 的不含代码数为 ${miss.length}(应为 1), 图表数据异常`);
    out.push(members.filter((c) => c !== miss[0]));
  }
  return out;
}

// 布尔序列切成连续成功段，返回长度 >= minStreak 的段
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

// 固定三段（前/中/后），短批次时后段可能为空段；空段仍占一列，保证报告列数与校验口径一致
function segmentBounds(n) {
  if (n < 50) return [];
  const frontEnd = Math.min(100, n);
  const midEnd = Math.min(200, n);
  return [['前段', 0, frontEnd], ['中段', frontEnd, midEnd], ['后段', midEnd, n]];
}

function mechTrend(sc) {
  const f = sc[0] || 0, m = sc[1] || 0, b = sc[2] || 0;
  if (sc.length === 1) return `单段统计（${f}）`;
  if (sc.length === 2) {
    if (m > f) return `后段增强（${f}→${m}）`;
    if (m < f) return `后段衰减（${f}→${m}）`;
    return `匀速稳定（${f}→${m}）`;
  }
  if (b === 0 && (f || m)) return `强前中段 / 后段空白（${f}→${m}→${b}）`;
  if (b === 0) return `后段空白（${f}→${m}→${b}）`;
  if (f === m && m === b) return `匀速稳定（${f}→${m}→${b}）`;
  if (Math.max(f, m, b) - Math.min(f, m, b) <= 1) return `基本持平（${f}→${m}→${b}）`;
  if (b === m && b > f) return `后段发力（${f}→${m}→${b}）`;
  if (b === f && b > m) return `前段主导（${f}→${m}→${b}）`;
  if (b > f && b > m) return `末段爆发（${f}→${m}→${b}）`;
  if (b < f && b < m) return `后段衰减（${f}→${m}→${b}）`;
  if (f >= m && m >= b) return `前段主导（${f}→${m}→${b}）`;
  if (m >= f && m >= b) return `中段密集（${f}→${m}→${b}）`;
  return `结构偏斜（${f}→${m}→${b}）`;
}

// 窗口内重算：成功期数 / 铁牌数 / 单次最长
function windowStats(flags, minStreak) {
  const segs = runSegments(flags, minStreak);
  return {
    success: flags.reduce((a, b) => a + (b ? 1 : 0), 0),
    tiepan: segs.length,
    longest: segs.length ? Math.max(...segs.map((s) => s[2])) : 0,
    segs,
  };
}

// 组合字典序：按 "A,B,C" 整串比较（与 verify.js 的排序校验口径一致）
const cmpCombo = (x, y) => {
  const a = x.join(',');
  const b = y.join(',');
  return a < b ? -1 : a > b ? 1 : 0;
};

function analyze(draws, chart, groups, minStreak) {
  const periods = draws.map((d) => d.expect);
  const perPeriod = draws.map((d) => drawnCodes(chart, left3(d), groups));
  const members = {};
  for (const g of Object.keys(groups).sort()) members[g] = groups[g].slice();

  const results = [];
  for (const a of members.A) for (const b of members.B) for (const c of members.C) {
    const flags = [], hits = [];
    for (const grp of perPeriod) {
      const hit = [];
      if (grp[0].includes(a)) hit.push(a);
      if (grp[1].includes(b)) hit.push(b);
      if (grp[2].includes(c)) hit.push(c);
      hits.push(hit);
      flags.push(hit.length === 1 || hit.length === 2);
    }
    const segs = runSegments(flags, minStreak);
    results.push({
      combo: [a, b, c], flags, hits,
      success: flags.reduce((x, y) => x + (y ? 1 : 0), 0),
      tiepanPeriods: segs.reduce((s, x) => s + x[2], 0),
      tiepan: segs,
    });
  }
  results.sort((x, y) => (y.tiepan.length - x.tiepan.length) || (y.success - x.success) || cmpCombo(x.combo, y.combo));
  return { periods, perPeriod, results };
}

// 四张投注成功次数榜：总成功期降序 → 铁牌数降序 → 组合字典序
function successBoards(flagsByCombo, combos, minStreak, n, windows) {
  const out = {};
  for (const w of windows) {
    const ww = Math.min(w, n);
    const rows = combos.map((combo) => {
      const st = windowStats(flagsByCombo[combo.join(',')].slice(n - ww), minStreak);
      return { combo, success: st.success, rate: st.success / ww, tiepan_count: st.tiepan, longest_streak: st.longest };
    });
    rows.sort((x, y) => (y.success - x.success) || (y.tiepan_count - x.tiepan_count) || cmpCombo(x.combo, y.combo));
    out[w] = rows;
  }
  return out;
}

function render(periods, tops, segs, topN, pstyle, minStreak) {
  const P = (s) => (pstyle === 'short' ? s.slice(-5) : s);
  const out = [];
  const A = (s) => out.push(s);
  A(`${periods.length} 期（${P(periods[0])}-${P(periods[periods.length - 1])}）三代码组合铁牌统计 · TOP ${topN}`);
  A('');
  A(`铁牌门槛：连续成功 ≥ ${minStreak} 期（同一门槛贯穿榜单、升温、下注清单、校验与图谱页）`);
  A('');
  A('📊 铁牌总数 TOP5');
  A('');
  A('| 排名 | 组合 (A｜B｜C) | 铁牌数 | 总成功期 | 单次最长 | 前段 | 中段 | 后段 | 总趋势 |');
  A('| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |');

  for (let i = 0; i < tops.length; i++) {
    const t = tops[i];
    const sc = segs.map(([, s, e]) => t.tiepan.filter((x) => s <= x[0] && x[0] < e).length);
    while (sc.length < 3) sc.push(0);
    const tl = t.tiepan.length ? Math.max(...t.tiepan.map((s) => s[2])) : 0;
    A(`| ${i + 1} | ${t.combo.join(', ')} | ${t.tiepan.length} | ${t.success} | ${tl} | ${sc[0]} | ${sc[1]} | ${sc[2]} | ${mechTrend(sc)} |`);
  }
  A('');

  for (let i = 0; i < tops.length; i++) {
    const t = tops[i];
    const [a, b, c] = t.combo;
    const longest = t.tiepan.length ? Math.max(...t.tiepan.map((s) => s[2])) : 0;
    A(` 第 ${i + 1} 名：组合 ${a}, ${b}, ${c}（A:${a} | B:${b} | C:${c}）`);
    A('');
    A(`一、铁牌总数：${t.tiepan.length} 个（总成功 ${t.success} 期，单次最长 ${longest} 期）`);
    A('');
    A('二、前中后段走势与密集度分析：');
    A('');
    for (const [name, s, e] of segs) {
      if (e <= s) continue;
      const gidx = t.tiepan.map((x, k) => [x, k]).filter(([x]) => s <= x[0] && x[0] < e);
      A(`${name}（${P(periods[s])}–${P(periods[e - 1])} 期，${e - s} 期）：拿到 ${gidx.length} 个铁牌  `);
      for (let gi = 0; gi < gidx.length; gi++) {
        const [x, y, L] = gidx[gi][0];
        A(`${P(periods[x])}–${P(periods[y])}，长度${L}期  `);
        if (gi + 1 < gidx.length) A(`【隔${gidx[gi + 1][0][0] - y - 1}期】  `);
      }
      A('');
    }
    A(`势头总结：{{MOMENTUM_${i + 1}}}  `);
    A('');
    A('三、各铁牌起止期数明细：');
    A('');
    A('```');
    for (let j = 0; j < t.tiepan.length; j++) {
      const [x, y, L] = t.tiepan[j];
      A(`第 ${j + 1} 个铁牌：${P(periods[x])} 期 – ${P(periods[y])} 期（连续成功 ${L} 期）`);
      for (let k = x; k <= y; k++) {
        const hit = t.hits[k];
        A(`${P(periods[k])} 期 (${hit.join(', ')}:${hit.length}个) → 成功`);
      }
      A('');
    }
    A('```');
    A('');
  }
  return out.join('\n');
}

function parseArgs(argv) {
  const a = {};
  for (let i = 2; i < argv.length; i += 2) {
    const k = argv[i].replace(/^--/, '');
    a[k] = argv[i + 1];
  }
  return a;
}

async function main() {
  const args = parseArgs(process.argv);
  const chartNo = Number(args.chart);
  const rows = Number(args.rows || 300);
  const topN = Number(args.top || 5);
  const minStreak = Number(args['min-streak'] || 6);
  const pstyle = args['period-style'] || 'short';

  const data = loadCharts();
  const groups = data.meta.groups;
  const chart = data.charts[String(chartNo)];
  if (!chart) throw new Error(`ERROR: 图表${chartNo} 不存在`);
  for (const c of Object.keys(chart)) {
    if (chart[c].length !== 250) throw new Error(`ERROR: 图表${chartNo} 代码${c} 的不含集合大小 ${chart[c].length} != 250`);
  }

  let draws;
  if (args['draws-file']) {
    draws = JSON.parse(fs.readFileSync(args['draws-file'], 'utf8'));
    draws.sort((a, b) => (a.expect < b.expect ? -1 : 1));
  } else {
    draws = await fetchDraws(rows);
  }
  if (rows && draws.length > rows) draws = draws.slice(-rows);
  if (args['save-draws']) fs.writeFileSync(args['save-draws'], JSON.stringify(draws), 'utf8');

  const { periods, results } = analyze(draws, chart, groups, minStreak);
  const segs = segmentBounds(draws.length);
  if (!segs.length) throw new Error(`ERROR: 期数 ${draws.length} 过少(需 >= 50)`);

  const ot = (d) => String(d.openTime || '').slice(0, 16).replace('T', ' ');
  const window = `${ot(draws[0])} – ${ot(draws[draws.length - 1])}`;

  const tops = results.slice(0, topN).map((r, i) => {
    const segsStats = segs.map(([name, s, e]) => {
      const cnt = r.tiepan.filter(([x]) => s <= x && x < e).length;
      const succ = r.flags.slice(s, e).reduce((a, b) => a + (b ? 1 : 0), 0);
      return {
        segment: name, range: e > s ? `${periods[s].slice(-5)}–${periods[e - 1].slice(-5)}` : '（空段）',
        periods: e - s, tiepan: cnt, success: succ, rate: e > s ? +(succ / (e - s)).toFixed(4) : 0,
        tiepan_periods: r.tiepan.filter(([x, y, L]) => s <= x && x < e).reduce((sum, z) => sum + z[2], 0),
      };
    });
    const gaps = r.tiepan.slice(1).map((z, j) => z[0] - r.tiepan[j][1] - 1);
    return {
      rank: i + 1, combo: r.combo,
      tiepan_count: r.tiepan.length, success_periods: r.success, total_periods: draws.length,
      success_rate: +(r.success / draws.length).toFixed(4),
      tiepan_periods: r.tiepanPeriods, tiepan_rate: +(r.tiepanPeriods / draws.length).toFixed(4),
      longest_streak: r.tiepan.length ? Math.max(...r.tiepan.map((s) => s[2])) : 0,
      streak_lengths: r.tiepan.map((s) => s[2]),
      segments: segsStats, trend_arrow: segsStats.map((s) => s.tiepan).join('→'),
      gaps, min_gap: gaps.length ? Math.min(...gaps) : null, max_gap: gaps.length ? Math.max(...gaps) : null,
      tiepan_detail: r.tiepan.map(([x, y, L]) => ({ start: periods[x], end: periods[y], length: L })),
      last_tiepan: r.tiepan.length ? `${periods[r.tiepan[r.tiepan.length - 1][0]]}–${periods[r.tiepan[r.tiepan.length - 1][1]]}（${r.tiepan[r.tiepan.length - 1][2]} 期）` : null,
    };
  });

  const flagsByCombo = {};
  for (const r of results) flagsByCombo[r.combo.join(',')] = r.flags;
  const allCombos = results.map((r) => r.combo);
  const boards = successBoards(flagsByCombo, allCombos, minStreak, draws.length, [300, 100, 50, 30]);

  const boardTable = (rowsArr) => {
    const L = ['| 排名 | 组合 (A｜B｜C) | 总成功期 | 成功率 | 铁牌数 | 单次最长 |', '| :---: | :---: | :---: | :---: | :---: | :---: |'];
    rowsArr.slice(0, topN).forEach((r, i) => {
      L.push(`| ${i + 1} | ${r.combo.join(', ')} | ${r.success} | ${(r.rate * 100).toFixed(1)}% | ${r.tiepan_count} | ${r.longest_streak} |`);
    });
    return L.join('\n');
  };

  const head = render(periods, results.slice(0, topN), segs, topN, pstyle, minStreak).split('\n');
  const insertAt = head.findIndex((l) => l.startsWith(' 第 1 名'));
  const boardsMd = [
    '', `📊 300期总投注成功次数 TOP ${topN}`, '', boardTable(boards[300]), '',
    `📊 近100期投注成功次数 TOP ${topN}`, '', boardTable(boards[100]), '',
    `📊 近50期投注成功次数 TOP ${topN}`, '', boardTable(boards[50]), '',
    `📊 近30期投注成功次数 TOP ${topN}`, '', boardTable(boards[30]), '',
  ].join('\n');
  const finalReport = head.slice(0, insertAt).join('\n') + '\n' + boardsMd + head.slice(insertAt).join('\n');

  if (args.out) { fs.writeFileSync(args.out, finalReport, 'utf8'); console.log(`report -> ${args.out}`); }
  else console.log(finalReport);

  if (args.pack) {
    const pack = {
      chart: chartNo, window,
      periods: { count: periods.length, first: periods[0], last: periods[periods.length - 1] },
      min_streak: minStreak,
      segments: segs.map(([nm, s, e]) => ({ name: nm, start: periods[Math.min(s, periods.length - 1)], end: periods[Math.max(0, Math.min(e - 1, periods.length - 1))], periods: e - s })),
      top: tops,
      top_by_success: boards[300].slice(0, topN),
      top_by_success_100: boards[100].slice(0, topN),
      top_by_success_50: boards[50].slice(0, topN),
      top_by_success_30: boards[30].slice(0, topN),
    };
    fs.writeFileSync(args.pack, JSON.stringify(pack, null, 2), 'utf8');
    console.log(`pack -> ${args.pack}`);
  }
}

main().catch((e) => { console.error(String(e && e.message ? e.message : e)); process.exit(1); });
