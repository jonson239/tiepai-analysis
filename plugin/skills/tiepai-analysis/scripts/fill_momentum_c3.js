#!/usr/bin/env node
// 一次性脚本：填充图表三本批报告的总趋势列 + 5 段势头总结
const fs = require('fs');
const os = require('os');
const path = require('path');

const T = os.tmpdir();
const pack = JSON.parse(fs.readFileSync(path.join(T, 'c3_pack.json'), 'utf8'));
const rpath = path.join(T, 'c3_report.md');
let text = fs.readFileSync(rpath, 'utf8');

const TREND = {
  '01,07,05': '中段爆发 + 后段回落（1→5→3）',
  '12,08,05': '前段主导 + 中后段走平（4→2→2）',
  '11,08,05': '前段独强 + 后段回补（4→1→3）',
  '12,08,04': '前段最厚 + 中后段走平（4→2→2）',
  '03,08,05': '中段发力 + 两头各半（2→3→2）',
};

const MOM = {
1: '规模上铁牌 9 个是五强最多，铁牌覆盖 63 期，单次最长 11 期（71294–71304），总成功 172 期（57.3%）。'
 + '形态是三段 1→5→3，前段只有 1 个，中段一次爆到 5 个，后段回落到 3 个，成功率 50%→59%→63% 一路走高。'
 + '最亮的是中后段连续出手，71281–71289 拿下 9 期、71294–71304 又接一手 11 期。'
 + '收尾上末牌 71343–71348 之后空了 5 期，牌还挂着，热度正在延续。',
2: '规模上铁牌 8 个、总成功 180 期（60.0%），铁牌覆盖 55 期，单次最长 8 期（71140–71147）。'
 + '形态是三段 4→2→2，前段一口气 4 个，中后段各 2 个，成功率 65%→57%→58%，前段 65% 是五强前段最高。'
 + '最亮的是牌型整齐，8 块牌长度全在 6 到 8 期之间，没有特别长的牌也没有断得特别狠的。'
 + '收尾上末牌 71310–71317 之后空了 36 期，热度已经退下去。',
3: '规模上铁牌 8 个、总成功 178 期（59.3%），铁牌覆盖 53 期是五强最少，单次最长 8 期（71084–71091）。'
 + '形态是三段 4→1→3，前段 4 个，中段塌到 1 个，后段回到 3 个，成功率 63%→55%→60%，前段 63% 是五强前段并列最高。'
 + '最亮的是中段被 93 期空窗切开，牌在 71144 就收住，直到 71238 才重新起牌。'
 + '收尾上末牌 71344–71349 之后空了 4 期，牌还挂着，热度正在延续。',
4: '规模上铁牌 8 个、总成功 176 期（58.7%），铁牌覆盖 60 期，单次最长 10 期（71054–71063）。'
 + '形态是三段 4→2→2，前段 4 个，中后段各 2 个，成功率 59%→57%→60%，后段 60% 反而比中段高。'
 + '最亮的是两头都出过长牌，窗口起点就是 71054–71063 一手 10 期，中段 71188–71197 又来一手 10 期。'
 + '收尾上末牌 71288–71293 之后空了 60 期，热度已经退下去。',
5: '规模上铁牌 7 个是五强最少，但总成功 181 期（60.3%）是五强最高，铁牌覆盖 56 期，单次最长 12 期（71255–71266）是全场最长。'
 + '形态是三段 2→3→2，三段都在 2 到 3 之间没有塌陷，成功率 60%→57%→64%，后段 64% 是五强后段最高。'
 + '最亮的是 71255–71266 这手 12 期长牌，直接把后段的 64% 拉了起来。'
 + '收尾上末牌 71330–71336 之后空了 17 期，热度已经退下去。',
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
