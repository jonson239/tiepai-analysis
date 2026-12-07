#!/usr/bin/env node
// 一次性脚本：填充图表一本批报告的总趋势列 + 5 段势头总结
const fs = require('fs');
const os = require('os');
const path = require('path');

const T = os.tmpdir();
const pack = JSON.parse(fs.readFileSync(path.join(T, 'c1_pack.json'), 'utf8'));
const rpath = path.join(T, 'c1_report.md');
let text = fs.readFileSync(rpath, 'utf8');

const TREND = {
  '12,07,09': '前段最厚 + 后段回补（4→2→3）',
  '01,08,10': '前段独强 + 中后段走平（4→1→2）',
  '01,07,09': '前段爆发 + 中后段熄火（5→1→1）',
  '11,07,05': '中段独强 + 两头各半（2→3→2）',
  '11,07,09': '中段发力 + 后段走强（1→3→2）',
};

const MOM = {
1: '规模上铁牌 9 个是五强最多，铁牌覆盖 72 期，单次最长 13 期（70792–70804）是全场最长，总成功 173 期（57.7%）。'
 + '形态是三段 4→2→3，前段最厚、中段塌陷、后段回补，成功率 59%→50%→64%，后段 64% 明显回升。'
 + '最亮的是中段之后的连击，70775–70785 十一期、70792–70804 十三期两手上双位数牌。'
 + '收尾上末牌 70840–70846 之后空了 8 期，牌还挂着，热度正在延续。',
2: '规模上铁牌 7 个、总成功 179 期（59.7%），铁牌覆盖 51 期，单次最长 10 期（70727–70736）。'
 + '形态是三段 4→1→2，前段独强、中段只剩 1 个、后段回到 2 个，成功率 62%→57%→60%，前段 62% 是五强前段并列最高。'
 + '最长空窗 80 期把中后段切开，最短间隔 2 期是刚断即连。'
 + '收尾上末牌 70807–70814 之后空了 40 期，热度已经退下去。',
3: '规模上铁牌 7 个、总成功 175 期（58.3%），铁牌覆盖 44 期是五强最少，单次最长 8 期（70780–70787）。'
 + '形态是三段 5→1→1，前段 5 个铁牌连成一片、中后段各只剩 1 个，成功率 62%→52%→61%，中段 52% 是五强中段最低。'
 + '最密的是前段，70557 到 70583 之间 4 块牌只隔 1 到 6 期。'
 + '收尾上末牌 70780–70787 之后空了 67 期，已经熄火了。',
4: '规模上铁牌 7 个、总成功 173 期（57.7%），铁牌覆盖 49 期，单次最长 9 期（70814–70822）。'
 + '形态是三段 2→3→2，中段最厚、前后两段各 2 个，成功率 60%→57%→56% 逐段走弱，后段 56% 是五强后段最低。'
 + '最长空窗 62 期出现在中段之前，最短间隔 2 期是刚断即连。'
 + '收尾上末牌 70814–70822 之后空了 32 期，热度已经退下去。',
5: '规模上铁牌 6 个是五强最少，但总成功 190 期（63.3%）是五强最高，铁牌覆盖 42 期，单次最长 10 期（70833–70842）。'
 + '形态是三段 1→3→2，中段发力，成功率 66%→59%→65% 三段都高于其他组合。'
 + '牌短而密，6 块牌全是 6 到 10 期，最短间隔 20 期是五强里最规整的，没有刚断即连。'
 + '收尾上末牌 70833–70842 之后空了 12 期，热度已经退下去。',
};

const lines = text.split('\n');
const out = [];
let rank = 0;
for (const line of lines) {
  const m = /^\|\s*(\d+)\s*\|/.exec(line);
  if (m) {
    const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((s) => s.trim());
    if (cells.length === 9) {
      const r = Number(m[1]);
      const t = pack.top[r - 1];
      const [a, b, c] = t.combo;
      const key = `${a},${b},${c}`;
      const sc = t.segments.map((s) => s.tiepan);
      while (sc.length < 3) sc.push(0);
      out.push(`| ${r} | ${a}, ${b}, ${c} | ${t.tiepan_count} | ${t.success_periods} | ${t.longest_streak} | ${sc[0]} | ${sc[1]} | ${sc[2]} | ${TREND[key]} |`);
      rank++;
      continue;
    }
  }
  out.push(line);
}
text = out.join('\n');

for (let i = 1; i <= 5; i++) {
  const tok = `{{MOMENTUM_${i}}}`;
  if (!text.includes(tok)) { console.error(`ERROR: 缺少占位符 ${tok}`); process.exit(1); }
  text = text.split(tok).join(MOM[i]);
}

fs.writeFileSync(rpath, text, 'utf8');
for (let i = 1; i <= 5; i++) console.log(i, 'len', MOM[i].length);
console.log('rows rebuilt', rank, 'placeholders left', (text.match(/\{\{MOMENTUM/g) || []).length);
