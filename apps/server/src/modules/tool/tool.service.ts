import { Injectable } from '@nestjs/common';
import type { ToolDefinition } from '@agent-harness/shared';

@Injectable()
export class ToolService {
  async execute(tool: ToolDefinition, args: any): Promise<any> {
    // mock handlers built-in
    if (tool.name === 'calculator') {
      try {
        const expr = args.expression || args.query || '0';
        // eslint-disable-next-line no-eval
        const result = Function(`"use strict"; return (${expr})`)();
        return { expression: expr, result };
      } catch (e: any) {
        return { error: e.message };
      }
    }
    if (tool.name === 'web_search') {
      return {
        query: args.query,
        results: [
          { title: 'Mock Result 1', snippet: `关于 ${args.query} 的模拟搜索结果 1` },
          { title: 'Mock Result 2', snippet: `关于 ${args.query} 的模拟搜索结果 2` },
        ],
      };
    }
    if (tool.endpoint) {
      const res = await fetch(tool.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      });
      return await res.json();
    }
    if (tool.mockHandler) {
      try {
        const fn = Function('args', tool.mockHandler);
        return await fn(args);
      } catch (e: any) {
        return { error: e.message };
      }
    }
    return { echo: args, note: 'no handler, echo' };
  }
}
