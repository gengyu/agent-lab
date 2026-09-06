import { Body, Controller, Get, Param, Post, Delete, Put, Res } from '@nestjs/common';
import type { Response } from 'express';
import { PrismaService } from '../../common/prisma.service';

@Controller('conversations')
export class ConversationController {
  constructor(private prisma: PrismaService) {}

  /** 轨迹行 -> API 形状：含回放/续跑所需的 seq / toolCallId / rawToolCalls / meta */
  private mapTrace(tr: any, j: number) {
    return {
      id: tr.id,
      index: tr.idx,
      seq: tr.seq ?? j,
      type: tr.type,
      content: tr.content,
      toolName: tr.toolName,
      toolArgs: tr.toolArgs ? JSON.parse(tr.toolArgs) : null,
      toolResult: tr.toolResult ? JSON.parse(tr.toolResult) : null,
      toolCallId: tr.toolCallId || null,
      rawToolCalls: tr.rawToolCalls ? JSON.parse(tr.rawToolCalls) : null,
      meta: tr.meta ? JSON.parse(tr.meta) : null,
      latencyMs: tr.latencyMs,
      timestamp: tr.timestamp.toISOString(),
    };
  }

  private mapConv(c: any) {
    return {
      id: c.id,
      title: c.title,
      defaultUserPrompt: c.defaultUserPrompt,
      agentSnapshot: JSON.parse(c.agentSnapshot),
      turns: c.turns.map((t: any, i: number) => ({
        id: t.id,
        idx: t.idx,
        userInput: t.userInput,
        createdAt: t.createdAt,
        superseded: !!t.superseded,
        traces: (t.traces || []).map((tr: any, j: number) => this.mapTrace(tr, j)),
      })),
      createdAt: c.createdAt,
    };
  }

  private includeFull() {
    return {
      turns: {
        orderBy: { idx: 'asc' as const },
        include: { traces: { orderBy: [{ seq: 'asc' as const }, { idx: 'asc' as const }] } },
      },
    };
  }

  @Get()
  async list() {
    const convs = await this.prisma.conversation.findMany({ orderBy: { createdAt: 'desc' }, take: 50, include: this.includeFull() });
    return convs.map((c) => this.mapConv(c));
  }

  /** 导出 JSONL（一行一事件，jq 可查，对齐 Claude Code transcript 排查体验） */
  @Get(':id/export')
  async exportJsonl(@Param('id') id: string, @Res() res: Response) {
    const c: any = await this.prisma.conversation.findUnique({ where: { id }, include: this.includeFull() });
    if (!c) {
      res.status(404).json({ error: 'not found' });
      return;
    }
    const lines: string[] = [];
    lines.push(JSON.stringify({ type: 'conversation', id: c.id, title: c.title, exportedAt: new Date().toISOString() }));
    for (const t of c.turns) {
      lines.push(JSON.stringify({ type: 'turn', id: t.id, idx: t.idx, userInput: t.userInput, createdAt: t.createdAt }));
      const traces = [...(t.traces || [])].sort((a: any, b: any) => (a.seq ?? 0) - (b.seq ?? 0));
      for (const tr of traces) {
        lines.push(JSON.stringify({
          type: 'trace', turnId: t.id, step: tr.idx, seq: tr.seq,
          traceType: tr.type, content: tr.content, toolName: tr.toolName,
          toolArgs: tr.toolArgs ? JSON.parse(tr.toolArgs) : null,
          toolResult: tr.toolResult ? JSON.parse(tr.toolResult) : null,
          toolCallId: tr.toolCallId || null,
          latencyMs: tr.latencyMs, timestamp: tr.timestamp,
        }));
      }
    }
    res.setHeader('Content-Type', 'application/x-ndjson');
    res.setHeader('Content-Disposition', `attachment; filename="conversation-${id}.jsonl"`);
    res.send(lines.join('\n') + '\n');
  }

