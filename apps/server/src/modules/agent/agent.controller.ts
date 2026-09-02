import { Body, Controller, Post, Res, Sse } from '@nestjs/common';
import type { Response } from 'express';
import { AgentService } from './agent.service';
import type { AgentConfig, ChatMessage } from '@agent-harness/shared';

@Controller('agent')
export class AgentController {
  constructor(private agent: AgentService) {}

  @Post('run')
  async run(
    @Body() body: { agentConfig: AgentConfig; userInput: string; history?: ChatMessage[] },
    @Res() res: Response,
  ) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    let traces: any[] = [];
    try {
      for await (const evt of this.agent.run(body.agentConfig, body.userInput, body.history || [])) {
        if (evt.event === 'traces') {
          traces = evt.data;
          continue;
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
