#!/usr/bin/env node
// run_batch.js — 代码图表铁牌分析：一键跑完整批次
// 用法: node run_batch.js --chart 3 --rows 300 --top 5 --out-dir "<workspace>" [--refresh]
// 步骤: tiepan -> fill_momentum_c<N>.js(可选) -> heat_report -> bet_list -> verify -> render_viz_page
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SCRIPTS = __dirname;
const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) {
    const k = a.slice(2);
    const v = (i + 1 < process.argv.length && !process.argv[i + 1].startsWith('--')) ? process.argv[++i] : 'true';
    args[k] = v;
  }
}

const chart = Number(args.chart);
if (!chart || chart < 1 || chart > 9) {
  console.error('ERROR: 需要 --chart 1..9');
  process.exit(1);
}
const rows = Number(args.rows || 300);
const top = Number(args.top || 5);
const outDir = args['out-dir'] || process.cwd();
const refresh = args.refresh === 'true';

const T = os.tmpdir();
const draws = path.join(T, 'c' + chart + '_draws.json');
const pack = path.join(T, 'c' + chart + '_pack.json');
const report = path.join(T, 'c' + chart + '_report.md');

const run = (script, a) => {
  execFileSync(process.execPath, [path.join(SCRIPTS, script)].concat(a), { stdio: 'inherit' });
};

// 1) 拉数 + 统计 + 报告骨架
const tiepanArgs = ['--chart', String(chart), '--rows', String(rows), '--top', String(top),
  '--out', report, '--pack', pack];
if (refresh || !fs.existsSync(draws)) tiepanArgs.push('--save-draws', draws);
else tiepanArgs.push('--draws-file', draws);
run('tiepan.js', tiepanArgs);

// 2) 填总趋势列 + 5 段势头总结（本图表/批次专用脚本）
const fill = path.join(SCRIPTS, 'fill_momentum_c' + chart + '.js');
let momentumFilled = true;
if (fs.existsSync(fill)) {
  run(path.basename(fill), []);
} else {
  momentumFilled = false;
  console.warn('[warn] 缺少 ' + path.basename(fill) + '：总趋势列仍是机械标签，{{MOMENTUM_n}} 占位符未填。');
}

// 3) 升温章节 + 4) 下注清单
run('heat_report.js', ['--pack', pack, '--draws', draws, '--chart', String(chart), '--append-to', report]);
run('bet_list.js', ['--pack', pack, '--draws', draws, '--chart', String(chart), '--append-to', report]);

// 5) 独立复算逐格对账
const verify = execFileSync(process.execPath, [path.join(SCRIPTS, 'verify.js'), report, draws,
  '--chart', String(chart)], { encoding: 'utf8' });
console.log(verify.trim());
if (!/ALL PASS/.test(verify)) {
  console.error('ERROR: 校验未通过，先修报告再交付。');
  process.exit(1);
}

// 6) 渲染图表页，并清掉同图表的旧名页面
const p = JSON.parse(fs.readFileSync(pack, 'utf8'));
const short = (s) => String(s).slice(-5);
const CN = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const cn = CN[chart];
const pageName = '代码图表' + cn + '-' + short(p.periods.first) + '-' + short(p.periods.last) + '-铁牌图谱.html';
const pagePath = path.join(outDir, pageName);
const prefix = '代码图表' + cn + '-';
for (const f of fs.readdirSync(outDir)) {
  if (f.startsWith(prefix) && f.endsWith('.html') && f !== pageName) {
    fs.unlinkSync(path.join(outDir, f));
    console.log('removed old page -> ' + f);
  }
}
run('render_viz_page.js', ['--pack', pack, '--draws', draws, '--out', pagePath]);

console.log('');
console.log('report -> ' + report);
console.log('page   -> ' + pagePath);
if (!momentumFilled) {
  console.log('');
  console.log('下一步：写 scripts/fill_momentum_c' + chart + '.js（照抄 fill_momentum_c1.js，改 TREND/MOM 两张表），');
  console.log('然后重跑本脚本，或只跑：node fill_momentum_c' + chart + '.js && node heat_report.js … && node bet_list.js … && node verify.js …');
}
