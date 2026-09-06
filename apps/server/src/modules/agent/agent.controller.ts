import { Body, Controller, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { AgentService } from './agent.service';
import { PrismaService } from '../../common/prisma.service';
import type { AgentConfig, ChatMessage } from '@agent-harness/shared';

@Controller('agent')
export class AgentController {
  constructor(
    private agent: AgentService,
    private prisma: PrismaService,
  ) {}

  @Post('run')
  async run(
    @Body()
    body: {
      agentConfig: AgentConfig;
      userInput: string;
      history?: ChatMessage[];
      manualTools?: boolean;
      pendingToolCalls?: Array<{ id: string; name: string; args: any }>;
      traceIndex?: number;
      /** 带 conversationId+turnId 即开启 durable run log：事件即时追加落库，append-only */
      conversationId?: string;
      turnId?: string;
      /** true=续跑追加（不截断）；false/缺省=新轮或重跑（turn 已存在则截断重录） */
      appendMode?: boolean;
    },
    @Res() res: Response,
  ) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    // ---- durable run log：确保 Conversation/Turn 存在，重跑则截断 ----
    let turnDbId: string | null = null;
    let seq = 0;
    if (body.conversationId && body.turnId) {
      const conv = await this.prisma.conversation.findUnique({ where: { id: body.conversationId } });
      if (!conv) {
        await this.prisma.conversation.create({
          data: {
            id: body.conversationId,
            title: (body.userInput || '未命名').slice(0, 30),
            agentSnapshot: JSON.stringify(body.agentConfig || {}),
          },
        });
      }
      const existingTurn = await this.prisma.turn.findUnique({ where: { id: body.turnId } });
      if (existingTurn && !body.appendMode) {
        // 重跑本轮（显式 redo 语义）：清本轮轨迹 + 删后续轮，再重录
        await this.prisma.trace.deleteMany({ where: { turnId: body.turnId } });
        await this.prisma.turn.deleteMany({
          where: { conversationId: body.conversationId, idx: { gt: existingTurn.idx } },
        });
        await this.prisma.turn.update({ where: { id: body.turnId }, data: { userInput: body.userInput } });
      } else if (!existingTurn) {
        const cnt = await this.prisma.turn.count({ where: { conversationId: body.conversationId } });
        await this.prisma.turn.create({
          data: { id: body.turnId, conversationId: body.conversationId, idx: cnt, userInput: body.userInput },
        });
      }
      seq = await this.prisma.trace.count({ where: { turnId: body.turnId } });
      turnDbId = body.turnId;
    }

    let traces: any[] = [];
    try {
      for await (const evt of this.agent.run(body.agentConfig, body.userInput, body.history || [], {
        manualTools: body.manualTools,
        pendingToolCalls: body.pendingToolCalls,
        traceIndex: body.traceIndex,
      })) {
        if (evt.event === 'traces') {
          traces = evt.data;
          continue;
        }
        // step_end = 一条完整轨迹：即时追加落库（append-only，不删不改）
        if (evt.event === 'step_end' && turnDbId) {
          const t = evt.data;
          await this.prisma.trace.create({
            data: {
              id: t.id,
              turnId: turnDbId,
              idx: t.index ?? 0,
              seq: seq++,
              type: t.type,
              content: t.content ?? null,
              toolName: t.toolName ?? null,
              toolArgs: t.toolArgs !== undefined && t.toolArgs !== null ? JSON.stringify(t.toolArgs) : null,
              toolResult: t.toolResult !== undefined && t.toolResult !== null ? JSON.stringify(t.toolResult) : null,
              latencyMs: t.latencyMs ?? null,
              toolCallId: t.toolCallId ?? null,
              rawToolCalls: t.rawToolCalls ? JSON.stringify(t.rawToolCalls) : null,
              meta: t.meta ? JSON.stringify(t.meta) : null,
              timestamp: t.timestamp ? new Date(t.timestamp) : new Date(),
            },
          });
        }
        res.write(`event: ${evt.event}\ndata: ${JSON.stringify(evt.data)}\n\n`);
      }
      res.write(`event: done\ndata: ${JSON.stringify({ traces })}\n\n`);
      res.end();
    } catch (e: any) {
      res.write(`event: error\ndata: ${JSON.stringify({ message: e.message })}\n\n`);
      res.end();
    }
  }
}
