import { Injectable } from '@nestjs/common';
import type { AgentConfig, ChatMessage } from '@agent-harness/shared';
import OpenAI from 'openai';
import type { ChatCompletionChunk, ChatCompletionMessageParam, ChatCompletionTool } from 'openai/resources/chat/completions';

export type LlmChunk = { delta: string; done: boolean; toolCalls?: any[]; thinking?: string };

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
    const thinking = !!(modelConfig as any).thinkingMode;

    if (useResponses) {
      yield* this.responsesStream(client, model, messages, tools, thinking);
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
      // 思考关时显式 low，避免模型默认 high 导致 23s
      ...(thinking ? { reasoning: { effort: 'high' } as any } : { reasoning: { effort: 'low' } as any }),
    } as any);

    let toolCallsAcc: Record<number, any> = {};
    for await (const chunk of stream as AsyncIterable<ChatCompletionChunk>) {
      const delta: any = (chunk as any).choices?.[0]?.delta;
      const reasoningDelta = delta?.reasoning_content ?? delta?.reasoning ?? (chunk as any).choices?.[0]?.message?.reasoning_content;
      if (reasoningDelta) {
        yield { delta: '', done: false, thinking: reasoningDelta };
        continue;
      }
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

  private async *responsesStream(client: OpenAI, model: string, messages: ChatMessage[], tools: any[], thinking?: boolean): AsyncGenerator<LlmChunk> {
    const input = this.toResponsesInput(messages);
    const resTools = this.toResponsesTools(tools);
    const reasoningParam = thinking ? { reasoning: { effort: 'high', summary: 'auto' } } : { reasoning: { effort: 'low', summary: 'auto' } };
    try {
      const stream: any = await (client as any).responses.create({ model, input, tools: resTools, stream: true, ...reasoningParam } as any);
      let textBuf = '';
      const toolCalls: { id: string; name: string; args: string }[] = [];
      for await (const event of stream) {
        const type = (event as any).type;
        if ((type === 'response.reasoning.delta' || type === 'response.reasoning_summary.delta') && (event as any).delta) {
          const d = (event as any).delta as string;
          yield { delta: '', done: false, thinking: d };
        } else if (type === 'response.output_text.delta' && (event as any).delta) {
          const d = (event as any).delta as string;
          textBuf += d;
          yield { delta: d, done: false };
        } else if (type === 'response.function_call.delta' || type === 'response.output_item.delta') {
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
      if (!textBuf && toolCalls.length === 0) {
        const resp: any = await (client as any).responses.create({ model, input, tools: resTools, stream: false, ...reasoningParam } as any);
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
      const response: any = await (client as any).responses.create({ model, input, tools: resTools, stream: false, ...reasoningParam } as any);
    const output: any[] = response.output || [];
    const textParts: string[] = [];
    const toolCalls: { id: string; name: string; args: string }[] = [];
    const reasoningParts: string[] = [];
    for (const item of output) {
      if (item.type === 'message' && item.content) for (const c of item.content) if (c.type === 'output_text' && c.text) textParts.push(c.text);
      else if (item.type === 'function_call') toolCalls.push({ id: item.call_id ?? item.id ?? `call_${toolCalls.length}`, name: item.name ?? '', args: item.arguments ?? '{}' });
      else if (item.type === 'reasoning') {
        const rc: any = item;
        if (rc.summary) reasoningParts.push(typeof rc.summary === 'string' ? rc.summary : JSON.stringify(rc.summary));
        else if (rc.content) reasoningParts.push(typeof rc.content === 'string' ? rc.content : JSON.stringify(rc.content));
        else if (rc.encrypted_content) reasoningParts.push('[思考已加密]');
      }
    }
    if (reasoningParts.length) {
      const r = reasoningParts.join('\n');
      for (const ch of r) { yield { delta: '', done: false, thinking: ch }; await new Promise((s) => setTimeout(s, 2)); }
    }
      const text = textParts.join('');
      if (text) for (const ch of text) { yield { delta: ch, done: false }; await new Promise((r) => setTimeout(r, 8)); }
      if (toolCalls.length) yield { delta: '', done: false, toolCalls: toolCalls.map((tc) => ({ id: tc.id, type: 'function', function: { name: tc.name, arguments: tc.args } })) };
      yield { delta: '', done: true };
    }
  }
}
