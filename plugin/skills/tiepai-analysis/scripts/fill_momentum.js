#!/usr/bin/env node
// fill_momentum.js — 通用：填充「总趋势」列 + 5 段势头总结（任意批次可用）
// 用法: node fill_momentum.js --chart N   （默认从系统临时目录读 cN_pack.json / cN_report.md / cN_draws.json）
const fs = require('fs');
const os = require('os');
const path = require('path');

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) {
    const k = a.slice(2);
    const v = (i + 1 < process.argv.length && !process.argv[i + 1].startsWith('--')) ? process.argv[++i] : 'true';
    args[k] = v;
  }
}
const T = os.tmpdir();
const chart = Number(args.chart || 1);
const packPath = args.pack || path.join(T, 'c' + chart + '_pack.json');
const reportPath = args.report || path.join(T, 'c' + chart + '_report.md');
const drawsPath = args.draws || path.join(T, 'c' + chart + '_draws.json');

const pack = JSON.parse(fs.readFileSync(packPath, 'utf8'));
let text = fs.readFileSync(reportPath, 'utf8');
const draws = fs.existsSync(drawsPath)
  ? JSON.parse(fs.readFileSync(drawsPath, 'utf8')).sort((a, b) => (a.expect < b.expect ? -1 : 1))
  : [];
const n = draws.length;
const expectIndex = new Map(draws.map((d, i) => [d.expect, i]));
const short = (s) => String(s).slice(-5);

function segBounds(total) {
  const frontEnd = Math.min(100, total);
  const midEnd = Math.min(200, total);
  const out = [['前段', 0, frontEnd]];
  if (midEnd > frontEnd) out.push(['中段', frontEnd, midEnd]);
  if (total > midEnd) out.push(['后段', midEnd, total]);
  return out;
}
const BOUNDS = segBounds(n);
function segNameOf(idx) {
  for (const [name, s, e] of BOUNDS) if (idx >= s && idx < e) return name;
  return '窗口内';
}

// 总趋势标签：前半句（结构主导）+ 后半句（后两段走向）+ （三段数字原样）
function trendLabel(sc) {
  const [f, m, b] = sc;
  let head;
  if (f === m && m === b) head = '三段均衡';
  else if (f >= m && f >= b) head = (f - Math.min(m, b) >= 3) ? '前段独强' : '前段主导';
  else if (m >= f && m >= b) head = (m - Math.min(f, b) >= 3) ? '中段爆发' : '中段发力';
  else head = '后段发力';
  let tail;
  const backHeavy = head === '后段发力' || head === '后段独强';
  if (backHeavy) tail = (f === m ? '前中段走平' : (f > m ? '前段更厚' : '中段更厚'));
  else if (f === b && m > b) tail = '两头各半';
  else if (m === b) tail = '中后段走平';
  else if (b > m) tail = (f > m ? '后段回补' : '后段接棒');
  else tail = (f < b ? '两头各半' : '后段回落');
  return head + ' + ' + tail + '（' + sc.join('→') + '）';
}

const tops = pack.top || [];
if (!tops.length) { console.error('ERROR: pack 里没有 top 榜单'); process.exit(1); }

