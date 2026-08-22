# AI Studio Dashboard

统一的 Web 面板，把 `design-agent` 和 `Media-bot`（AI Daily）两个 CLI 项目接进同一个界面，实时展示生成过程，适合 demo 录屏。

## 原理

不重写两个项目的核心逻辑，而是直接**调用它们已有的 CLI**：面板后端用 `child_process` 启动 `design-agent`/`Media-bot` 的 `src/index.ts`（跟你在终端里 `npm start` 是同一段代码），把它们的 stdout/stderr 通过 SSE（Server-Sent Events）实时推给浏览器，逐行显示在"LIVE PROCESS"日志框里。生成完成后读取对应项目 `output/<timestamp>/metadata.json`，把里面的图片/PSD 路径转换成面板能访问的 URL 展示出来。

两个项目原本的功能、输出目录、`.env` 配置完全不变，面板只是加了一层可视化和触发入口。

## 用法

```bash
npm install
npm start
```

打开 http://localhost:4000

- **Design Agent** tab：选内容类型（App UI / 海报 / 公众号封面图）、填设计需求，点 Generate，实时看搜索趋势 → 生成图片 → 拆分图层的过程，完成后展示图片、参考链接、PSD 下载链接
- **AI Daily** tab：填 Topic（留空默认 "AI"，也可以填"large language models"、"robotics"这类子主题——会贯穿搜索关键词、标题、分区名、Instagram 文案），点 "Generate Today's Digest"，实时看抓新闻 → 生成吉祥物 → 排版的过程。**生成完不会自动发布**——结果直接就是可编辑状态，类似简化版 Canva：
  - 点文字直接改内容；悬浮出现 ⠿ 拖动手柄可以挪文字位置；吉祥物贴图直接拖动
  - 悬浮文字时弹出小工具栏，可以改字号、切换字体（Arial/Georgia/Courier New/Times New Roman/Verdana）、删除
  - **"+ Add Text"**：加一段新的自定义文字，同样可以拖动/改字号字体
  - **💾 Save**：只在本地重新合成图片和 PSD（不用重新搜索/重新生成插画，几乎秒出），不发布
  - **🚀 Publish to Instagram**：自动先保存当前编辑，再真正发布到 Instagram；发布成功后按钮变成禁用的"✓ Published"防止重复发布
- 两个 tab 下方都有 History 画廊，展示过去所有生成记录，点缩略图可以在结果区重新查看

## 目录结构

```
dashboard/
  src/
    server.ts     Express 服务 + SSE 接口
    runner.ts      spawn 项目 CLI 并流式转发输出
    history.ts      读取 output/ 目录下的历史 metadata.json
    projects.ts     两个项目的路径 + 文件路径→URL 转换
  public/
    index.html / style.css / app.js   纯前端，无构建步骤
```

## 注意事项

- 面板本身不需要 `.env`——两个子项目各自的 `TAVILY_API_KEY`/`FAL_KEY`/`IG_ACCESS_TOKEN` 等还是从它们各自目录下的 `.env` 读取（因为面板是在那个目录下 spawn 它们的 CLI）
- 同一个项目同时只能跑一次生成（`design-agent` 和 `Media-bot` 各自有一把简单的内存锁），避免两个人同时点 Generate 冲突；两个不同项目之间可以并行
- "Generate Today's Digest" 只生成草稿，不发布；点 **"🚀 Publish to Instagram"** 才会**真实发布**到你的账号，不是模拟。测试时可以在 `Media-bot/.env` 里设 `SKIP_PUBLISH=true` 避免重复发帖
- "Save" 调的是 `POST /api/digest/edit`，spawn `Media-bot/src/rerender.ts` 做纯本地的图片重新合成，不会重新调用 Tavily/fal，很快也不消耗额外 API 配额
- "Publish" 调的是 `POST /api/digest/publish`，spawn `Media-bot/src/publishRun.ts`
