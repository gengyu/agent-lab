import { exec as execCb } from 'child_process';
import { promisify } from 'util';
import type { BuiltinTool } from './types';

const exec = promisify(execCb);

export const bashTool: BuiltinTool = {
  name: 'bash',
  description: '在服务器上执行 shell 命令。优先用 read/glob/grep 定位文件，用 bash 跑构建、测试、脚本。',
  parameters: {
    type: 'object',
    properties: {
      command: { type: 'string', description: '要执行的 shell 命令' },
      workdir: { type: 'string', description: '工作目录，默认进程 cwd' },
      timeout: { type: 'number', description: '超时毫秒，默认 120000' },
    },
    required: ['command'],
  },
  async execute(args: any) {
    const command = args.command || args.cmd || '';
    const workdir = args.workdir || args.cwd || process.cwd();
    const timeout = args.timeout ?? 120000;
    try {
      const { stdout, stderr } = await exec(command, { cwd: workdir, timeout } as any);
      return { command, workdir, stdout: String(stdout).slice(0, 8000), stderr: String(stderr).slice(0, 8000) };
    } catch (e: any) {
      return { command, error: e.message, stdout: String(e.stdout || '').slice(0, 8000), stderr: String(e.stderr || '').slice(0, 8000) };
    }
  },
};