// —— 4 拍势头总结（规模→形态→亮点→收尾）——
function buildMomentum(t, all) {
  const sc = (t.segments || []).map((s) => s.tiepan);
  while (sc.length < 3) sc.push(0);
  const rates = (t.segments || []).map((s) => Math.round(s.rate * 100));
  while (rates.length < 3) rates.push(0);
  const maxTie = Math.max(...all.map((x) => x.tiepan_count));
  const minTie = Math.min(...all.map((x) => x.tiepan_count));
  const maxSucc = Math.max(...all.map((x) => x.success_periods));
  const maxLen = Math.max(...all.map((x) => x.longest_streak));
  const scaleWord = t.tiepan_count === maxTie ? '是五强最多' : (t.tiepan_count === minTie ? '是五强最少' : '');
  const succWord = t.success_periods === maxSucc ? '，总成功期是五强最高' : '';

  const detail = t.tiepan_detail || [];
  let best = null;
  for (const d of detail) if (!best || d.length > best.length) best = d;
  let gap = 0;
  if (detail.length && n) {
    const lastIdx = expectIndex.get(detail[detail.length - 1].end);
    gap = lastIdx === undefined ? 0 : n - 1 - lastIdx;
  }
  const lastEnd = detail.length ? short(detail[detail.length - 1].end) : '—';
  const bestSeg = best && n ? segNameOf(expectIndex.get(best.start) || 0) : '窗口内';

  const tieRank = all.filter((x) => x.tiepan_count > t.tiepan_count).length + 1;
  const lenRank = all.filter((x) => x.longest_streak > t.longest_streak).length + 1;
  const s1 = '规模上铁牌 ' + t.tiepan_count + ' 个' + (scaleWord ? scaleWord : '') + '，总成功 ' + t.success_periods + ' 期（'
    + (t.success_rate * 100).toFixed(1) + '%）' + succWord + '，铁牌覆盖 ' + t.tiepan_periods + ' 期，单次最长 ' + t.longest_streak
    + ' 期（占本组合成功期的 ' + Math.round(t.longest_streak / t.success_periods * 100) + '%，五强里第 ' + lenRank + ' 长）。';
  const s2 = '形态是三段 ' + sc.join('→') + '，段成功率 ' + rates.join('%→') + '%，'
    + (rates[0] === rates[1] && rates[1] === rates[2] ? '三段基本持平' :
      (rates[2] >= rates[0] && rates[2] >= rates[1] ? '后段最高' :
        (rates[1] >= rates[0] && rates[1] >= rates[2] ? '中段最高' : '前段最高'))) + '。';
  const s3 = '最亮的是 ' + (best ? short(best.start) + '–' + short(best.end) + ' 这手 ' + best.length + ' 期长牌' : '没有成形长牌')
    + (best ? '，落在' + bestSeg + (best.length === maxLen ? '，是五强里最长的' : '，铁牌数在五强排第 ' + tieRank) : '') + '。';
  const s4 = '收尾上末牌 ' + lastEnd + ' 之后'
    + (gap === 0 ? '没有空窗，牌还挂着。' :
       (gap <= 10 ? '空了 ' + gap + ' 期，牌还挂着，热度正在延续。' :
        '空了 ' + gap + ' 期，热度已经退下去。'));
  return [s1, s2, s3, s4].join('');
}

// 1) 铁牌榜 9 列表：重写最后一列（总趋势）
const lines = text.split('\n');
const out = [];
let rank = 0;
for (const line of lines) {
  const m = /^\|\s*(\d+)\s*\|/.exec(line);
  if (m) {
    const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((s) => s.trim());
    if (cells.length === 9) {
      const r = Number(m[1]);
      const t = tops[r - 1];
      if (!t) { out.push(line); continue; }
      const [a, b, c] = t.combo;
      const sc = (t.segments || []).map((s) => s.tiepan);
      while (sc.length < 3) sc.push(0);
      out.push('| ' + r + ' | ' + a + ', ' + b + ', ' + c + ' | ' + t.tiepan_count + ' | ' + t.success_periods
        + ' | ' + t.longest_streak + ' | ' + sc[0] + ' | ' + sc[1] + ' | ' + sc[2] + ' | ' + trendLabel(sc) + ' |');
      rank++;
      continue;
    }
  }
  out.push(line);
}
text = out.join('\n');

// 2) 5 段势头总结
for (let i = 0; i < tops.length; i++) {
  const tok = '{{MOMENTUM_' + (i + 1) + '}}';
  if (!text.includes(tok)) { console.error('ERROR: 缺少占位符 ' + tok); process.exit(1); }
  const m = buildMomentum(tops[i], tops);
  text = text.split(tok).join(m);
  console.log('MOMENTUM ' + (i + 1) + ' len ' + m.length);
}
console.log('rows rebuilt ' + rank + ', placeholders left ' + (text.match(/\{\{MOMENTUM/g) || []).length);
fs.writeFileSync(reportPath, text, 'utf8');
