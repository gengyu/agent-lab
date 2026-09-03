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

export type TraceStepType = 'THOUGHT' | 'TOOL_CALL' | 'TOOL_RESULT' | 'FINAL_ANSWER' | 'LLM_CHUNK';

export type TraceStep = {
  id: string;
  index: number;
  type: TraceStepType;
  content: string;
  toolName?: string;
  toolArgs?: any;
  toolResult?: any;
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
