# AI Studio

AI Studio combines two AI-assisted media workflows in one local dashboard:

- **AI Daily**: searches timely news with Tavily, creates editable Instagram carousel slides, and supports reviewed publishing to Instagram.
- **Design Agent**: generates one editable event poster with fal, real text layers, sponsor logos, and movable/deletable AI stickers or illustrations.

## Run

Install dependencies in `Media-bot`, `design-agent`, and `dashboard`, copy each `.env.example` to `.env`, then start the dashboard:

```bash
cd dashboard
npm install
npm start
```

Open <http://localhost:4000>.

Secrets, generated output, dependencies, and uploaded sponsor assets are excluded from Git.
