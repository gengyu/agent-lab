export type AgentLevel = 'CHAT' | 'TOOL_USE' | 'REACT' | 'PLANNING' | 'HARNESS';

export type ModelConfig = {
  provider: 'openai' | 'anthropic' | 'deepseek' | 'custom';
  baseUrl: string;
  model: string;
  apiKey?: string;
  temperature: number;
  maxTokens: number;
  thinkingMode?: boolean; // true=深度思考（慢但更全），false=极速
};

export type ToolDefinition = {
  id: string;
  name: string;
  description: string;
  parameters: Record<string, any>; // JSON Schema
  mockHandler?: string; // JS code snippet for mock
  endpoint?: string; // http
  enabled: boolean;
};

export type AgentConfig = {
  id: string;
  name: string;
  level: AgentLevel;
  modelConfig: ModelConfig;
  systemPrompt: string;
  tools: ToolDefinition[];
  loopConfig: {
    maxSteps: number;
    stopOnNoToolCall: boolean;
    /** 记忆压缩：messages 字符超此阈值即摘要最老部分，默认 48000（约 12k token，chars/4 估算） */
    compactThresholdChars?: number;
    /** 压缩时保留最近 N 条消息原文，默认 12 */
    compactKeepMessages?: number;
  };
  createdAt?: string;
  updatedAt?: string;
};

export type ChatMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_call_id?: string;
  name?: string;
};

export type TraceStepType = 'THOUGHT' | 'TOOL_CALL' | 'TOOL_RESULT' | 'FINAL_ANSWER' | 'LLM_CHUNK' | 'PLAN' | 'RETRY';

export type TraceStep = {
  id: string;
  index: number;
  /** turn 内单调序（落库 seq），回放/重建的可靠排序 */
  seq?: number;
  type: TraceStepType;
  content: string;
  toolName?: string;
  toolArgs?: any;
  toolResult?: any;
  /** provider 的 tool_call id，续跑/回放 linkage；兼容读旧字段 tool_call_id */
  toolCallId?: string;
  /** 该步完整的原始 tool_calls 数组 */
  rawToolCalls?: any;
  /** 扩展位：{kind:'thinking'} 标思考、{declared:true} 标已申报未执行 */
  meta?: Record<string, any> | null;
  latencyMs?: number;
  usage?: { promptTokens?: number; completionTokens?: number };
  timestamp: string;
};

export type Session = {
  id: string;
  title: string;
  agentSnapshot: AgentConfig;
  userInput: string;
  traces: TraceStep[];
  createdAt: string;
};

export type StreamEvent =
  | { event: 'step_start'; data: { index: number } }
  | { event: 'llm_chunk'; data: { delta: string; index: number } }
  | { event: 'tool_call'; data: { toolName: string; toolArgs: any; index: number } }
  | { event: 'tool_result'; data: { toolName: string; result: any; index: number } }
  | { event: 'step_end'; data: TraceStep }
  | { event: 'done'; data: { sessionId: string } }
  | { event: 'error'; data: { message: string } };

export const DEFAULT_AGENT_CONFIG: AgentConfig = {
  id: 'default',
  name: 'Demo Agent',
  level: 'REACT',
  modelConfig: {
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    temperature: 0.7,
    maxTokens: 1024,
    thinkingMode: false,
  },
  systemPrompt: '',
  tools: [],
  loopConfig: { maxSteps: 5, stopOnNoToolCall: true },
};
