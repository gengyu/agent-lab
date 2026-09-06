import { Injectable } from '@nestjs/common';
import type { ToolDefinition } from '@agent-harness/shared';
import { TodoService } from './todo.service';
import { findBuiltinTool } from '../../tools';

@Injectable()
export class ToolService {
  constructor(private todo: TodoService) {}

  async execute(tool: ToolDefinition, args: any, ctx?: { sessionId?: string }): Promise<any> {
    // 内置工具：查表分发（实现见 src/tools/，加工具不用改这里）
    const builtin = findBuiltinTool(tool.name);
    if (builtin) {
      return builtin.execute(args, { sessionId: ctx?.sessionId, todo: this.todo });
    }

    if (tool.endpoint) {
      const res = await fetch(tool.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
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
