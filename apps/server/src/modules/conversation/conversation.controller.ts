import { Body, Controller, Get, Param, Post, Delete, Put } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';

@Controller('conversations')
export class ConversationController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async list() {
    const convs = await this.prisma.conversation.findMany({ orderBy: { createdAt: 'desc' }, take: 50, include: { turns: { orderBy: { idx: 'asc' }, include: { traces: { orderBy: { idx: 'asc' } } } } } });
    return convs.map((c) => ({
      id: c.id,
      title: c.title,
      defaultUserPrompt: c.defaultUserPrompt,
      agentSnapshot: JSON.parse(c.agentSnapshot),
      turns: c.turns.map((t) => ({
        id: t.id,
        userInput: t.userInput,
        createdAt: t.createdAt,
        traces: t.traces.map((tr) => ({
          id: tr.id,
          index: tr.idx,
          type: tr.type,
          content: tr.content,
          toolName: tr.toolName,
          toolArgs: tr.toolArgs ? JSON.parse(tr.toolArgs) : null,
          toolResult: tr.toolResult ? JSON.parse(tr.toolResult) : null,
          latencyMs: tr.latencyMs,
          timestamp: tr.timestamp.toISOString(),
        })),
      })),
      createdAt: c.createdAt,
    }));
  }

  @Get(':id')
  async getOne(@Param('id') id: string) {
    const c: any = await this.prisma.conversation.findUnique({ where: { id }, include: { turns: { orderBy: { idx: 'asc' }, include: { traces: { orderBy: { idx: 'asc' } } } } } });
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
    return {
      id: c.id,
      title: c.title,
      defaultUserPrompt: c.defaultUserPrompt,
      agentSnapshot: JSON.parse(c.agentSnapshot),
      turns: c.turns.map((t: any) => ({
        id: t.id,
        userInput: t.userInput,
        createdAt: t.createdAt,
        traces: t.traces.map((tr: any) => ({
          id: tr.id,
          index: tr.idx,
          type: tr.type,
          content: tr.content,
          toolName: tr.toolName,
          toolArgs: tr.toolArgs ? JSON.parse(tr.toolArgs) : null,
          toolResult: tr.toolResult ? JSON.parse(tr.toolResult) : null,
          latencyMs: tr.latencyMs,
          timestamp: tr.timestamp.toISOString(),
        })),
      })),
      createdAt: c.createdAt,
    };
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
              create: (t.traces || []).map((tr: any, j: number) => ({
                id: tr.id || undefined,
                idx: tr.index ?? j,
                type: tr.type,
                content: tr.content || null,
                toolName: tr.toolName || null,
                toolArgs: tr.toolArgs ? JSON.stringify(tr.toolArgs) : null,
                toolResult: tr.toolResult ? JSON.stringify(tr.toolResult) : null,
                latencyMs: tr.latencyMs || null,
                timestamp: tr.timestamp ? new Date(tr.timestamp) : new Date(),
              })),
            },
          })),
        },
      },
      include: { turns: { include: { traces: true } } },
    });
    return conv;
  }

  @Put(':id')
  async update(@Param('id') id: string, @Body() body: any) {
    // replace turns/traces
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
              create: (t.traces || []).map((tr: any, j: number) => ({
                id: tr.id || undefined,
                idx: tr.index ?? j,
                type: tr.type,
                content: tr.content || null,
                toolName: tr.toolName || null,
                toolArgs: tr.toolArgs ? JSON.stringify(tr.toolArgs) : null,
                toolResult: tr.toolResult ? JSON.stringify(tr.toolResult) : null,
                latencyMs: tr.latencyMs || null,
                timestamp: tr.timestamp ? new Date(tr.timestamp) : new Date(),
              })),
            },
          })),
        },
      },
      include: { turns: { include: { traces: true } } },
    });
    return conv;
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    await this.prisma.conversation.delete({ where: { id } });
    return { ok: true };
  }
}
