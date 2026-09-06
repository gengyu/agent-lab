// 文件即工具：每个工具自带 注册信息 + 执行器，ToolService 只查表分发。
// 加新工具 = 在本目录新建一个文件 + 在 index.ts 里加一行，不碰老代码。

export type TodoStore = {
  write(sessionId: string, todos: any[]): any[];
  read(sessionId: string): any[];
};

export type ToolContext = {
  sessionId?: string;
  todo: TodoStore;
};

export type BuiltinTool = {
  name: string;
  /** 同名兼容（如 writetodo -> todowrite），新工具不用填 */
  aliases?: string[];
  description: string;
  /** JSON Schema，给大模型看的 */
  parameters: Record<string, any>;
  execute: (args: any, ctx: ToolContext) => Promise<any> | any;
};
