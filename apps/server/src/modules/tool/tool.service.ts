import { Injectable } from '@nestjs/common';
import type { ToolDefinition } from '@agent-harness/shared';
import { TodoService } from './todo.service';
import * as fs from 'fs/promises';
import * as path from 'path';
import { exec as execCb } from 'child_process';
import { promisify } from 'util';

const exec = promisify(execCb);

@Injectable()
export class ToolService {
  constructor(private todo: TodoService) {}

  async execute(tool: ToolDefinition, args: any, ctx?: { sessionId?: string }): Promise<any> {
    const name = tool.name;

    // --- writetodo / todowrite ---
    if (name === 'writetodo' || name === 'todowrite' || name === 'todo_write') {
      const sessionId = ctx?.sessionId || (args as any).sessionId || 'default';
      const todos = (args as any).todos;
      if (!todos) throw new Error('todos 必填');
      const res = this.todo.write(sessionId, todos);
      return { todos: res, counts: { pending: res.filter((t) => t.status === 'pending').length, inProgress: res.filter((t) => t.status === 'in_progress').length, completed: res.filter((t) => t.status === 'completed').length } };
    }
    if (name === 'todoread') {
      const sessionId = ctx?.sessionId || (args as any).sessionId || 'default';
      return { todos: this.todo.read(sessionId) };
    }

    // --- calculator ---
    if (name === 'calculator') {
      try {
        const expr = args.expression || args.query || '0';
        const result = Function(`"use strict"; return (${expr})`)();
        return { expression: expr, result };
      } catch (e: any) {
        return { error: e.message };
      }
    }
    if (name === 'web_search') {
      return {
        query: args.query,
        results: [
          { title: 'Mock Result 1', snippet: `关于 ${args.query} 的模拟搜索结果 1` },
          { title: 'Mock Result 2', snippet: `关于 ${args.query} 的模拟搜索结果 2` },
        ],
      };
    }

    // --- file tools ---
    if (name === 'read') {
      const filePath = path.resolve(args.filePath || args.path || '');
      if (!filePath) throw new Error('filePath 必填');
      const content = await fs.readFile(filePath, 'utf8').catch((e: any) => { throw new Error(e.message); });
      return { filePath, content: content.slice(0, 20000) };
    }
    if (name === 'write') {
      const filePath = path.resolve(args.filePath || args.path || '');
      if (!filePath) throw new Error('filePath 必填');
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, args.content ?? '', 'utf8');
      return { filePath, ok: true };
    }
    if (name === 'edit') {
      const filePath = path.resolve(args.filePath || args.path || '');
      const oldString = args.oldString ?? args.old_string;
      const newString = args.newString ?? args.new_string;
      if (!filePath || oldString === undefined || newString === undefined) throw new Error('filePath/oldString/newString 必填');
      const content = await fs.readFile(filePath, 'utf8');
      if (!content.includes(oldString)) throw new Error('oldString not found');
      const next = content.replace(oldString, newString);
      await fs.writeFile(filePath, next, 'utf8');
      return { filePath, ok: true };
    }
    if (name === 'glob') {
      const { glob } = await import('glob' as any).catch(() => ({ glob: null }));
      if (!glob) {
        // fallback: use bash ls
        const pattern = args.pattern || args.glob || '*';
        const { stdout } = await exec(`ls -R 2>&1 | head -100`);
        return { pattern, fallback: stdout.slice(0, 5000) };
      }
      const pattern = args.pattern || '';
      const files = await (glob as any)(pattern, { nodir: true });
      return { pattern, files: (files as string[]).slice(0, 100) };
    }
    if (name === 'grep') {
      const pattern = args.pattern || '';
      const include = args.include || '**/*';
      const dir = args.path || '.';
      try {
        const { stdout } = await exec(`grep -rn --include="${include}" "${pattern}" ${dir} 2>&1 | head -100`);
        return { pattern, include, result: stdout.slice(0, 8000) };
      } catch (e: any) {
        return { pattern, error: e.message, stdout: e.stdout?.slice(0, 8000) };
      }
    }
    if (name === 'bash') {
      const command = args.command || args.cmd || '';
      const workdir = args.workdir || args.cwd || process.cwd();
      const timeout = args.timeout ?? 120000;
      try {
        const { stdout, stderr } = await exec(command, { cwd: workdir, timeout } as any);
        return { command, workdir, stdout: String(stdout).slice(0, 8000), stderr: String(stderr).slice(0, 8000) };
      } catch (e: any) {
        return { command, error: e.message, stdout: String(e.stdout || '').slice(0, 8000), stderr: String(e.stderr || '').slice(0, 8000) };
      }
    }
    if (name === 'webfetch') {
      const url = args.url;
      if (!url) throw new Error('url 必填');
      const res = await fetch(url);
      const text = await res.text();
      return { url, status: res.status, content: text.slice(0, 15000) };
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
