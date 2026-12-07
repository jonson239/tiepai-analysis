---
name: tiepai-analysis
description: |
  分析300分钟铁牌数以及冷热程度。Use this skill when the user says
  "帮我分析这个代码图表的近300期的数据：代码图表N"（N=1..9），且要的是「铁牌 / 冷热 / 升温 / 铁牌图谱页」这套口径。
  注意：这条指令不带「（可以不连续的总的下注成功数）」后缀；带该后缀的请求属于 sanmazongshu 技能。
  产出：5 张榜单 + TOP5 铁牌报告 + 升温章节 + 下注清单 + 铁牌图谱页。
---

> 用户触发语：帮我分析这个代码图表的近300期的数据：代码图表N（N = 1..9 的代码图表编号）
> （这条指令不带「（可以不连续的总的下注成功数）」后缀；带后缀的走 sanmazongshu 技能）

> **运行环境：Node 18+，不依赖任何桌面端专属能力。** 流水线全部是零第三方依赖的
> Node 脚本，只需要「能执行 node + 有可写临时目录 + 能访问 api.qkltj.com」三件事，
> 桌面端与云端会话都能跑。内置 Browser 实测只是可选的加分项（见第 6 步），没有 Browser
> 也不影响交付与验收。


# Lottery 铁牌分析

## Inputs to collect

- **代码图表编号（1-9）—— 唯一不可省略的输入。** 9 个图表的「三号码组合」定义彼此独立，
  同一个代码号在图表一和图表二里对应的组合完全不同，跨图表混用会让全部结论失效。
  用户没指定就问，不要默认取 1。
- **期数**（默认 300 期）。
- **TOP N**（默认 5）。
- **铁牌门槛**（默认连续成功 ≥ 6 期）。门槛是批次级口径：`run_batch.js --min-streak N` 一次传到底，
  `tiepan.js` 把它写进 `pack.min_streak`，升温章节、下注清单、独立校验、图谱页都从 pack（或同一参数）读取，
  不再各自默认或写死 6；报告首行也会写明「铁牌门槛：连续成功 ≥ N 期」，校验器会比对这行。

其余参数（分组 A/B/C、铁牌定义、期数分段）由本技能固定，不随用户变化。

## Runtime

整条流水线是 **Node 版**（零第三方依赖，Node 18+）。解释器用 PATH 里的 `node`：

```powershell
$node = 'node'                 # 桌面端若 PATH 无 node，可借用 Electron：
                                          # $env:ELECTRON_RUN_AS_NODE='1'; $node = '<MiniMax Code.exe>'
$S = '<skill-root>/scripts'    # skill-root = 本 SKILL.md 所在目录
$T = $env:TEMP                 # 任意可写目录（云端用工作区目录即可）
```

不要申请安装 Python。

### 云端可用性说明（云端上架时用）

云端会话只要满足下面三条就能跑完整条流水线，**不需要桌面端专属能力**：

1. 运行时里有 **Node 18+**（`node --version` 可验证）；
2. 有**可写目录**放中间产物（`c3_pack.json` / `c3_draws.json` / `c3_report.md`）；
3. 能**访问** `https://api.qkltj.com/api/draw-result?code=6001&rows=N`（拉开奖数据）。

云端验收流程与桌面端一致：跑 `scripts/run_batch.js --chart <N> --rows 300 --top 5 --out-dir <目录>`，
看到 `ALL PASS`（报告逐格对账）与 `self-check OK`（图表页结构自检）即视为通过；
两项都是脚本自带的校验，不依赖 Browser 截图。图表页是静态 HTML，用户自行用浏览器打开即可预览，
云端会话若提供内置 Browser 可再补一次人工实测，没有也不影响交付。

## 一键运行（推荐入口）

```powershell
& $node "$S\run_batch.js" --chart <N> --rows 300 --top 5 --out-dir "<当前会话工作区>"
```

它按固定顺序跑完：tiepan → fill_momentum.js → heat_report → bet_list → verify → render_viz_page，
并自动删掉同图表的旧名页面（文件名用**中文数字**：代码图表三-…）。
默认每次都联网取最新开奖；加 `--reuse-draws` 才复用本地开奖缓存。

## Pipeline（固定顺序，逐步执行）

