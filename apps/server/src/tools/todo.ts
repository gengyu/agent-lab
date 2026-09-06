import type { BuiltinTool } from './types';

export const todowriteTool: BuiltinTool = {
  name: 'todowrite',
  aliases: ['writetodo', 'todo_write'],
  description: '写入当前会话的 todo 列表（至多一个 in_progress，content 唯一）。',
  parameters: {
    type: 'object',
    properties: {
      todos: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            content: { type: 'string' },
            status: { type: 'string', enum: ['pending', 'in_progress', 'completed', 'cancelled'] },
            priority: { type: 'string', enum: ['high', 'medium', 'low'] },
          },
          required: ['content', 'status'],
        },
      },
    },
    required: ['todos'],
  },
  async execute(args: any, ctx) {
    const sessionId = ctx.sessionId || (args as any).sessionId || 'default';
    const todos = (args as any).todos;
    if (!todos) throw new Error('todos 必填');
    const res = ctx.todo.write(sessionId, todos);
    return { todos: res, counts: { pending: res.filter((t) => t.status === 'pending').length, inProgress: res.filter((t) => t.status === 'in_progress').length, completed: res.filter((t) => t.status === 'completed').length } };
  },
};

export const todoreadTool: BuiltinTool = {
  name: 'todoread',
  description: '读取当前会话的 todo 列表。',
  parameters: { type: 'object', properties: {} },
  async execute(args: any, ctx) {
    const sessionId = ctx.sessionId || (args as any).sessionId || 'default';
    return { todos: ctx.todo.read(sessionId) };
  },
};
