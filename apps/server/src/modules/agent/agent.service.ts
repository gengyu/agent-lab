import { Injectable } from '@nestjs/common';
import type { AgentConfig, ChatMessage, TraceStep } from '@agent-harness/shared';
import { LlmService } from '../llm/llm.service';
import { ToolService } from '../tool/tool.service';

@Injectable()
export class AgentService {
  constructor(
    private llm: LlmService,
    private tool: ToolService,
  ) {}

  async *run(
    agentConfig: AgentConfig,
    userInput: string,
    history: ChatMessage[] = [],
  ): AsyncGenerator<{ event: string; data: any }> {
    const messages: ChatMessage[] = [
      { role: 'system', content: agentConfig.systemPrompt.replace('{{now}}', new Date().toISOString()) },
      ...history,
      { role: 'user', content: userInput },
    ];

    let stepIndex = 0;
    let traces: TraceStep[] = [];
    const maxSteps = agentConfig.loopConfig?.maxSteps ?? 5;

    for (let step = 0; step < maxSteps; step++) {
      stepIndex = step + 1;
      yield { event: 'step_start', data: { index: stepIndex } };

      let thought = '';
      let thinking = '';
      let toolCalls: any[] = [];
      const t0 = Date.now();

      for await (const chunk of this.llm.chatStream(agentConfig, messages)) {
        if ((chunk as any).thinking) {
          thinking += (chunk as any).thinking;
          yield { event: 'thinking_chunk', data: { delta: (chunk as any).thinking, index: stepIndex } };
        }
        if (chunk.delta) {
          thought += chunk.delta;
          yield { event: 'llm_chunk', data: { delta: chunk.delta, index: stepIndex } };
        }
        if (chunk.toolCalls?.length) toolCalls = chunk.toolCalls;
        if (chunk.done) break;
      }

      const latencyMs = Date.now() - t0;

      // 三字段并列：thinking / content / tool_calls 均独立落库
      if (thinking) {
        const thinkingTrace: TraceStep = {
          id: `trace_${Date.now()}_${stepIndex}_thinking`,
          index: stepIndex,
          type: 'THOUGHT',
          content: thinking,
          latencyMs,
          timestamp: new Date().toISOString(),
        };
        traces.push(thinkingTrace);
        yield { event: 'step_end', data: thinkingTrace };
      }
      // content 即便伴随 tool_calls 也单独落 FINAL_ANSWER，便于三字段并列展示
      const hasContent = !!thought.trim();
      if (hasContent) {
        const contentTrace: TraceStep = {
          id: `trace_${Date.now()}_${stepIndex}_content`,
          index: stepIndex,
          type: 'FINAL_ANSWER',
          content: thought,
          latencyMs: thinking ? undefined : latencyMs,
          timestamp: new Date().toISOString(),
        };
        traces.push(contentTrace);
        yield { event: 'step_end', data: contentTrace };
      }

      if (toolCalls.length === 0) {
        if (!hasContent && !thinking) {
          const emptyTrace: TraceStep = {
            id: `trace_${Date.now()}_${stepIndex}`,
            index: stepIndex,
            type: 'FINAL_ANSWER',
            content: '',
            latencyMs,
            timestamp: new Date().toISOString(),
          };
          traces.push(emptyTrace);
          yield { event: 'step_end', data: emptyTrace };
        }
        // 保留 content 已入 history，此处不再重复 push
        if (hasContent) messages.push({ role: 'assistant', content: thought });
        else if (thinking) messages.push({ role: 'assistant', content: thinking } as any);
        else messages.push({ role: 'assistant', content: '' } as any);
        if (!toolCalls.length) break;
      }

      // has tool calls -> emit thought + tool calls
      const thoughtTrace: TraceStep = {
        id: `trace_${Date.now()}_${stepIndex}_thought`,
        index: stepIndex,
        type: 'THOUGHT',
        content: thought,
        latencyMs,
        timestamp: new Date().toISOString(),
      };
      traces.push(thoughtTrace);
      yield { event: 'step_end', data: thoughtTrace };

      messages.push({
        role: 'assistant',
        content: thought || `Calling ${toolCalls.map((t) => t.function.name).join(', ')}`,
        tool_calls: toolCalls.map((tc: any) => ({ id: tc.id, type: 'function', function: { name: tc.function.name, arguments: tc.function.arguments } })),
      } as any);

      for (const tc of toolCalls) {
        let args: any = {};
        try {
          args = JSON.parse(tc.function.arguments || '{}');
        } catch {}
        const toolDef = agentConfig.tools.find((t) => t.name === tc.function.name);
        yield { event: 'tool_call', data: { toolName: tc.function.name, toolArgs: args, index: stepIndex } };

        const result = toolDef ? await this.tool.execute(toolDef, args) : { error: 'tool not found' };

        yield { event: 'tool_result', data: { toolName: tc.function.name, result, index: stepIndex } };

        const toolTrace: TraceStep = {
          id: `trace_${Date.now()}_${stepIndex}_${tc.function.name}`,
          index: stepIndex,
          type: 'TOOL_CALL',
          content: `Tool ${tc.function.name}`,
          toolName: tc.function.name,
          toolArgs: args,
          toolResult: result,
          // @ts-ignore
          tool_call_id: tc.id,
          // @ts-ignore
          rawToolCalls: toolCalls.map((c: any) => ({ id: c.id, type: c.type, function: c.function })),
          timestamp: new Date().toISOString(),
        } as any;
        traces.push(toolTrace);
        const resultTrace: TraceStep = {
          id: `trace_${Date.now()}_${stepIndex}_${tc.function.name}_result`,
          index: stepIndex,
          type: 'TOOL_RESULT',
          content: JSON.stringify(result),
          toolName: tc.function.name,
          toolArgs: args,
          toolResult: result,
          // @ts-ignore
          tool_call_id: tc.id,
          timestamp: new Date().toISOString(),
        } as any;
        traces.push(resultTrace);
        yield { event: 'step_end', data: toolTrace };
        yield { event: 'step_end', data: resultTrace };

        messages.push({
          role: 'tool',
          content: JSON.stringify(result),
          tool_call_id: tc.id,
          name: tc.function.name,
        } as any);
      }

      // if CHAT level, break after first tool (should not happen)
      if (agentConfig.level === 'CHAT') break;
      if (agentConfig.level === 'TOOL_USE' && step >= 0) {
        // TOOL_USE: one round of tool then final answer
        // loop again to get final answer
        continue;
      }
    }

    // expose traces for session saving via final event
    yield { event: 'traces', data: traces };
  }
}