```powershell
# 1) 拉数 + 统计 + 报告骨架（含 5 张榜单、5 个组合块、{{MOMENTUM_n}} 占位符）
& $node "$S\tiepan.js" --chart <N> --rows 300 --top 5 --save-draws "$T\cN_draws.json" --out "$T\cN_report.md" --pack "$T\cN_pack.json"

# 2) 填总趋势列 + 5 段势头总结（通用脚本，按当前 pack 现算）
& $node "$S\fill_momentum.js" --chart <N>

# 3) 末尾追加「哪些三代码组合在投注成功上在升温？」（脚本生成，不手写）
& $node "$S\heat_report.js" --pack "$T\cN_pack.json" --draws "$T\cN_draws.json" --chart <N> --append-to "$T\cN_report.md"

# 4) 末尾追加「下注清单」（脚本生成，不手写）
& $node "$S\bet_list.js" --pack "$T\cN_pack.json" --draws "$T\cN_draws.json" --chart <N> --append-to "$T\cN_report.md"

# 5) 独立复算逐格对账，必须 ALL PASS
& $node "$S\verify.js" "$T\cN_report.md" "$T\cN_draws.json" --chart <N>

# 6) 渲染可视化图谱页
& $node "$S\render_viz_page.js" --pack "$T\cN_pack.json" --draws "$T\cN_draws.json" --out "<workspace>\代码图表<N>-<起期>-<止期>-铁牌图谱.html"
```

**关键坑**

- `--draws-file` 是**输入**（读已有开奖缓存），`--save-draws` 是**输出**（写开奖缓存）。
  第一步只给 `--save-draws`；重跑同批数据时两个都给。
- 步骤必须**严格按序、逐条单独执行**。填势头的脚本会把占位符替换掉，若在它之前重跑
  `tiepan.js`，占位符会重新出现、校验必然失败。
- 每批只统计**当下最新**数据；不跨批次混用。期号 = `expect` 后 5 位（`202612071054` → `71054`）。
- 临时 md/json 只是中间产物，交付物是**对话框里的报告全文** + 图表页文件。

## Procedure

1. **确定代码图表编号**，并在整个流程中只用这一个编号。脚本 `--chart` 参数与报告标题、
   数据窗口都写明编号，便于用户核对没有串表。

2. **跑脚本，把确定性计算全部交给它。** 拉取、组合→代码映射、下注成败、铁牌切分、排名、
   报告骨架渲染都是机械计算，手算 300 期 × 64 组合必然出错。

3. **读 `cN_pack.json`，写 5 段「势头总结」与「总趋势」列。** 骨架里每处是
   `{{MOMENTUM_1}}` … `{{MOMENTUM_5}}` 占位符。用 pack 里的这些字段写：
   - `tiepan_count` / `success_periods` / `success_rate` —— 规模与基本盘
   - `longest_streak` / `streak_lengths` —— 最长牌与牌长分布
   - `segments[]`（每段的 `tiepan` / `success` / `rate`）—— 三段密度对比
   - `min_gap` / `max_gap` / `gaps` —— 铁牌间隔，判断「刚断即连」还是「断很久」
   - `last_tiepan` —— 末牌位置，判断是否正在延续

   **势头总结写法（四拍，约 150–220 字，4–6 句）**：规模 → 形态 → 亮点 → 收尾状态。
   只引用本批 pack 的数字；只在同批 TOP 5 之间做比较；收尾状态口径：
   末牌后空 3–10 期 = 正在延续，空更久 = 热度退去，0 期 = 牌还挂着。
   **总趋势列**：「前半句 + 后半句」词库，括号内三段数字原样保留，例如
   「中段爆发 + 后段回落（1→5→3）」。`scripts/fill_momentum.js` 会按当前 pack 现算这两项；
   若要更贴人味的措辞，可在它生成后手工改写报告里的势头段落（改完必须重跑 `verify.js`）。

4. **自检。** `verify.js` 用另一套实现从 charts.json + draws 重算，逐格对账报告文本：
   铁牌榜 9 列、四张 6 列表的数值与排序口径、5 个组合块的「一、」与「三、明细」逐行命中代码、
   占位符必须清空。必须输出 `ALL PASS`；出现 `失败 N 项` 就先修报告再交付。

5. **把最终报告直接发在对话框里。** 报告全文一次性贴出，不要只给摘要或只给文件路径。

