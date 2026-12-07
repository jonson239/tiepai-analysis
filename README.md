# tiepai-analysis · 彩票三代码组合铁牌分析（MiniMax Code Skill）

拉取「哈希分分彩」(彩种 6001) 最近 N 期开奖，套用指定**代码图表**(1-9) 里 12 个代码 × 250 组
「三号码组合」的用户自定义映射，统计全部 64 个三代码组合的下注成败与**铁牌**(连续下注成功 ≥ 6 期)。

产出：

- 5 张榜单（铁牌总数 TOP5 / 300期·近100期·近50期·近30期投注成功次数 TOP5）
- TOP5 铁牌报告（每名含「一、铁牌总数」「二、前中后段走势与密集度」「三、各铁牌起止期数明细」）
- 「## 哪些三代码组合在投注成功上在升温？」章节
- 「## 下注清单」章节
- 一张可视化「铁牌图谱」HTML 页

## 目录结构

```plaintext
tiepai-analysis/
  SKILL.md                 技能正文（frontmatter name = tiepai-analysis）
  references/
    output-format.md       输出格式规范（报告结构、势头写法、图表页视觉规范）
    api.md                 开奖结果 API 说明
  scripts/                 Node 流水线（零第三方依赖）
    run_batch.js           一键跑完整批次（入口）
    tiepan.js              拉数 + 组合映射 + 成败判定 + 铁牌切分 + 榜单 + 报告骨架
    heat_report.js         生成「升温」章节
    bet_list.js            生成「下注清单」
    verify.js              独立复算逐格对账（必须输出 ALL PASS）
    render_viz_page.js     渲染铁牌图谱 HTML
    serve.js               本地预览静态服务
    fill_momentum.js       通用：填总趋势列 + 5 段势头总结（按当前 pack 现算，任何批次可用）
    build_charts.py        从 9 个《代码图表》docx 重建 data/charts.json（仅重建时需要 Python 3）
  data/
    charts.json            9 张代码图表的三号码组合映射（164 KB）
  .minimax-plugin/plugin.json   Plugin 清单（仓库根目录即一个完整 Plugin 包）
  icon.png                       Plugin 图标
  skills/tiepai-analysis/        技能在 Plugin 包内的副本（与根目录技能同一份内容）
  plugin/                        同一份 Plugin 包再放一份在子目录，便于按“Plugin 子目录”方式导入
    .minimax-plugin/plugin.json
    icon.png
    skills/tiepai-analysis/
```

> 仓库根目录同时满足两种形态：根目录有 `SKILL.md`（可直接当技能装），也有
> `.minimax-plugin/plugin.json`（可直接当 Plugin 装）。`skills/tiepai-analysis/` 与根目录的
> 技能文件是同一份内容的两份拷贝，改动时需同步。

## 怎么用

### 方式一：在 MiniMax Code 里导入（换机可用）

「插件 · 技能 → 创建 → 从 Git 仓库导入」→ 粘贴本仓库地址：

```text
https://github.com/<你的账号>/tiepai-analysis
```

导入后会落到本机的 `<dataDir>/skills/tiepai-analysis/`，即可在「@ 引用 → 技能」里选到
`tiepai-analysis`，或在对话框直接说「帮我分析这个代码图表的近300期的数据：代码图表三」触发。

### 方式二：走插件市场上架（桌面端）

在官方投稿表单里选择 **来源类型 = GitHub**，填写：

- 公开仓库根地址：`https://github.com/<你的账号>/tiepai-analysis`
- Plugin 子目录：留空即可（根目录就是 Plugin 包）；若表单必填，填 `plugin` 也可以

「启用端」可勾 **桌面端 + 云端**：整条流水线是零第三方依赖的 Node 脚本，只需要「Node 18+ +
可写目录 + 能访问 api.qkltj.com」，不依赖任何桌面端专属能力（内置 Browser 实测只是可选加分项）。
云端侧的验收流程写在 `SKILL.md` 的「云端可用性说明」一节：跑 `run_batch.js` 拿到
`ALL PASS` 与 `self-check OK` 即通过。

## 跑起来

```powershell
# 完整批次（拉数 → 报告 → 势头总结 → 升温章节 → 下注清单 → 校验 → 图谱页）
node scripts/run_batch.js --chart 3 --rows 300 --top 5 --out-dir "<输出目录>"
# 离线重跑同一批数据（复用本地开奖缓存，不联网）
node scripts/run_batch.js --chart 3 --rows 300 --top 5 --out-dir "<输出目录>" --reuse-draws
```

- **解释器**：Node 18+，零第三方依赖。Windows 上若 PATH 里没有 node，可借用 MiniMax Code 自带的
  Electron：`$env:ELECTRON_RUN_AS_NODE='1'; node = '<MiniMax Code.exe>'`
- **只有重建 `data/charts.json` 时才需要 Python 3**（`build_charts.py` 只用标准库）
- 校验脚本 `verify.js` 必须输出 `ALL PASS`；图谱页渲染器会输出 `self-check OK`

## 数据说明

- 开奖数据来自 `https://api.qkltj.com/api/draw-result?code=6001&rows=N`（1 期/分钟）
- `data/charts.json` 存的是每个代码的 250 组「不含集合」，满足「每期开奖每组恰好 1 个代码不开出」
- 若需要用自己的《代码图表》docx 重建：

  ```bash
  python scripts/build_charts.py --docx-dir "<含 01.代码图表一.docx ... 的目录>"
  ```

  脚本会校验三条不变量：每个代码 750 组组合、每组 4 个代码的「不含集合」各 250 组、
  组内两两不相交且并集覆盖 000-999。

## 隐私

`data/charts.json` 是 9 张代码图表的映射数据，属于数据提供方的自有资料。
若不希望公开，可从仓库中删除该文件，并改用 `scripts/build_charts.py` 从自己的 docx 重建。
