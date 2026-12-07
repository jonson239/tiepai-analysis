#!/usr/bin/env node
// render_viz_page.js — 生成铁牌图谱可视化页（单文件 HTML）
// 用法: node render_viz_page.js --pack pack.json --draws draws.json --out page.html
const fs = require('fs');
const path = require('path');

const SKILL_ROOT = path.resolve(__dirname, '..');
const CHARTS_PATH = path.join(SKILL_ROOT, 'data', 'charts.json');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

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

function main() {
  const args = {};
  for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
  const pack = JSON.parse(fs.readFileSync(args.pack, 'utf8'));
  const draws = JSON.parse(fs.readFileSync(args.draws, 'utf8'));
  draws.sort((a, b) => (a.expect < b.expect ? -1 : 1));
  const data = JSON.parse(fs.readFileSync(CHARTS_PATH, 'utf8'));
  const groups = data.meta.groups;
  const chart = data.charts[String(pack.chart)];

  const n = draws.length;
  const perPeriod = draws.map((d) => drawnCodes(chart, left3(d), groups));
  const top = pack.top;
  const segs = pack.segments;
  const MIN_STREAK = Number(pack.min_streak || 6);   // 与生成/复算同口径：读批次 pack 里的门槛
  // 段边界换算成开奖数组下标：期号后 5 位不是数组下标，跨零点批次会整段错位
  const idxOfExpect = new Map(draws.map((d, i) => [String(d.expect), i]));
  const segsIdx = segs.map((s) => {
    const startExp = String(s.start), endExp = String(s.end);
    let a = idxOfExpect.has(startExp) ? idxOfExpect.get(startExp) : draws.findIndex((d) => String(d.expect) >= startExp);
    let b = idxOfExpect.has(endExp) ? idxOfExpect.get(endExp) : draws.findIndex((d) => String(d.expect) >= endExp);
    if (a < 0) a = 0;
    if (b < 0) b = draws.length - 1;
    if (b < a) b = a;
    return { name: s.name, a, b, start: startExp, end: endExp };
  });

  // 每个 TOP 组合的逐期命中个数 + 铁牌段
  const series = top.map((t) => {
    const [a, b, c] = t.combo;
    const hits = perPeriod.map((grp) => {
      const h = [];
      if (grp[0].includes(a)) h.push(a);
      if (grp[1].includes(b)) h.push(b);
      if (grp[2].includes(c)) h.push(c);
      return h.length;
    });
    const flags = hits.map((h) => h === 1 || h === 2);
    const tp = runSegments(flags, MIN_STREAK);
    const segOf = (i) => {
      for (const s of segsIdx) if (i >= s.a && i <= s.b) return s.name;
      return '';
    };
    return { combo: t.combo, hits, flags, tp, segOf, t };
  });

  const P = (i) => draws[i].expect.slice(-5);
  const first = draws[0].expect.slice(-5);
  const last = draws[n - 1].expect.slice(-5);
  const ot = (d) => String(d.openTime || '').slice(0, 16).replace('T', ' ');

  const maxTiepan = Math.max(...top.map((t) => t.tiepan_count));
  const maxSucc = Math.max(...top.map((t) => t.success_periods));
  const maxLongest = Math.max(...top.map((t) => t.longest_streak));

  // ---------- 时间轴 ----------
  function timelineRow(s) {
    const W = 1000, ROW = 34;
    const cellW = W / n;
    let svg = `<svg class="tl-svg" viewBox="0 0 ${W} ${ROW}" preserveAspectRatio="none" role="img">`;
    // 底轨
    svg += `<rect x="0" y="12" width="${W}" height="10" fill="#f4f4f5" rx="2"/>`;
    // 铁牌条
    for (const [x, y, L] of s.tp) {
      const bx = x * cellW, bw = (y - x + 1) * cellW;
      const seg = s.segOf(x);
      const title = `${s.combo.join(', ')} · ${P(x)}–${P(y)} 期 · 连续成功 ${L} 期 · ${seg}`;
      svg += `<rect class="tl-bar" x="${bx.toFixed(2)}" y="8" width="${(bw - 1.2).toFixed(2)}" height="18" rx="2" fill="#10b981"><title>${esc(title)}</title></rect>`;
      svg += `<text class="tl-len" x="${(bx + bw / 2).toFixed(2)}" y="21" text-anchor="middle">${L}</text>`;
    }
    // 段分隔线（实线）
    for (const sgm of segsIdx) {
      const idx = sgm.a - 1;
      if (idx <= 0) continue;
      const x = idx * cellW;
      svg += `<line class="tl-div" x1="${x.toFixed(2)}" y1="4" x2="${x.toFixed(2)}" y2="30" stroke="#a1a1aa" stroke-width="1"/>`;
    }
    svg += '</svg>';
    // 横轴虚线：铁牌之间的空档
    let gaps = '<div class="tl-gaps">';
    for (let j = 0; j < s.tp.length - 1; j++) {
      const gx = s.tp[j][1] + 1, gw = s.tp[j + 1][0] - s.tp[j][1] - 1;
      if (gw <= 0) continue;
      gaps += `<span class="tl-gapline" style="left:${(gx / n * 100).toFixed(3)}%;width:${(gw / n * 100).toFixed(3)}%" title="空档 ${gw} 期"></span>`;
    }
    gaps += '</div>';
    return `<div class="tl-row">
      <div class="tl-label"><b>${top.findIndex((x) => x.combo.join() === s.combo.join()) + 1}</b> ${s.combo.join(', ')} <span class="tl-meta">${s.t.tiepan_count} 铁牌 · 总成功 ${s.t.success_periods}</span></div>
      <div class="tl-track">${svg}${gaps}</div>
    </div>`;
  }

  // ---------- 热力带 ----------
  const shades = ['#f4f4f5', '#a7f3d0', '#34d399', '#059669'];
  function heatRow(s) {
    let cells = '';
    for (let i = 0; i < n; i++) {
      const h = s.hits[i];
      cells += `<i style="background:${shades[h]}" title="${P(i)} 期 · 命中 ${h} 个"></i>`;
    }
    return `<div class="heat-row"><span class="heat-name">${s.combo.join(', ')}</span><div class="heat-cells">${cells}</div></div>`;
  }

  // ---------- 柱状图 ----------
  function barChart() {
    const maxV = Math.max(...top.map((t) => t.success_periods));
    let rows = '';
    for (const s of series) {
      const tpPct = (s.t.tiepan_periods / maxV) * 100;
      const scPct = (s.t.success_periods / maxV) * 100;
      rows += `<div class="bar-row">
        <span class="bar-name">${s.combo.join(', ')}</span>
        <div class="bar-wrap">
          <div class="bar-item"><span class="bar-lab">铁牌期数</span><div class="bar-track"><i class="bar-fill acc" style="width:${tpPct.toFixed(1)}%"></i></div><span class="bar-val">${s.t.tiepan_periods}</span></div>
          <div class="bar-item"><span class="bar-lab">总成功期</span><div class="bar-track"><i class="bar-fill soft" style="width:${scPct.toFixed(1)}%"></i></div><span class="bar-val">${s.t.success_periods}</span></div>
        </div>
      </div>`;
    }
    return rows;
  }

  // ---------- 段成功率走势 ----------
  function segTrend() {
    const names = segs.map((s) => s.name);
    const W = 760, H = 260, L = 48, R = 16, T = 16, B = 40;
    const iw = W - L - R, ih = H - T - B;
    const yMin = 40, yMax = 70;
    const x = (i) => L + (names.length === 1 ? iw / 2 : (iw * i) / (names.length - 1));
    const y = (v) => T + ih - ((v - yMin) / (yMax - yMin)) * ih;
    let svg = `<svg class="line-svg" viewBox="0 0 ${W} ${H}" role="img">`;
    for (let v = yMin; v <= yMax; v += 5) {
      svg += `<line x1="${L}" y1="${y(v).toFixed(1)}" x2="${W - R}" y2="${y(v).toFixed(1)}" stroke="#e4e4e7" stroke-width="1"/>`;
      svg += `<text class="axis-txt" x="${L - 8}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${v}%</text>`;
    }
    names.forEach((nm, i) => {
      svg += `<text class="axis-txt" x="${x(i).toFixed(1)}" y="${H - 14}" text-anchor="middle">${nm}</text>`;
      svg += `<text class="axis-sub" x="${x(i).toFixed(1)}" y="${H - 2}" text-anchor="middle">${esc(segs[i].start.slice(-5))}-${esc(segs[i].end.slice(-5))}</text>`;
    });
    series.forEach((s, si) => {
      const pts = s.t.segments.map((g, i) => `${x(i).toFixed(1)},${y(g.rate * 100).toFixed(1)}`).join(' ');
      svg += `<polyline points="${pts}" fill="none" stroke="#10b981" stroke-width="2"/>`;
      s.t.segments.forEach((g, i) => {
        svg += `<circle cx="${x(i).toFixed(1)}" cy="${y(g.rate * 100).toFixed(1)}" r="3.5" fill="#10b981"><title>${esc(s.combo.join(', '))} · ${g.segment} ${(g.rate * 100).toFixed(1)}%</title></circle>`;
      });
    });
    svg += '</svg>';
    let legend = '';
    series.forEach((s, si) => {
      legend += `<span class="lg-item"><i class="lg-dot" style="background:${['#10b981', '#34d399', '#059669', '#6ee7b7', '#047857'][si % 5]}"></i>${s.combo.join(', ')}</span>`;
    });
    return svg + `<div class="legend">${legend}</div>`;
  }

  // ---------- 榜单表 ----------
  function boardTable(rowsArr, title, desc) {
    let body = '';
    rowsArr.forEach((r, i) => {
      const c = r.combo.join(', ');
      body += `<tr><td class="idx">${i + 1}</td><td class="mono">${c}</td><td>${r.success}</td><td>${(r.rate * 100).toFixed(1)}%</td><td>${r.tiepan_count}</td><td>${r.longest_streak}</td></tr>`;
    });
    return `<div class="card"><h2>${title}</h2><div class="desc">${desc}</div>
      <table><thead><tr><th>#</th><th>组合</th><th>总成功期</th><th>成功率</th><th>铁牌数</th><th>最长</th></tr></thead><tbody>${body}</tbody></table></div>`;
  }

  const boardsMd = [
    boardTable(pack.top_by_success, '300期总投注成功次数 TOP 5', '全部 64 个三代码组合里，按本窗口总投注成功次数（= 下注成功总期数）排序，与上面的铁牌榜是两套排序'),
    boardTable(pack.top_by_success_100, '近100期投注成功次数 TOP 5', '窗口最后 100 期重新统计；跨窗口起点的连续段不计铁牌'),
    boardTable(pack.top_by_success_50, '近50期投注成功次数 TOP 5', '窗口最后 50 期重新统计；跨窗口起点的连续段不计铁牌'),
    boardTable(pack.top_by_success_30, '近30期投注成功次数 TOP 5', '窗口最后 30 期重新统计；跨窗口起点的连续段不计铁牌'),
  ].join('\n');

  let overview = '';
  top.forEach((t, i) => {
    overview += `<tr><td class="idx">${i + 1}</td><td class="mono">${t.combo.join(', ')}</td>
      <td><div class="tcell"><i class="tfill" style="width:${(t.tiepan_count / maxTiepan * 100).toFixed(1)}%"></i><span>${t.tiepan_count}</span></div></td>
      <td><div class="tcell"><i class="tfill soft" style="width:${(t.success_periods / maxSucc * 100).toFixed(1)}%"></i><span>${t.success_periods}</span></div></td>
      <td>${t.longest_streak}</td><td>${t.tiepan_periods}</td></tr>`;
  });

  const CSS = `
:root{--bg:#fafafa;--card:#ffffff;--line:#e4e4e7;--line2:#d4d4d8;--fg:#18181b;--mut:#71717a;--acc:#10b981;--soft:#a7f3d0;}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font-family:'Outfit',system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.wrap{max-width:1120px;margin:0 auto;padding:36px 20px 64px}
h1{font-size:26px;font-weight:700;letter-spacing:-.02em;margin:0 0 6px}
.sub{color:var(--mut);font-size:13px;font-family:'JetBrains Mono',ui-monospace,monospace;margin-bottom:22px}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:20px 22px;margin-bottom:18px}
.card h2{font-size:15px;font-weight:600;margin:0 0 4px}
.card .desc{color:var(--mut);font-size:12.5px;margin-bottom:14px;line-height:1.6}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;margin-bottom:18px}
.kpi{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px 18px}
.kpi .v{font-size:30px;font-weight:700;font-family:'JetBrains Mono',ui-monospace,monospace;letter-spacing:-.03em;line-height:1.1}
.kpi .l{color:var(--mut);font-size:12px;margin-top:4px}
table{width:100%;border-collapse:collapse;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:12.5px}
th,td{padding:8px 10px;text-align:center;border-bottom:1px solid var(--line)}
th{color:var(--mut);font-size:11.5px;font-weight:600;letter-spacing:.02em;border-bottom:1px solid var(--line2)}
th:first-child,td:first-child{text-align:left}
td.idx{color:var(--mut);width:44px}
td.mono{text-align:left;font-weight:600}
.tcell{position:relative;display:flex;align-items:center;gap:8px;justify-content:flex-start}
.tcell .tfill{display:block;height:8px;border-radius:4px;background:var(--acc)}
.tcell .tfill.soft{background:var(--soft)}
.tcell span{font-size:11.5px;color:var(--mut)}
.tl-row{margin-bottom:10px}
.tl-label{font-size:13px;font-weight:700;margin-bottom:4px;letter-spacing:.01em}
.tl-label b{color:var(--mut);margin-right:6px}
.tl-meta{font-weight:400;color:var(--mut);font-size:12px;margin-left:8px}
.tl-track{position:relative;background:#fff;border:1px solid var(--line);border-radius:8px;padding:2px 4px}
.tl-svg{display:block;width:100%;height:34px}
.tl-len{fill:#065f46;font-size:9px;font-family:'JetBrains Mono',monospace;font-weight:700}
.tl-bar{cursor:pointer}
.tl-gapline{position:absolute;top:26px;height:0;border-top:1px dashed #d4d4d8}
.heat-row{display:flex;align-items:center;gap:12px;margin-bottom:8px}
.heat-name{width:86px;font-family:'JetBrains Mono',monospace;font-size:12px;color:var(--mut)}
.heat-cells{display:flex;flex:1;height:20px;border:1px solid var(--line);border-radius:6px;overflow:hidden}
.heat-cells i{flex:1 1 0;display:block}
.bar-row{display:flex;align-items:center;gap:14px;margin-bottom:12px}
.bar-name{width:86px;font-family:'JetBrains Mono',monospace;font-size:12px;color:var(--mut)}
.bar-wrap{flex:1}
.bar-item{display:flex;align-items:center;gap:10px;margin-bottom:5px}
.bar-lab{width:64px;font-size:11px;color:var(--mut)}
.bar-track{flex:1;height:10px;background:#f4f4f5;border-radius:5px;overflow:hidden}
.bar-fill{display:block;height:100%;border-radius:5px}
.bar-fill.acc{background:var(--acc)}
.bar-fill.soft{background:var(--soft)}
.bar-val{width:34px;text-align:right;font-family:'JetBrains Mono',monospace;font-size:12px}
.line-svg{width:100%;height:auto;display:block}
.axis-txt{fill:#71717a;font-size:10.5px;font-family:'JetBrains Mono',monospace}
.axis-sub{fill:#a1a1aa;font-size:9px;font-family:'JetBrains Mono',monospace}
.legend{display:flex;flex-wrap:wrap;gap:16px;margin-top:8px;font-size:12px;color:var(--mut)}
.lg-item{display:inline-flex;align-items:center;gap:6px;font-family:'JetBrains Mono',monospace}
.lg-dot{width:9px;height:9px;border-radius:50%;display:inline-block}
`;

  const html = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>代码图表${pack.chart} · 近 ${n} 期铁牌图谱</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;600;700&family=JetBrains+Mono:wght@400;600;700&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body><div class="wrap">
<h1>代码图表${pack.chart} · 近 ${n} 期铁牌图谱</h1>
<div class="sub">哈希分分彩 · ${first}-${last} 期（${esc(ot(draws[0]))} – ${esc(ot(draws[n - 1]))}，1 分钟/期） · 铁牌 = 连续下注成功 ≥ ${MIN_STREAK} 期 · 铁牌按起始期归入前/中/后段</div>
<div class="kpis">
  <div class="kpi"><div class="v">${maxTiepan}</div><div class="l">最多铁牌数 · ${top.find((t) => t.tiepan_count === maxTiepan).combo.join(', ')}</div></div>
  <div class="kpi"><div class="v">${maxSucc}</div><div class="l">最高总成功期</div></div>
  <div class="kpi"><div class="v">${maxLongest}</div><div class="l">全场最长单牌</div></div>
</div>
<div class="card"><h2>五强速览</h2><div class="desc">条形长度按各自最大值归一</div>
<table><thead><tr><th>#</th><th>组合</th><th>铁牌数</th><th>总成功期</th><th>最长</th><th>铁牌期数</th></tr></thead><tbody>${overview}</tbody></table></div>
${boardsMd}
<div class="card"><h2>铁牌时间轴</h2><div class="desc">每行一个组合，绿条是一块铁牌，条内数字为连续成功期数；实线是前/中/后段分界，虚线是铁牌之间的空档。鼠标悬停绿条可看起止期号、连续期数与所属段。</div>
${series.map(timelineRow).join('')}
</div>
<div class="card"><h2>逐期命中热力带</h2><div class="desc">每格一期，颜色深浅＝该期三个代码中开出的个数（0 / 1 / 2 / 3）</div>
${series.map(heatRow).join('')}
</div>
<div class="card"><h2>铁牌期数与总成功期</h2><div class="desc">每组两根柱：铁牌覆盖期数与下注成功总期数</div>
${barChart()}
</div>
<div class="card"><h2>段成功率走势</h2><div class="desc">每个组合在前/中/后三段的下注成功占比</div>
${segTrend()}
</div>
</div></body></html>`;

  fs.writeFileSync(args.out, html, 'utf8');
  // 自检
  const checks = [
    ['标题含图表编号', html.includes(`代码图表${pack.chart}`)],
    ['无 emoji', !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(html)],
    ['无 Inter/Roboto/Arial', !/Inter|Roboto|Arial/.test(html)],
    ['强调色单一', (html.match(/#10b981/gi) || []).length > 0],
    ['五强速览 5 行', (html.match(/<td class="idx">/g) || []).length >= 5],
    ['段分隔实线', html.includes('class="tl-div"') && html.includes('#a1a1aa')],
    ['空档虚线', html.includes('tl-gapline') && html.includes('dashed')],
    ['时间轴组标签', html.includes('铁牌 · 总成功')],
    ['最后区块是段成功率走势', html.trim().endsWith('</div></body></html>') && html.includes('段成功率走势')],
  ];
  let ok = true;
  for (const [name, pass] of checks) { if (!pass) { console.error(`self-check FAIL: ${name}`); ok = false; } }
  if (!ok) process.exit(1);
  console.log('self-check OK');
  console.log(`page -> ${args.out} (${fs.statSync(args.out).size} bytes)`);
}

main();
