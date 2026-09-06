// 聚合注册表：加新工具 = 新建文件 + 下面加一行。
// ConfigService 的 seed 和 ToolService 的分发都从这里取，单一来源。
import type { BuiltinTool } from './types';
import { bashTool } from './bash';
import { readTool, writeTool, editTool, lsTool } from './files';
import { globTool, grepTool } from './search';
import { webfetchTool, webSearchTool, calculatorTool } from './web';
import { todowriteTool, todoreadTool } from './todo';

export const BUILTIN_TOOLS: BuiltinTool[] = [
  bashTool,
  readTool,
  writeTool,
  editTool,
  lsTool,
  globTool,
  grepTool,
  webfetchTool,
  webSearchTool,
  calculatorTool,
  todowriteTool,
  todoreadTool,
];

export function findBuiltinTool(name: string): BuiltinTool | undefined {
  return BUILTIN_TOOLS.find((t) => t.name === name || t.aliases?.includes(name));
}
