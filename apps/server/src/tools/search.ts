import * as fs from 'fs/promises';
import * as path from 'path';
import { exec as execCb } from 'child_process';
import { promisify } from 'util';
import type { BuiltinTool } from './types';

const exec = promisify(execCb);

const GLOB_IGNORE = new Set(['node_modules', '.git', 'dist', '.build', '.idea']);

function globToRegExp(pattern: string): RegExp {
  // 支持 * ? **（不含 brace expansion），匹配相对路径
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '*') {
      if (pattern[i + 1] === '*') {
        if (pattern[i + 2] === '/') { re += '(?:.*/)?'; i += 2; }
        else { re += '.*'; i++; }
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if ('+()^$.{}|[]\\'.includes(c)) re += '\\' + c;
    else re += c;
  }
  return new RegExp('^' + re + '$');
}

async function globWalk(cwd: string, pattern: string): Promise<string[]> {
  const re = globToRegExp(pattern.replace(/^\.\//, ''));
  const out: string[] = [];
  const stack = [cwd];
  while (stack.length && out.length < 500) {
    const dir = stack.pop()!;
    let entries: import('fs').Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch { continue; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!GLOB_IGNORE.has(e.name)) stack.push(full);
      } else {
        const rel = path.relative(cwd, full);
        if (re.test(rel) || re.test(e.name)) out.push(rel);
      }
    }
  }
  return out;
}

export const globTool: BuiltinTool = {
  name: 'glob',
  description: '按 glob 模式找文件，如 src/**/*.ts。默认忽略 node_modules/.git/dist。',
  parameters: {
    type: 'object',
    properties: {
      pattern: { type: 'string' },
      path: { type: 'string', description: '搜索根目录，默认 .' },
    },
    required: ['pattern'],
  },
  async execute(args: any) {
    const pattern = args.pattern || args.glob || '*';
    const cwd = path.resolve(args.path || args.cwd || '.');
    const files = await globWalk(cwd, pattern);
    return { pattern, files: files.slice(0, 100) };
  },
};

export const grepTool: BuiltinTool = {
  name: 'grep',
  description: '在目录中搜索文本内容（正则）。',
  parameters: {
    type: 'object',
    properties: {
      pattern: { type: 'string' },
      path: { type: 'string', description: '搜索目录，默认 .' },
      include: { type: 'string', description: '文件名过滤，如 *.ts' },
    },
    required: ['pattern'],
  },
  async execute(args: any) {
    const pattern = args.pattern || '';
    const include = args.include || '**/*';
    const dir = args.path || '.';
    try {
      const { stdout } = await exec(`grep -rn --include="${include}" "${pattern}" ${dir} 2>&1 | head -100`);
      return { pattern, include, result: stdout.slice(0, 8000) };
    } catch (e: any) {
      return { pattern, error: e.message, stdout: e.stdout?.slice(0, 8000) };
    }
  },
};
