#!/usr/bin/env node
// bet_list.js — 报告末尾固定章节「下注清单」
// 用法: node bet_list.js --pack pack.json --draws draws.json --chart 2 [--top 5] [--out sec.md] [--append-to report.md]
const fs = require('fs');
const HR = require('./heat_report.js');

const BOARD_NAME = { b300: '300期总榜', b100: '近100 榜', b50: '近50 榜', b30: '近30 榜' };
const COOL_LIMIT = -0.10;

const pc = HR.pc;
function pt(d) { return d < 0 ? `−${(-d * 100).toFixed(1)}pt` : `+${(d * 100).toFixed(1)}pt`; }
const cname = (combo) => combo.join(', ');

function build(pack, rows, codeStats, tieTop, boards, topN = 5) {
  const rankIn = {};
  for (const key of Object.keys(boards)) {
    boards[key].forEach((c, i) => {
      const k = c.join(',');
      rankIn[k] = rankIn[k] || {};
      rankIn[k][key] = i + 1;
    });
  }
  const tieRank = {};
  const tieGap = {};
  const tieCnt = {};
  for (const t of tieTop) {
    tieRank[t.combo.join(',')] = t.rank;
    tieGap[t.combo.join(',')] = t.gap;
  }
  for (const e of pack.top || []) tieCnt[e.combo.join(',')] = e.tiepan_count;

  const hotCodes = {};
  for (const slot of ['A', 'B', 'C']) {
    const st = codeStats[slot].slice().sort((a, b) => (b.d - a.d) || (a.code < b.code ? -1 : 1));
    hotCodes[slot] = st.filter((c) => c.d > 0).slice(0, 2).map((c) => c.code);
  }
  const allCodes = ['A', 'B', 'C'].flatMap((s) => codeStats[s]);
  const globalHot = allCodes.reduce((a, b) => (b.d > a.d ? b : a));

  const maxR300 = Math.max(...rows.map((r) => r.r300));
  const maxR30 = Math.max(...rows.map((r) => r.r30));

  let pool = new Set();
  for (const key of Object.keys(boards)) for (const c of boards[key]) pool.add(c.join(','));
  for (const t of tieTop) pool.add(t.combo.join(','));

  const excluded = {};
  for (const c of pool) {
    const r = rows.find((x) => x.combo.join(',') === c);
    if (r.d <= COOL_LIMIT) excluded[c] = '退温名单';
    else if (tieRank[c] !== undefined && r.d < 0) excluded[c] = '铁牌榜成员但近30期已走冷';
  }
  let cands = [...pool].filter((c) => !excluded[c]);
  if (!cands.length) cands = [...pool];

  const nboards = (c) => Object.keys(rankIn[c] || {}).length;
  const sortKey = (c) => {
    const r = rows.find((x) => x.combo.join(',') === c);
    return [-nboards(c), r.mono ? -1 : 0, -r.r300, -r.r30, c];
  };
  const multi = cands.filter((c) => nboards(c) >= 2).sort((a, b) => {
    const ka = sortKey(a), kb = sortKey(b);
    for (let i = 0; i < ka.length; i++) { if (ka[i] < kb[i]) return -1; if (ka[i] > kb[i]) return 1; }
    return 0;
  });
  const single = cands.filter((c) => nboards(c) < 2).sort((a, b) => {
    const ka = sortKey(a), kb = sortKey(b);
    for (let i = 0; i < ka.length; i++) { if (ka[i] < kb[i]) return -1; if (ka[i] > kb[i]) return 1; }
    return 0;
  });
  const ordered = multi.concat(single);
  const picked = ordered.slice(0, topN);
  const backup = ordered.slice(topN, topN + 1);

  function reason(c) {
    const r = rows.find((x) => x.combo.join(',') === c);
    const ri = rankIn[c] || {};
    const primary = [];
    if (Math.abs(r.r300 - maxR300) < 1e-9) primary.push(`全场长期基线最高 ${pc(r.r300)}`);
    if (Math.abs(r.r30 - maxR30) < 1e-9) primary.push(`近30 期 ${pc(r.r30)} 全场最高、${pt(r.d)}`);
    if (!primary.length && (ri.b50 === 1 || ri.b30 === 1)) {
      if (ri.b50 === 1) primary.push(`近50 期 ${pc(r.r50)} 榜首`);
      else primary.push(`近30 期 ${pc(r.r30)} 榜首、${pt(r.d)}`);
    }
    if (!primary.length) primary.push(`近30 期 ${pc(r.r30)}、${pt(r.d)}`);

    const clauses = [primary.join('，')];
    if (r.mono) clauses.push(`四窗单调递增 ${pc(r.r300)}→${pc(r.r100)}→${pc(r.r50)}→${pc(r.r30)}`);

    const near = [['b100', BOARD_NAME.b100], ['b50', BOARD_NAME.b50], ['b30', BOARD_NAME.b30]]
      .filter(([k]) => ri[k]).map(([k, nm]) => [nm, ri[k]]);
    const boardBits = [];
    if (near.length) boardBits.push('进' + near.map(([nm, v]) => `${nm}第${v}`).join('、') + `共 ${near.length} 个榜`);
    if (tieRank[c] !== undefined) boardBits.push(`铁牌榜第 ${tieRank[c]} 名（${tieCnt[c] || 0} 个铁牌）`);
    if (r.t30) boardBits.push(`近30 期仍有 ${r.t30} 个铁牌（含 ${r.m30} 期）`);
    if (boardBits.length) clauses.push(boardBits.join('；'));

    const slots = ['A', 'B', 'C'];
    const combo = c.split(',');            // c 是 '01,02,04' 拼接串，必须先归一成数组再按槽位取码
    const hit = slots.filter((s, i) => hotCodes[s].includes(combo[i]))
      .map((s) => `${s}=${combo[slots.indexOf(s)]}`);
    if (hit.length >= 2) {
      const hotBits = ['踩在热代码 ' + hit.join('、') + ' 上'];
      if (combo[0] === globalHot.code && globalHot.slot === 'A') hotBits.push(`A=${globalHot.code} 最热代码打头`);
      clauses.push(hotBits.join('；'));
    }
    return clauses.join('；');
  }

  // 避开名单：铁牌榜里退温的（最多 2）+ 非铁牌榜里退温最狠的 1 个
  const tieCool = tieTop.filter((t) => t.row.d < 0).sort((a, b) => a.row.d - b.row.d);
  const others = rows.filter((r) => tieRank[r.combo.join(',')] === undefined && r.d < 0)
    .sort((a, b) => (a.d - b.d) || (a.combo.join() < b.combo.join() ? -1 : 1));
  const avoid = [];
  for (const t of tieCool.slice(0, 2)) avoid.push({ combo: t.combo, row: t.row, note: `铁牌榜第 ${t.rank} 名但已走冷` });
  for (const r of others.slice(0, 1)) avoid.push({ combo: r.combo, row: r, note: '非铁牌榜里退温最狠' });

  const L = [];
  const first = pack.periods.first.slice(-5);
  const last = pack.periods.last.slice(-5);
  L.push('## 下注清单');
  L.push('');
  L.push(`按「底池 → 排除退温 → 多榜在位 → 代码方向 → 看时机」五步从 ${rows.length} 个组合里筛出来的可下注清单（同批 ${first}-${last} 数据，不跨批次）。`);
  L.push('');
  L.push(`本批热代码（代码方向依据）：${['A', 'B', 'C'].map((s) => `${s}=${hotCodes[s].join('/') || '无'}`).join('、')}。`);
  L.push('');
  L.push('| 优先级 | 组合 | 理由 |');
  L.push('| :---: | :--- | :--- |');
  picked.forEach((c, i) => L.push(`| ${i + 1} | ${cname(c.split(',').length === 3 ? c.split(',') : c)} | ${reason(c)} |`));
  if (avoid.length) {
    L.push(`| 避开 | ${avoid.map((a) => cname(a.combo)).join(' / ')} | 近30 期分别 ${avoid.map((a) => pc(a.row.r30)).join(' / ')}，退温名单 |`);
  }
  L.push('');

  if (backup.length) {
    L.push(`**顺位替补**：${cname(backup[0].split(',').length === 3 ? backup[0].split(',') : backup[0])}（${reason(backup[0])}）。`);
    L.push('');
  }

  const timing = [];
  for (const c of picked) {
    const g = tieGap[c];
    if (g === undefined || g === null) continue;
    const state = g === 0 ? '牌还挂在窗口末端' : (g <= 10 ? '热度正在延续' : '热度已经退下去');
    timing.push(`${cname(c.split(','))} 末牌后空 ${g} 期（${state}）`);
  }
  if (timing.length) {
    L.push('**出手时机**：' + timing.join('；') + '。空 3–10 期可以进，空 11 期以上等它重新出牌再动。');
    L.push('');
  }

  L.push('三条纪律：① 别把「升温榜」当长期持仓名单，它每批都在换，每次出报告都要重读代码冷热；② 每出一份报告做一次「新期核验」，跑输就换方向；③ 仓位分散在 2–3 组上，单押一把错就吃掉半轮利润。');
  return L.join('\n');
}

function parseArgs(argv) {
  const a = {};
  for (let i = 2; i < argv.length; i += 2) a[argv[i].replace(/^--/, '')] = argv[i + 1];
  return a;
}

function main() {
  const args = parseArgs(process.argv);
  const res = HR.compute(args.pack, args.draws, Number(args.chart), Number(args['min-streak'] || 6));
  const md = build(res.pack, res.rows, res.codeStats, res.tieTop, res.boards, Number(args.top || 5));
  if (args.out) { fs.writeFileSync(args.out, md + '\n', 'utf8'); console.log(`bet -> ${args.out}`); }
  if (args['append-to']) { fs.appendFileSync(args['append-to'], '\n' + md + '\n', 'utf8'); console.log(`appended -> ${args['append-to']}`); }
  if (!args.out && !args['append-to']) console.log(md);
}

if (require.main === module) main();
module.exports = { build };
