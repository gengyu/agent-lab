import { Injectable } from '@nestjs/common';

export type TodoItem = { content: string; status: 'pending' | 'in_progress' | 'completed' | 'cancelled'; priority?: 'high' | 'medium' | 'low' };

@Injectable()
export class TodoService {
  // sessionId -> todos
  private store = new Map<string, TodoItem[]>();

  private validate(todos: TodoItem[]): string | null {
    if (!Array.isArray(todos) || todos.length === 0) return 'todos 非空数组必填';
    const seen = new Set<string>();
    let inProgress = 0;
    for (const t of todos) {
      if (!t.content || typeof t.content !== 'string' || !t.content.trim()) return 'content 必须为非空字符串';
      if (seen.has(t.content.trim())) return `duplicate content "${t.content.trim()}"`;
      seen.add(t.content.trim());
      if (t.status === 'in_progress') inProgress++;
      if (!['pending', 'in_progress', 'completed', 'cancelled'].includes(t.status)) return `status 非法: ${t.status}`;
    }
    if (inProgress > 1) return `至多一个 in_progress，当前 ${inProgress}`;
    return null;
  }

  write(sessionId: string, todos: TodoItem[]) {
    const err = this.validate(todos);
    if (err) throw new Error(err);
    this.store.set(sessionId, todos.map((t) => ({ content: t.content.trim(), status: t.status, priority: t.priority || 'medium' })));
    return this.read(sessionId);
  }

  read(sessionId: string): TodoItem[] {
    return this.store.get(sessionId) || [];
  }

  snapshot(sessionId: string) {
    const todos = this.read(sessionId);
    const counts = {
      pending: todos.filter((t) => t.status === 'pending').length,
      inProgress: todos.filter((t) => t.status === 'in_progress').length,
      completed: todos.filter((t) => t.status === 'completed').length,
    };
    return { todos, counts };
  }
}
