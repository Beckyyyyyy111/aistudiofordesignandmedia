# design-agent

联网感知的文生图 CLI。输入一句设计需求，先用 Tavily 搜索当下相关的设计趋势/风格参考，再把搜索结果融入 prompt，用 fal 生成图片。

## 用法

```bash
npm install
cp .env.example .env   # 填入 TAVILY_API_KEY 和 FAL_KEY
npm start -- --brief "minimalist fintech app onboarding screen" --headline "Welcome to Nova" --subtitle "Track spending and save smarter" --cta "Get Started" --n 2
```

生成的图片和元数据（搜索参考、最终 prompt）保存在 `output/<timestamp>/`。

## 参数

- `--brief`：设计需求描述（必填）
- `--format`：内容类型，`app`（默认，App/产品 UI 截图）/ `poster`（海报，1024×1536 竖版，带装饰边框风格）/ `wechat`（公众号封面图，1200×500 横版）。不同类型用不同的 prompt 模板、画布比例、文字排版位置——`app` 会让 fal 画手机/设备外壳，`poster`/`wechat` 明确禁止画任何设备 mockup，只画纯图形/插画
- `--headline` / `--subtitle` / `--cta`：真正的文案内容，会作为可编辑文字图层写进 PSD（不填 headline 时用 brief 自动生成一个；`app` 格式下 cta 默认 "Get Started"，`poster`/`wechat` 默认不生成 cta）
- `--n`：生成图片数量，默认 1
- `--poster-width` / `--poster-height`：海报画布尺寸（512–2048px）；dashboard 提供社交竖版、Story、方形、A4 横/竖版、横屏和自定义尺寸
- `--sponsor-logo <path>`：可重复传入赞助商 Logo，作为可移动/删除的独立图片层
- `--sticker-prompt` / `--sticker-count`：让 fal 生成 0–4 个装饰贴图或插画，自动去白底、裁切透明边缘，并作为可移动/删除的独立图片层
- `--no-layers`：跳过图层拆分，只输出 flat PNG（更快，但会让 fal 直接把文字画进图里，画出来的文字是乱码）

```bash
# 海报
npm start -- --brief "summer music festival, tropical sunset, palm trees" --format poster --headline "SUMMER BEATS" --subtitle "August 22-24 · Live on the Beach"

# 公众号封面图
npm start -- --brief "productivity tips for remote workers" --format wechat --headline "5 Habits of Productive Remote Teams"
```

## 图层拆分（可编辑 PSD，多目标 + 真文字图层）

`poster` 模式在 dashboard 中每次只生成一张海报，背景、文字、赞助商 Logo 和 fal 贴图/插画都是独立图层。可以在网页中直接改文字、字体、字号，移动或删除文字和图片，然后重新生成 PNG/PSD。

默认流程：

1. 生成图时明确要求 fal **不画任何文字**，只画图标/按钮形状/布局（避免扩散模型画出的乱码文字）
2. 用 `fal-ai/sam2/auto-segment` 对生成图做多目标分割，找出图标、按钮形状等独立元素（自动去重，避免大块区域和它包含的小元素重复入选）
3. 每个选中的物体单独抠图（本地用 sharp 处理，按各自的最小包围盒裁剪，不额外调用 fal）
4. 用 `fal-ai/flux-lora/inpainting` 依次把抠掉的区域补回干净背景
5. `--headline` / `--subtitle` / `--cta` 写成**真正的 PSD 文字图层**（不是图片），CTA 会自动尝试对齐到分割出的按钮形状上
6. 用 `ag-psd` 写成 `Background` + `Object 1..N` + `Headline` / `Subtitle` / `CTA Label` 的多图层 PSD

用法：用浏览器打开 [photopea.com](https://www.photopea.com)（免费的网页版 PS），把 `.psd` 文件拖进去。文字图层可以直接双击选中改字、改字体颜色；图标/按钮图层可以单独拖动、隐藏、替换。编辑完 File → Export as → PNG 导出最终成品。

## 已知局限

- **文字有时仍会被画进底图**：扩散模型不总是 100% 服从"不要画文字"的指令，个别生成结果里背景/图标图层上可能仍带有模型自己画的乱码文字（这属于模型本身的不确定性，不是拆层逻辑的问题）。遇到这种情况可以重新生成一次，或在 Photopea 里手动用背景色块盖住。
- **CTA 文字对齐是启发式的**（仅 `app` 格式）：靠"宽高比 > 2、位于画布下半部分、足够宽"猜测哪个分割物体是按钮，猜错时文字位置会偏，需要在 Photopea 里手动拖到正确位置（几秒钟的事）。`poster`/`wechat` 格式不做按钮检测，CTA 固定放在预设位置。
- **poster/wechat 的标题位置是预设坐标**：不是根据实际生成的图像内容动态计算的，遇到构图特别不规则的图（比如主体偏一边）可能需要手动微调文字位置。标题/副标题背后加了半透明深色衬底（`textScrim`）保证在任意背景上都能看清。
- **多目标分割速度较慢**：一次生成要经过 1 次分割 + 每个物体 1 次背景补全（串行调用），物体数量多时可能要等 30 秒以上。