  @Get(':id')
  async getOne(@Param('id') id: string) {    const c: any = await this.prisma.conversation.findUnique({ where: { id }, include: this.includeFull() });
    if (!c) {
      // fallback to legacy Session for verification URL cmtjvv6250000wfe0ddlvxbyp
      const s: any = await this.prisma.session.findUnique({ where: { id } });
      if (!s) return null;
      const history = s.history ? JSON.parse(s.history) : [];
      // synthesize turns from history or traces
      const turns = history.length ? history : [{ id: s.id, userInput: s.userInput, traces: s.traces ? JSON.parse(s.traces) : [], createdAt: s.createdAt }];
      return {
        id: s.id,
        title: s.title,
        agentSnapshot: JSON.parse(s.agentSnapshot),
        turns: turns.map((t: any, idx: number) => ({ id: t.id, userInput: t.userInput, createdAt: t.createdAt, traces: (t.traces || []).map((tr: any, j: number) => ({ ...tr, index: tr.index ?? j })) })),
        createdAt: s.createdAt,
        legacy: true,
      };
    }
    return this.mapConv(c);
  }

  @Post()
  async create(@Body() body: any) {
    const conv = await this.prisma.conversation.create({
      data: {
        title: body.title || body.userInput?.slice(0, 30) || 'Untitled',
        defaultUserPrompt: body.defaultUserPrompt || null,
        agentSnapshot: JSON.stringify(body.agentSnapshot || {}),
        turns: {
          create: (body.turns || body.history || []).map((t: any, idx: number) => ({
            id: t.id || undefined,
            idx: t.idx ?? idx,
            userInput: t.userInput,
            createdAt: t.createdAt ? new Date(t.createdAt) : new Date(),
            traces: {
              create: (t.traces || []).map((tr: any, j: number) => this.traceData(tr, j)),
            },
          })),
        },
      },
      include: this.includeFull(),
    });
    return this.mapConv(conv);
  }

  /** TraceStep -> DB 行（POST/PUT 全量写入共用） */
  private traceData(tr: any, j: number) {
    return {
      id: tr.id || undefined,
      idx: tr.index ?? j,
      seq: tr.seq ?? j,
      type: tr.type,
      content: tr.content || null,
      toolName: tr.toolName || null,
      toolArgs: tr.toolArgs !== undefined && tr.toolArgs !== null ? JSON.stringify(tr.toolArgs) : null,
      toolResult: tr.toolResult !== undefined && tr.toolResult !== null ? JSON.stringify(tr.toolResult) : null,
      latencyMs: tr.latencyMs || null,
      toolCallId: tr.toolCallId || tr.tool_call_id || null,
      rawToolCalls: tr.rawToolCalls ? JSON.stringify(tr.rawToolCalls) : null,
      meta: tr.meta ? JSON.stringify(tr.meta) : null,
      timestamp: tr.timestamp ? new Date(tr.timestamp) : new Date(),
    };
  }

  @Put(':id')
  async update(@Param('id') id: string, @Body() body: any) {
    // 软更新：不带 turns = 只改元数据（durable run log 运行期已落库，保存按钮走这条）
    if (body.turns === undefined && body.history === undefined) {
      const conv = await this.prisma.conversation.update({
        where: { id },
        data: {
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.defaultUserPrompt !== undefined ? { defaultUserPrompt: body.defaultUserPrompt } : {}),
          ...(body.agentSnapshot ? { agentSnapshot: JSON.stringify(body.agentSnapshot) } : {}),
        },
      });
      return { ...conv, agentSnapshot: JSON.parse(conv.agentSnapshot) };
    }
    // replace turns/traces（显式全量写，保留给外部工具）
    await this.prisma.trace.deleteMany({ where: { turn: { conversationId: id } } });
    await this.prisma.turn.deleteMany({ where: { conversationId: id } });
    const conv = await this.prisma.conversation.update({
      where: { id },
      data: {
        title: body.title,
        defaultUserPrompt: body.defaultUserPrompt,
        agentSnapshot: body.agentSnapshot ? JSON.stringify(body.agentSnapshot) : undefined,
        turns: {
          create: (body.turns || body.history || []).map((t: any, idx: number) => ({
            id: t.id || undefined,
            idx: t.idx ?? idx,
            userInput: t.userInput,
            createdAt: t.createdAt ? new Date(t.createdAt) : new Date(),
            traces: {
              create: (t.traces || []).map((tr: any, j: number) => this.traceData(tr, j)),
            },
          })),
        },
      },
      include: this.includeFull(),
    });
    return this.mapConv(conv);
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    await this.prisma.conversation.delete({ where: { id } });
    return { ok: true };
  }
}