6. **渲染并（可选）实测图表页。** `render_viz_page.js` 会输出 self-check（标题/无 emoji/
   无 Inter·Roboto·Arial/强调色 #10b981/五强速览/段分隔实线/空档虚线/时间轴组标签/
   末区块为「段成功率走势」），**这一项自检就是交付门槛**。如果当前环境提供内置 Browser，
   再补一次人工实测：`scripts/serve.js <目录> <端口>` 起静态服务 → `mcp_browser` 的
   `run_script` 读 `h2` 与 `table tbody tr`，核对区块顺序与数值、确认 console 无 error；
   没有 Browser 的环境（例如云端）跳过这一步即可，不影响交付。

## Output contract

**完整格式规范在 `references/output-format.md`**（报告 5 表、组合块、势头四拍、升温章节、
下注清单、新期核验表、图表页视觉与区块顺序）。下面是摘要：

- 首行：`{N} 期（{首期}-{末期}）三代码组合铁牌统计 · TOP {N}`
- 紧接着 **5 张表**（顺序固定）：
  1. `📊 铁牌总数 TOP5` —— 9 列：
     `排名 | 组合 (A｜B｜C) | 铁牌数 | 总成功期 | 单次最长 | 前段 | 中段 | 后段 | 总趋势`
  2. `📊 {N}期总投注成功次数 TOP {N}`
  3. `📊 近100期投注成功次数 TOP {N}`
  4. `📊 近50期投注成功次数 TOP {N}`
  5. `📊 近30期投注成功次数 TOP {N}`
     后四张 6 列：`排名 | 组合 | 总成功期 | 成功率 | 铁牌数 | 单次最长`
- 排序口径：后四张 6 列表统一按 **总成功期降序 → 铁牌数降序 → 组合字典序**；
  铁牌榜是另一套排序（铁牌数 → 总成功期）。两套不要混。
- 「总成功期」= 这批期数里「下注成功」的总期数（含不足 6 期的短成功段），
  **不等于**铁牌覆盖期数之和（后者在 pack 里是 `tiepan_periods`，只备查、不进报告）。
- 近 100/50/30 期 = 本批窗口最后 N 期，窗口内重算总成功期、成功率、铁牌数、单次最长；
  跨窗口起点的连续段不计铁牌。
- **不要**追加固定元信息块（排序规则/数据窗口/分组定义/下注成败定义/铁牌定义/三段期号范围）——
  2026-10-21 用户明确要求删除，以后一律不写。
- 然后是第 1 到第 N 名，每名一个块，**块内顺序固定**：
  1. ` 第 {rank} 名：组合 …（A:… | B:… | C:…）` —— 与 `一、` 之间空一行
  2. `一、铁牌总数：X 个（总成功 Y 期，单次最长 Z 期）`
  3. `二、前中后段走势与密集度分析：` —— 三段逐段列出铁牌，段标题行、每条铁牌行、
     每个 `【隔X期】` 各自独占一行，**行尾两个空格**做硬换行；**不要用代码块**。
     每段最后一块铁牌之后也写 `【隔X期】`。
  4. `势头总结：{自己的分析}`
  5. `三、各铁牌起止期数明细：` —— **用代码块**，每块铁牌先写起止期与连续成功期数，
     再逐期写 `{期号} 期 ({命中代码}:{n}个) → 成功`。
- **贴进对话框时必须保留「二、」板块每行末尾的两个空格**，否则走势会塌成一行。
- 报告末尾接两节，**都由脚本生成**：
  `## 哪些三代码组合在投注成功上在升温？`（heat_report.js）与 `## 下注清单`（bet_list.js）。
- 报告尾不追加跨批次对比，除非用户明确给了两批数据。

`【隔X期】` 的 X = 下一块铁牌起始期 − 当前铁牌结束期 − 1（夹在中间、没出铁牌的期数）。

## 图表页（可视化图谱）

- 文件名：`代码图表{N}-{起期}-{止期}-铁牌图谱.html`，放在当前会话工作区。
  **改批就要删旧名文件**，同一图表只留当批这一份（其它图表的页面不动）。
- 视觉规范：`#fafafa` 底、白卡、zinc 边、单一强调色 `#10b981`、Outfit + JetBrains Mono；
  禁 Inter/Roboto/Arial、禁纯黑、禁 emoji、禁三等分卡片、禁 `border-l-4`。
- 区块顺序：五强速览 → 4 张投注成功次数榜 → 铁牌时间轴 → 逐期命中热力带 →
  铁牌期数与总成功期 → **段成功率走势（最后一个）**。牌长结构区块已删除，不要加回来。
