import * as fs from 'fs/promises';
import * as path from 'path';
import type { BuiltinTool } from './types';

export const readTool: BuiltinTool = {
  name: 'read',
  description: '读取文件内容（最多前 20000 字符）。',
  parameters: {
    type: 'object',
    properties: { filePath: { type: 'string', description: '文件绝对或相对路径' } },
    required: ['filePath'],
  },
  async execute(args: any) {
    const filePath = path.resolve(args.filePath || args.path || '');
    if (!filePath) throw new Error('filePath 必填');
    const content = await fs.readFile(filePath, 'utf8').catch((e: any) => { throw new Error(e.message); });
    return { filePath, content: content.slice(0, 20000) };
  },
};

export const writeTool: BuiltinTool = {
  name: 'write',
  description: '创建或全量覆盖写文件，会自动建父目录。',
  parameters: {
    type: 'object',
    properties: { filePath: { type: 'string' }, content: { type: 'string' } },
    required: ['filePath', 'content'],
  },
  async execute(args: any) {
    const filePath = path.resolve(args.filePath || args.path || '');
    if (!filePath) throw new Error('filePath 必填');
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, args.content ?? '', 'utf8');
    return { filePath, ok: true };
  },
};

export const editTool: BuiltinTool = {
  name: 'edit',
  description: '对文件做精确字符串替换（单处；设 replaceAll=true 则全量替换）。',
  parameters: {
    type: 'object',
    properties: {
      filePath: { type: 'string' },
      oldString: { type: 'string' },
      newString: { type: 'string' },
      replaceAll: { type: 'boolean' },
    },
    required: ['filePath', 'oldString', 'newString'],
  },
  async execute(args: any) {
    const filePath = path.resolve(args.filePath || args.path || '');
    const oldString = args.oldString ?? args.old_string;
    const newString = args.newString ?? args.new_string;
    const replaceAll = args.replaceAll ?? args.replace_all ?? false;
    if (!filePath || oldString === undefined || newString === undefined) throw new Error('filePath/oldString/newString 必填');
    const content = await fs.readFile(filePath, 'utf8');
    if (!content.includes(oldString)) throw new Error('oldString not found');
    const next = replaceAll ? content.split(oldString).join(newString) : content.replace(oldString, newString);
    await fs.writeFile(filePath, next, 'utf8');
    return { filePath, ok: true };
  },
};

export const lsTool: BuiltinTool = {
  name: 'ls',
  description: '列目录（一层，返回 name + dir/file 类型）。',
  parameters: {
    type: 'object',
    properties: { path: { type: 'string', description: '目录路径，默认 .' } },
  },
  async execute(args: any) {
    const dir = path.resolve(args.path || args.dir || '.');
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch((e: any) => { throw new Error(e.message); });
    return {
      path: dir,
      entries: entries.slice(0, 200).map((e) => ({ name: e.name, type: e.isDirectory() ? 'dir' : 'file' })),
    };
  },
};
