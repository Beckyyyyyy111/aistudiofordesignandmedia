# Media-bot — AI Daily

每天生成一份"AI Daily"新闻简报草稿：搜集当天的 AI 新闻（Tavily）→ 排版成结构化的信息图，标题/摘要/来源全部用真实矢量文字渲染（不是 AI 画的），配一个 fal 生成的原创吉祥物插画。

**生成和发布是两个独立步骤**：`npm run once` / 定时任务只负责生成草稿，**不会自动发布**。要发布，得在 `dashboard/` 网页面板里预览/编辑内容，确认没问题后手动点"Publish to Instagram"（或者用 CLI 跑 `src/publishRun.ts <runId>`）。这样可以避免 AI 生成的内容没检查过就直接发到你账号上。

## 用法

```bash
npm install
cp .env.example .env   # 填入 TAVILY_API_KEY 和 FAL_KEY
npm run once                                              # 默认主题 "AI"
npm start -- --once --topic "large language models"        # 指定主题，只生成一次
npm start                                                    # 常驻运行，按 CRON_SCHEDULE 定时生成草稿（默认每天 8:00，同样不自动发布）
```

生成完之后去 `dashboard/`（`npm start`，见其 README）打开对应的 AI Daily 记录，编辑确认后点击发布。

## 主题

不再是固定搜"AI 新闻"——可以指定任意子主题（大模型、机器人、AI 芯片、具体公司名……），会贯穿：Tavily 搜索关键词、标题下方的 tagline（"Today's top {topic} stories"）、分区标题（"LATEST {TOPIC} NEWS"）、趋势洞察查询、Instagram 文案和 hashtag。

- CLI：`--topic "large language models"`
- 面板：AI Daily 页面顶部有个 Topic 输入框，留空默认用 "AI"
- 定时任务（`npm start`，无 `--once`）想固定用某个主题，在 `.env` 里设 `NEWS_TOPIC`

## 产出

每次运行在 `output/<timestamp>/` 下生成：

