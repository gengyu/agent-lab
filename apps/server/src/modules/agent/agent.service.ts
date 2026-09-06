import { Injectable } from '@nestjs/common';
import type { AgentConfig, ChatMessage, TraceStep } from '@agent-harness/shared';
import { LlmService } from '../llm/llm.service';
import { ToolService } from '../tool/tool.service';

// 进程内单调计数：trace id 会成为 DB 主键，必须进程内唯一
let traceSeqCounter = 0;
const nextTraceId = (suffix: string) => `trace_${Date.now()}_${traceSeqCounter++}_${suffix}`;

@Injectable()
export class AgentService {
  constructor(
    private llm: LlmService,
    private tool: ToolService,
  ) {}

  /** 执行单个 tool call：跑执行器、落 tool 消息、组装双轨迹（不含 assistant 挂接消息，调用方负责） */
  private async runToolCall(
    agentConfig: AgentConfig,
    messages: ChatMessage[],
    call: { id: string; name: string; args: any },
    stepIndex: number,
    rawCalls: any[],
  ): Promise<{ args: any; result: any; toolTrace: TraceStep; resultTrace: TraceStep }> {
    let args: any = {};
    try {
      args = typeof call.args === 'string' ? JSON.parse(call.args || '{}') : (call.args || {});
    } catch {}
    const toolDef = agentConfig.tools.find((t) => t.name === call.name);
    const result = toolDef ? await this.tool.execute(toolDef, args) : { error: 'tool not found' };
    const toolTrace: TraceStep = {
      id: nextTraceId(call.name),
      index: stepIndex,
      type: 'TOOL_CALL',
      content: `Tool ${call.name}`,
      toolName: call.name,
      toolArgs: args,
      toolResult: result,
      toolCallId: call.id,
      rawToolCalls: rawCalls,
      timestamp: new Date().toISOString(),
    } as any;
    const resultTrace: TraceStep = {
      id: nextTraceId(`${call.name}_result`),
      index: stepIndex,
      type: 'TOOL_RESULT',
      content: JSON.stringify(result),
      toolName: call.name,
      toolArgs: args,
      toolResult: result,
      toolCallId: call.id,
      timestamp: new Date().toISOString(),
    } as any;
    messages.push({
      role: 'tool',
      content: JSON.stringify(result),
      tool_call_id: call.id,
      name: call.name,
    } as any);
    return { args, result, toolTrace, resultTrace };
  }

  async *run(
    agentConfig: AgentConfig,
    userInput: string,
    history: ChatMessage[] = [],
    opts?: {
      manualTools?: boolean;
      pendingToolCalls?: Array<{ id: string; name: string; args: any }>;
      traceIndex?: number;
    },
  ): AsyncGenerator<{ event: string; data: any }> {
    const messages: ChatMessage[] = [
      { role: 'system', content: agentConfig.systemPrompt.replace('{{now}}', new Date().toISOString()) },
      ...history,
      { role: 'user', content: userInput },
    ];

    let stepIndex = 0;
    let traces: TraceStep[] = [];
    const maxSteps = agentConfig.loopConfig?.maxSteps ?? 5;

    // 手动续跑：先执行一个挂起的 tool call，不占 LLM 轮次；剩下的继续挂起等下一次点击
    // 申报时的 TOOL_CALL 轨迹已存在（declaration 落过库），这里只补 RESULT，append-only 不重复
    let pending = [...(opts?.pendingToolCalls || [])];
    if (pending.length) {
      stepIndex = opts?.traceIndex ?? 1;
      const next = pending.shift()!;
      const callArgsStr = typeof next.args === 'string' ? next.args : JSON.stringify(next.args ?? {});
      messages.push({
        role: 'assistant',
        content: `Calling ${next.name}`,
        tool_calls: [{ id: next.id, type: 'function', function: { name: next.name, arguments: callArgsStr } }],
      } as any);
      const { args, result, resultTrace } = await this.runToolCall(agentConfig, messages, next, stepIndex, [next]);
      traces.push(resultTrace);
      yield { event: 'tool_call', data: { toolName: next.name, toolArgs: args, index: stepIndex } };
      yield { event: 'tool_result', data: { toolName: next.name, result, index: stepIndex } };
      yield { event: 'step_end', data: resultTrace };
      if (pending.length) {
        yield { event: 'pending', data: { calls: pending, index: stepIndex } };
      }
      yield { event: 'traces', data: traces };
      return;
    }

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
          id: nextTraceId(`${stepIndex}_thinking`),
          index: stepIndex,
          type: 'THOUGHT',
          content: thinking,
          latencyMs,
          meta: { kind: 'thinking' },
          timestamp: new Date().toISOString(),
        };
        traces.push(thinkingTrace);
        yield { event: 'step_end', data: thinkingTrace };
      }
      // content 即便伴随 tool_calls 也单独落 FINAL_ANSWER，便于三字段并列展示
      const hasContent = !!thought.trim();
      if (hasContent) {
        const contentTrace: TraceStep = {
          id: nextTraceId(`${stepIndex}_content`),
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
          console.warn(`[agent] 空步骤 step=${stepIndex}：无文本、无思考、无 toolCalls（messages=${messages.length}）`);
          const emptyTrace: TraceStep = {
            id: nextTraceId(`${stepIndex}_empty`),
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
        id: nextTraceId(`${stepIndex}_thought`),
        index: stepIndex,
        type: 'THOUGHT',
        content: thought,
        latencyMs,
        meta: { kind: 'content' },
        timestamp: new Date().toISOString(),
      };
      traces.push(thoughtTrace);
      yield { event: 'step_end', data: thoughtTrace };

      messages.push({
        role: 'assistant',
        content: thought || `Calling ${toolCalls.map((t) => t.function.name).join(', ')}`,
        tool_calls: toolCalls.map((tc: any) => ({ id: tc.id, type: 'function', function: { name: tc.function.name, arguments: tc.function.arguments } })),
      } as any);

      // 手动模式：申报即落轨迹（TOOL_CALL、无结果、meta.declared），执行时只补 RESULT——pending 可从库里推导
      if (opts?.manualTools) {
        for (const tc of toolCalls) {
          let args: any = {};
          try {
            args = JSON.parse(tc.function.arguments || '{}');
          } catch {}
          const declaredTrace: TraceStep = {
            id: nextTraceId(tc.function.name),
            index: stepIndex,
            type: 'TOOL_CALL',
            content: `Tool ${tc.function.name}`,
            toolName: tc.function.name,
            toolArgs: args,
            toolResult: null,
            toolCallId: tc.id,
            rawToolCalls: toolCalls,
            meta: { declared: true },
            timestamp: new Date().toISOString(),
          } as any;
          traces.push(declaredTrace);
          yield { event: 'step_end', data: declaredTrace };
        }
        yield { event: 'pending', data: { calls: toolCalls.map((tc: any) => ({ id: tc.id, name: tc.function.name, args: tc.function.arguments })), index: stepIndex } };
        break;
      }

      for (const tc of toolCalls) {
        const { args, result, toolTrace, resultTrace } = await this.runToolCall(
          agentConfig, messages, { id: tc.id, name: tc.function.name, args: tc.function.arguments }, stepIndex, toolCalls,
        );
        yield { event: 'tool_call', data: { toolName: tc.function.name, toolArgs: args, index: stepIndex } };
        yield { event: 'tool_result', data: { toolName: tc.function.name, result, index: stepIndex } };
        traces.push(toolTrace, resultTrace);
        yield { event: 'step_end', data: toolTrace };
        yield { event: 'step_end', data: resultTrace };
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
