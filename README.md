# Agent Harness Platform

Bun + NestJS + SQLite 演示平台：从 Chat 到 Agent/Harness 的演进。

左侧配置 Agent（Prompt/Tools/Loop），右侧可视化轨迹、流式推理、回放、保存/新建（SQLite 持久化）。

- `apps/server` - NestJS (Bun runtime) + Prisma + SQLite (`apps/server/prisma/dev.db`)
- `apps/web` - Vite + React + TS (左 38% 配置台，右 62% 对话台)
- `packages/shared` - 共享类型 `AgentConfig / TraceStep / Session`

## 演示主线 L1-L5
`CHAT -> TOOL_USE -> REACT -> PLANNING -> HARNESS`，左侧切换 `level`，右侧实时展示 `THOUGHT -> TOOL_CALL -> TOOL_RESULT -> FINAL_ANSWER` 时间轴。

## Quick Start
```bash
# 1. 安装（已配置 npmmirror，Prisma 需带镜像）
bun install --ignore-scripts
PRISMA_ENGINES_MIRROR="https://registry.npmmirror.com/-/binary/prisma" bun --cwd apps/server prisma generate --schema=apps/server/prisma/schema.prisma
DATABASE_URL="file:./dev.db" PRISMA_ENGINES_MIRROR="https://registry.npmmirror.com/-/binary/prisma" bun --cwd apps/server prisma migrate dev --name init --schema=apps/server/prisma/schema.prisma

# 2. 启动（需两个终端，已避开默认端口 3000/5173）
bun --cwd apps/server --watch src/main.ts        # http://localhost:4783/api
bun --cwd apps/web vite --port 4784 --host       # http://localhost:4784

# 3. 验证 Mock（无 Key 也可跑）
curl -X POST http://localhost:4783/api/agent/run -H "Content-Type: application/json" \
  -d '{"agentConfig":{"id":"default","name":"Demo","level":"REACT","modelConfig":{"provider":"openai","baseUrl":"https://api.openai.com/v1","model":"gpt-4o-mini","temperature":0.7,"maxTokens":1024},"systemPrompt":"You are helpful","tools":[{"id":"tool_calc","name":"calculator","description":"calc","parameters":{"type":"object","properties":{"expression":{"type":"string"}},"required":["expression"]},"enabled":true}],"loopConfig":{"maxSteps":3,"stopOnNoToolCall":true}},"userInput":"计算 2+2"}' --no-buffer
```

## 使用说明
- 左侧：改 `System Prompt / Tools(JSON Schema) / 模型参数 / 循环步数`，空 `API Key` 走 Mock（calculator/web_search），填真实 Key 则走 OpenAI 兼容接口。
- 右侧：输入用户提示词 -> 流式思考 + 工具调用可展开 -> `保存` 到 SQLite -> 左侧历史列表 `重放 ▶`（700ms/步自动播放，支持展开全部）-> `新建` 清空轨迹。
- 轨迹存储快照 `agentSnapshot`，重放不受当前配置影响。

## 端口
- 后端 `4783` / 前端 `4784` 均为非默认端口，`vite proxy /api -> 4783`。

## 结构
```
apps/server/src/modules/{llm,agent,tool,session} + common/prisma.service.ts
apps/web/src/components/{LeftPanel,RightPanel}.tsx
```

## License
MIT © 2026 gengyu