- `digest.png`：可以直接拿去发的成品图（1080px 宽，高度按当天条目数自适应）
- `background.png`：纯背景/卡片/编号徽章（不含文字、不含吉祥物），是编辑器的底图
- `mascot.png`：fal 生成的吉祥物，单独存成一张贴图，不烧进背景里，这样才能在编辑器里拖动
- `digest.psd`：同样内容的可编辑版本，背景是一层，吉祥物是独立的贴图层，标题、摘要、来源、洞察全部是**真正的 PSD 文字图层**——拖进 [photopea.com](https://www.photopea.com) 也能直接改文字、换字体颜色、调位置
- `metadata.json`：新闻条目、洞察原文、图片路径，以及 `width`/`height`/`textLayers`（每段文字的精确坐标+字号+字体）、`stickers`（吉祥物等贴图的坐标）

## 网页里直接编辑 + 手动发布（不用 Photopea）

`dashboard/`（见仓库根目录同级的 `dashboard` 项目）里 AI Daily 生成完成后**直接就是可编辑状态**，效果类似简化版 Canva：

- **改文字**：点击任意文字直接输入
- **移动**：文字左上角悬浮出现 ⠿ 拖动手柄，拖动它挪位置；吉祥物贴图直接拖动整个图即可，不需要手柄
- **改字号/字体**：鼠标悬停在文字上时，上方弹出小工具栏，有字号输入框和字体下拉（Arial / Georgia / Courier New / Times New Roman / Verdana）
- **新增文字**："+ Add Text" 按钮加一段新文字，位置/字号/字体都可以再调整
- **删除**：文字工具栏里的 🗑 按钮

改完点 **"💾 Save"** 只在本地重新合成 `digest.png` / `digest.psd`（不发布）；确认内容没问题后点 **"🚀 Publish to Instagram"**——这个按钮会自动先保存当前编辑，再真正发布。

- 本地重新合成走 `src/rerender.ts`，不需要重新搜索/重新生成插画，几乎瞬间完成
- 发布走 `src/publishRun.ts <runId>`，调用 `publishDigest()`（feed.jsonl + webhook + Instagram）
- 新增文字的图层名是 `Custom <时间戳>`，不会跟 `Item N Headline` 这类结构化字段冲突；删除已有的结构化文字层（比如某条新闻的标题）只是从展示中移除，不会影响 `items`/`insights` 数组本身
- 编辑后的文字如果是"Item N Headline/Summary/Source"或"Insight X"这种命名，会自动回写进 `metadata.json` 的 `items`/`insights` 结构化字段，保持和图片内容一致
- 已经发布成功的记录（`instagramMediaId` 存在）按钮会变成禁用的"✓ Published to Instagram"，防止手滑重复发布

## 为什么文字不是 AI 画的

之前尝试过让 fal 直接把标题文字画进图里，结果扩散模型画出来的都是乱码（"Deletrads"、"Envorollogdin" 这种）。这次换了思路：**排版完全由代码用 SVG 渲染**（背景色块、卡片、编号徽章、所有文字），fal 只负责生成一个不含文字的吉祥物插画。这样文字保证清晰正确，不存在"AI 幻觉文字"的问题。

## 内容来源与过滤

- Tavily 搜索 "latest AI news today"，按域名去重（避免同一家媒体占满整个简报），跳过标题像垃圾聚合页的结果（`src/dailyPipeline.ts` 里的 `isLikelySpam`，可按需扩展规则）
- 已发布过的新闻链接记录在 `output/posted.json`，避免重复出现
- "Trend Insights" 三条洞察来自另一次 Tavily 查询（"AI industry trends and analysis this week"）的 AI 摘要，取前三句

## 发布方式

点击发布（或跑 `src/publishRun.ts <runId>`）时：内容追加写入 `output/feed.jsonl`；如果设置了 `WEBHOOK_URL`（Discord/Slack 兼容），会推送一条摘要消息；设置了 `IG_USER_ID` + `IG_ACCESS_TOKEN` 会发布到 Instagram（见下）。要接其他平台（Twitter/X、小红书等），在 `src/lib/publish.ts` 的 `publishDigest` 里加对应平台的 API 调用即可。

想恢复"生成即自动发布"的全自动模式（比如给一个完全无人值守的定时 cron 用），设置环境变量 `AUTO_PUBLISH=true`，`runDailyDigest()` 会在生成完之后立即调用发布，跳过网页审核这一步。

## 接入 Instagram

用的是新版 **"Instagram API with Instagram Login"**（不是老的 Facebook Login 那套）：不需要绑定 Facebook Page，直接用 Instagram 账号登录授权。硬性前提只有一个：账号必须是 **Business 或 Creator**（个人账号不行）。

发布流程：`digest.png` → 上传到 fal 存储拿公网 URL（`src/lib/falStorage.ts`，已测试可用）→ 调 Instagram 的 Content Publishing API（`src/lib/instagram.ts`：建 media container → 轮询处理状态 → publish），全部走 `graph.instagram.com`。

### 拿 IG_USER_ID 和 IG_ACCESS_TOKEN 的步骤

1. 去 [developers.facebook.com/apps](https://developers.facebook.com/apps) → Create App → 类型选 "Business"
2. 进入 App 后，Add Product 里添加 **Instagram**，配置时选 **"API setup with Instagram login"**（不要选 Facebook login 那个选项）
3. 在这个配置页面里点 **"Add an Instagram Account"** / **"Generate token"**，用你的 Instagram Creator 账号登录授权。开发阶段这一步不需要过 Meta App Review——只要这个账号在 App 的角色列表里是你自己（开发者/管理员），就能直接测试
4. 拿到的短期 token 换成长期 token（60 天有效）：

   ```
   GET https://graph.instagram.com/access_token
     ?grant_type=ig_exchange_token
     &client_secret={你的 App Secret}
     &access_token={第3步拿到的短期token}
   ```

5. 拿 IG_USER_ID：

   ```
   GET https://graph.instagram.com/me?fields=id,username&access_token={长期token}
   ```
   返回里的 `id` 就是 `IG_USER_ID`

6. 把 `IG_USER_ID` 和第4步的长期 token（`IG_ACCESS_TOKEN`）填进 `.env`

长期 token 60 天会过期，到期需要重新走一遍第3-4步刷新（生产环境建议做个自动续期，这次先手动来）。

## 参数 / 环境变量

- `TAVILY_API_KEY` / `FAL_KEY`：必填
- `FAL_IMAGE_MODEL`：吉祥物用的 fal 模型，默认 `fal-ai/flux/dev`
- `CRON_SCHEDULE`：定时表达式，默认 `0 8 * * *`（每天早上 8 点）
- `NEWS_TOPIC`：可选，定时任务默认使用的主题（不传 `--topic` 时生效），不设置则用 "AI"
- `NEWS_LIMIT`：可选，每次最多选取的新闻数，默认 20，上限 24；轮播使用 1080×1328 竖版画布，每页最多 5 条并在各页之间均分（10 条即 5+5）
- `NEWS_MAX_AGE_DAYS`：可选，新闻时效窗口，默认只接受最近 3 天的内容，可设为 1–14；不足 `NEWS_LIMIT` 时宁可少选，不会用旧闻凑数
- `WEBHOOK_URL`：可选，Discord/Slack webhook
- `IG_USER_ID` / `IG_ACCESS_TOKEN`：可选，都设置了发布时才会推送到 Instagram
- `SKIP_PUBLISH`：设为 `true` 时跳过 Instagram 发布（仍会写 `feed.jsonl`），测试/调试用，避免重复刷屏
- `AUTO_PUBLISH`：设为 `true` 时生成完立即自动发布，跳过网页审核（默认关闭，即默认只生成草稿）

## 已知局限

- 每条新闻的摘要是从抓取到的网页正文里挑第一句"看起来像摘要"的句子，个别条目可能读起来不完整（网页正文本身句子边界不规整）
- 垃圾内容过滤是关键词/正则规则，不是万能的，遇到新的垃圾格式需要手动加规则
- 布局是单列固定模板（6 条新闻 + 3 条洞察），条目数变化时高度会自适应，但视觉密度没有做精细的响应式处理
