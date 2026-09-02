import { Body, Controller, Get, Param, Post, Delete } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';

@Controller('sessions')
export class SessionController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async list() {
    const rows = await this.prisma.session.findMany({ orderBy: { createdAt: 'desc' }, take: 50 });
    return rows.map((r: any) => ({
      ...r,
      agentSnapshot: JSON.parse(r.agentSnapshot),
      traces: JSON.parse(r.traces),
      history: r.history ? JSON.parse(r.history) : null,
    }));
  }

  @Get(':id')
  async getOne(@Param('id') id: string) {
    const r = await this.prisma.session.findUnique({ where: { id } }) as any;
    if (!r) return null;
    return { ...r, agentSnapshot: JSON.parse(r.agentSnapshot), traces: JSON.parse(r.traces), history: r.history ? JSON.parse(r.history) : null };
  }

  @Post()
  async create(
    @Body() body: { title: string; userInput: string; agentSnapshot: any; traces: any[]; history?: any[] },
  ) {
    const row = await this.prisma.session.create({
      data: {
        title: body.title || body.userInput.slice(0, 30) || 'Untitled',
        userInput: body.userInput,
        agentSnapshot: JSON.stringify(body.agentSnapshot),
        traces: JSON.stringify(body.traces || []),
        history: body.history ? JSON.stringify(body.history) : null,
      },
    } as any);
    return { ...(row as any), agentSnapshot: JSON.parse((row as any).agentSnapshot), traces: JSON.parse((row as any).traces), history: (row as any).history ? JSON.parse((row as any).history) : null };
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    await this.prisma.session.delete({ where: { id } });
    return { ok: true };
  }
}
