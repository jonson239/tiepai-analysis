#!/usr/bin/env node
// run_batch.js — 代码图表铁牌分析：一键跑完整批次
// 用法: node run_batch.js --chart 3 --rows 300 --top 5 --out-dir "<workspace>" [--reuse-draws]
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
const minStreak = Number(args['min-streak'] || 6);   // 铁牌门槛：整条流水线统一口径
const outDir = args['out-dir'] || process.cwd();
const reuse = args['reuse-draws'] === 'true';

const T = os.tmpdir();
const draws = path.join(T, 'c' + chart + '_draws.json');
const pack = path.join(T, 'c' + chart + '_pack.json');
const report = path.join(T, 'c' + chart + '_report.md');

const run = (script, a) => {
  execFileSync(process.execPath, [path.join(SCRIPTS, script)].concat(a), { stdio: 'inherit' });
};

// 1) 拉数 + 统计 + 报告骨架
const tiepanArgs = ['--chart', String(chart), '--rows', String(rows), '--top', String(top),
  '--min-streak', String(minStreak), '--out', report, '--pack', pack];
// 默认每次都联网取最新开奖；--reuse-draws 才复用本地文件。
// 两种情况都写 --save-draws，保证 draws 文件里的期数与报告窗口完全一致（verify 会按文件复算）。
if (reuse && fs.existsSync(draws)) tiepanArgs.push('--draws-file', draws);
tiepanArgs.push('--save-draws', draws);
run('tiepan.js', tiepanArgs);

// 2) 填总趋势列 + 5 段势头总结（通用脚本，按当前 pack 现算）
const fill = path.join(SCRIPTS, 'fill_momentum.js');
let momentumFilled = true;
if (fs.existsSync(fill)) {
  run('fill_momentum.js', ['--chart', String(chart)]);
} else {
  momentumFilled = false;
  console.warn('[warn] 缺少 fill_momentum.js：总趋势列仍是机械标签，{{MOMENTUM_n}} 占位符未填。');
}

// 3) 升温章节 + 4) 下注清单
run('heat_report.js', ['--pack', pack, '--draws', draws, '--chart', String(chart), '--min-streak', String(minStreak), '--append-to', report]);
run('bet_list.js', ['--pack', pack, '--draws', draws, '--chart', String(chart), '--min-streak', String(minStreak), '--append-to', report]);

// 5) 独立复算逐格对账
const verify = execFileSync(process.execPath, [path.join(SCRIPTS, 'verify.js'), report, draws,
  '--chart', String(chart), '--pack', pack, '--min-streak', String(minStreak)], { encoding: 'utf8' });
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
run('render_viz_page.js', ['--pack', pack, '--draws', draws, '--min-streak', String(minStreak), '--out', pagePath]);

console.log('');
console.log('report -> ' + report);
console.log('page   -> ' + pagePath);
if (!momentumFilled) {
  console.log('');
  console.log('下一步：补上 scripts/fill_momentum.js，或手填 {{MOMENTUM_n}} 后重跑 verify。');
}