- 时间轴/热力带/柱状图取 `pack["top"]`（铁牌榜 TOP 5），与成功率榜分离。
- 时间轴组标签「N 铁牌 · 总成功 M」≥13px 加粗；绿条内标连续期数；悬停显示起止期号/
  连续期数/所属段；段分隔线实线 `1px solid #a1a1aa`；横轴空档 `.tl-gapline` 虚线。

## Failure handling

- **API 拉取失败 / 返回期数不足**：期数少于 50 直接报错，把实际拿到的期数告诉用户。
- **`ERROR: 组合 xxx 在组 X 的不含代码数为 0`**：`data/charts.json` 与实际图表不符，
  需要用 `scripts/build_charts.py` 从最新 docx 重建。不要绕过。
- **用户指定的图表编号不在 1-9**：直接问，不要默认。
- **期数 < 200 时分段不足三段**：前段恒为前 100 期，中段接下来 100 期，剩下的进后段；
  ≤100 期只有前段，≤200 期只有前段+中段，空后段该列填 0。
- **期号跨天**：`expect` = `YYYYMMDD` + 当日分钟数，跨零点时序号会跳回；期号字符串仍唯一可排序，
  统计不受影响，但别把 `【隔X期】` 算成字符串差值。
- **`verify.js` 报「报告缺少「本批热代码」行 / 缺少「铁牌门槛」声明行」**：这两行由 `bet_list.js` 与
  `tiepan.js` 生成，旧版本报告里没有；请用当前流水线重跑一遍（`run_batch.js` 会先写门槛声明、再追加下注清单），
  不要拿旧报告直接校验。
- **用户要求改铁牌门槛或分段规则**：`--min-streak N` 改门槛（整条流水线统一生效，校验用同一门槛独立复算）；
  改分段规则要改脚本，并同步更新 `references/output-format.md`。
- **Browser 报 `SKILL_REQUIRED`**：先单独调用 `skill(name='browser-use:control-in-app-browser')`，
  再调 `mcp_browser`。上下文压缩后技能凭证失效，需重新加载一次。
- **`mcp__mcode-browser__*` 报 `install_extension`**：那是 Chrome 扩展通道；改用内置
  Browser（`mcp_browser`），不要停下来等用户装扩展。

### 重建代码图表数据

用户更新了 9 个「代码图表」docx 后，用 `scripts/build_charts.py` 重新解析 docx，
并校验三条不变量：每个代码 750 组组合、每组 4 个代码的「不含集合」各 250 组、
组内两两不相交且并集覆盖 000-999。校验不过就报错退出。

```bash
python scripts/build_charts.py --docx-dir "<含 01.代码图表一.docx ... 的目录>"   # 输出 data/charts.json
```

该脚本只依赖 Python 3 标准库（用 zipfile 读 docx），**主分析流水线不需要 Python**；
本机若没有 Python，用任意一台有 Python 3 的机器重建后，把 `data/charts.json` 拷回即可。

## Windows (win32) platform notes

- 解释器用 Node（`node`）；本机 PATH 无 node 时用 `ELECTRON_RUN_AS_NODE=1` 借用 MiniMax Code 的 Electron。不要用 python/python3。
- 写文件用 `--out` / `--pack` / `--save-draws` 传绝对路径，别依赖当前工作目录。
- 脚本输出是 UTF-8；用 Read 工具读，不要用 `Get-Content`（PowerShell 5.1 按系统 ANSI
  代码页解码，中文会乱码）。
- **中文不要经 inline shell 传递。** 本机 PowerShell 5.1 默认代码页是 GB2312，命令行里内联的
  中文会被静默转码成乱码。要写中文内容（如自己起草的「势头总结」），用 Write 工具写 UTF-8
  文件，再用纯 ASCII 的命令拼接。
- **删除文件**按运行环境允许的方式处理（Windows 上 `Remove-Item`/`Move-Item` 可能被安全策略拦截）。
- **`skill()` 不可用时直接读文件。** 全部内容在 `SKILL.md`、`references/output-format.md`、
  `references/api.md`、`scripts/*.js`、`data/charts.json`。

## Examples

**Input**:「帮我分析这个代码图表的近300期的数据：代码图表三」

**Output**: 贴出「300 期（71054-71353）三代码组合铁牌统计 · TOP 5」全文：5 张表 → 5 个组合块
→ 「升温」章节 → 「下注清单」，并交付 `代码图表三-71054-71353-铁牌图谱.html`。
