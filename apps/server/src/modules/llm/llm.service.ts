import { Injectable } from '@nestjs/common';
import type { AgentConfig, ChatMessage } from '@agent-harness/shared';
import OpenAI from 'openai';
import type { ChatCompletionChunk, ChatCompletionMessageParam, ChatCompletionTool } from 'openai/resources/chat/completions';

export type LlmChunk = { delta: string; done: boolean; toolCalls?: any[] };

function stripGoPrefix(model: string): string {
  return model.startsWith('opencode-go/') ? model.slice('opencode-go/'.length) : model;
}

@Injectable()
export class LlmService {
  private getClient(modelConfig: any): OpenAI {
    // openai 库会自动读取 https_proxy 等环境变量（需 NODE_USE_ENV_PROXY=1 或新版 Bun 已支持）
    // 为确保 muse 走代理，依赖进程已 export https_proxy=http://127.0.0.1:7897
    return new OpenAI({ apiKey: modelConfig.apiKey, baseURL: modelConfig.baseUrl });
  }

  private isResponsesModel(model: string): boolean {
    return model.includes('muse-spark') || model.includes('grok-4') || ['muse-spark-1.2-contributor', 'gpt-5.6-luna', 'grok-4.6', 'grok-4.5'].includes(model);
  }

  async *chatStream(config: AgentConfig, messages: ChatMessage[]): AsyncGenerator<LlmChunk> {
    const { modelConfig, tools } = config;
    if (!modelConfig.apiKey) throw new Error('未配置模型 API Key，请在模型管理中配置');

    const client = this.getClient(modelConfig);
    const model = stripGoPrefix(modelConfig.model);
    const useResponses = this.isResponsesModel(model);

    if (useResponses) {
      yield* this.responsesStream(client, model, messages, tools);
      return;
    }

    const chatTools: ChatCompletionTool[] | undefined = tools?.filter((t) => t.enabled).map((t) => ({
      type: 'function' as const,
      function: { name: t.name, description: t.description, parameters: t.parameters as any },
    }));

    const stream: any = await client.chat.completions.create({
      model,
      messages: messages as unknown as ChatCompletionMessageParam[],
      stream: true,
      ...(chatTools?.length ? { tools: chatTools } : {}),
    } as any);

    let toolCallsAcc: Record<number, any> = {};
    for await (const chunk of stream as AsyncIterable<ChatCompletionChunk>) {
      const delta: any = (chunk as any).choices?.[0]?.delta;
      if (delta?.content) yield { delta: delta.content, done: false };
      if (delta?.tool_calls) {
        for (const tc of delta.tool_calls) {
          const idx = tc.index ?? 0;
          if (!toolCallsAcc[idx]) toolCallsAcc[idx] = { id: tc.id, function: { name: '', arguments: '' } };
          if (tc.id) toolCallsAcc[idx].id = tc.id;
          if (tc.function?.name) toolCallsAcc[idx].function.name += tc.function.name;
          if (tc.function?.arguments) toolCallsAcc[idx].function.arguments += tc.function.arguments;
        }
      }
      const finish = (chunk as any).choices?.[0]?.finish_reason;
      if (finish === 'tool_calls') {
        const toolCalls = Object.values(toolCallsAcc).map((tc: any) => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.function.name, arguments: tc.function.arguments },
        }));
        yield { delta: '', done: false, toolCalls };
        toolCallsAcc = {};
      }
    }
    yield { delta: '', done: true };
  }

  // ---- Responses API (muse/grok) ----
  private toResponsesInput(messages: ChatMessage[]): unknown[] {
    const input: unknown[] = [];
    for (const m of messages) {
      if (m.role === 'system' || m.role === 'user') {
        input.push({ role: m.role, content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content) });
      } else if (m.role === 'assistant') {
        const am: any = m;
        if (am.tool_calls?.length) {
          if (am.content) input.push({ role: 'assistant', content: am.content });
          for (const tc of am.tool_calls) input.push({ type: 'function_call', call_id: tc.id, name: tc.function.name, arguments: tc.function.arguments || '{}' });
        } else if (am.content) input.push({ role: 'assistant', content: am.content });
      } else if (m.role === 'tool') {
        const tm: any = m;
        input.push({ type: 'function_call_output', call_id: tm.tool_call_id, output: tm.content });
      }
    }
    return input;
  }
  private toResponsesTools(tools?: any[]): unknown[] | undefined {
    if (!tools?.length) return undefined;
    return tools.filter((t: any) => t.enabled !== false).map((t: any) => ({ type: 'function', name: t.name, description: t.description, parameters: t.parameters, strict: false }));
  }

  private async *responsesStream(client: OpenAI, model: string, messages: ChatMessage[], tools: any[]): AsyncGenerator<LlmChunk> {
    const input = this.toResponsesInput(messages);
    const resTools = this.toResponsesTools(tools);
    // 优先走流式 responses，避免 23s 才首字
    try {
      const stream: any = await (client as any).responses.create({ model, input, tools: resTools, stream: true });
      let textBuf = '';
      const toolCalls: { id: string; name: string; args: string }[] = [];
      for await (const event of stream) {
        const type = (event as any).type;
        if (type === 'response.output_text.delta' && (event as any).delta) {
          const d = (event as any).delta as string;
          textBuf += d;
          yield { delta: d, done: false };
        } else if (type === 'response.function_call.delta' || type === 'response.output_item.delta') {
          // 兼容不同事件形态，最终在 completed 时统一收敛
        } else if (type === 'response.completed' || type === 'response.output_text.done') {
          const out = (event as any).response?.output || (event as any).output;
          if (out) {
            for (const item of out) {
              if (item.type === 'function_call') toolCalls.push({ id: item.call_id ?? item.id ?? `call_${toolCalls.length}`, name: item.name ?? '', args: item.arguments ?? '{}' });
            }
          }
        }
      }
      if (toolCalls.length) yield { delta: '', done: false, toolCalls: toolCalls.map((tc) => ({ id: tc.id, type: 'function', function: { name: tc.name, arguments: tc.args } })) };
      // 兜底：若流式未吐 tool_calls 但 completed 包含
      if (!textBuf && toolCalls.length === 0) {
        // fallback to non-stream single shot
        const resp: any = await (client as any).responses.create({ model, input, tools: resTools, stream: false });
        const out: any[] = resp.output || [];
        for (const item of out) {
          if (item.type === 'message' && item.content) for (const c of item.content) if (c.type === 'output_text' && c.text) textBuf += c.text;
          else if (item.type === 'function_call') toolCalls.push({ id: item.call_id ?? item.id ?? `call_${toolCalls.length}`, name: item.name ?? '', args: item.arguments ?? '{}' });
        }
        if (textBuf) for (const ch of textBuf) { yield { delta: ch, done: false }; await new Promise((r) => setTimeout(r, 4)); }
        if (toolCalls.length) yield { delta: '', done: false, toolCalls: toolCalls.map((tc) => ({ id: tc.id, type: 'function', function: { name: tc.name, arguments: tc.args } })) };
      }
      yield { delta: '', done: true };
      return;
    } catch (e) {
      // 回退到非流式（兼容旧版）
      const response: any = await (client as any).responses.create({ model, input, tools: resTools, stream: false });
      const output: any[] = response.output || [];
      const textParts: string[] = [];
      const toolCalls: { id: string; name: string; args: string }[] = [];
      for (const item of output) {
        if (item.type === 'message' && item.content) for (const c of item.content) if (c.type === 'output_text' && c.text) textParts.push(c.text);
        else if (item.type === 'function_call') toolCalls.push({ id: item.call_id ?? item.id ?? `call_${toolCalls.length}`, name: item.name ?? '', args: item.arguments ?? '{}' });
      }
      const text = textParts.join('');
      if (text) for (const ch of text) { yield { delta: ch, done: false }; await new Promise((r) => setTimeout(r, 8)); }
      if (toolCalls.length) yield { delta: '', done: false, toolCalls: toolCalls.map((tc) => ({ id: tc.id, type: 'function', function: { name: tc.name, arguments: tc.args } })) };
      yield { delta: '', done: true };
    }
  }
}
