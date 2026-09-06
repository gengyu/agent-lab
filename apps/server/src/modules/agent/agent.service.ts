import { Injectable } from '@nestjs/common';
import type { AgentConfig, ChatMessage, TraceStep } from '@agent-harness/shared';
import { LlmService } from '../llm/llm.service';
import { ToolService } from '../tool/tool.service';
import { matchSkills } from '../../skills';

// 进程内单调计数：trace id 会成为 DB 主键，必须进程内唯一
let traceSeqCounter = 0;
const nextTraceId = (suffix: string) => `trace_${Date.now()}_${traceSeqCounter++}_${suffix}`;

/** HARNESS 可编排点（对齐 code 仓库 AgentMiddleware）：单个 hook 可选、顺序执行 */
export type AgentHook = {
  beforeModel?: (ctx: { messages: ChatMessage[]; tools: any[] }) => Promise<void> | void;
  afterModel?: (ctx: { text: string; calls: any[] }) => Promise<void> | void;
  beforeToolUse?: (ctx: { name: string; args: any }) => Promise<{ args?: any; skip?: boolean; result?: any } | void> | { args?: any; skip?: boolean; result?: any } | void;
  afterToolUse?: (ctx: { name: string; args: any; result: any }) => Promise<any | void> | any | void;
};

@Injectable()
export class AgentService {
  constructor(
    private llm: LlmService,
    private tool: ToolService,
  ) {}

  private hooks: AgentHook[] = [];

  /** 注册 HARNESS 钩子（进程内扩展点，教学演示用） */
  registerHook(h: AgentHook) {
    this.hooks.push(h);
    return () => {
      this.hooks = this.hooks.filter((x) => x !== h);
    };
  }

  /** 执行单个 tool call：跑执行器、落 tool 消息、组装双轨迹（不含 assistant 挂接消息，调用方负责） */
  private async runToolCall(
    agentConfig: AgentConfig,
    messages: ChatMessage[],
    call: { id: string; name: string; args: any },
    stepIndex: number,
    rawCalls: any[],
    rt: { hooks: AgentHook[]; level: string },
  ): Promise<{ args: any; result: any; toolTrace: TraceStep; resultTrace: TraceStep; extraTraces: TraceStep[] }> {
    let args: any = {};
    try {
      args = typeof call.args === 'string' ? JSON.parse(call.args || '{}') : (call.args || {});
    } catch {}
    const toolDef = agentConfig.tools.find((t) => t.name === call.name);
    const extraTraces: TraceStep[] = [];
    // beforeToolUse：可改参、可跳过（审批/Guardrail 演示点）
    for (const h of rt.hooks) {
      try {
        const d: any = await h.beforeToolUse?.({ name: call.name, args });
        if (d?.args !== undefined) args = d.args;
        if (d?.skip) {
          const skipped = d.result ?? { skipped: true, note: '被 beforeToolUse 钩子跳过' };
          return this.buildToolTraces(messages, call, args, skipped, stepIndex, rawCalls, extraTraces);
        }
      } catch {}
    }
    let result = toolDef ? await this.tool.execute(toolDef, args) : { error: 'tool not found' };
    // HARNESS：失败自动重试（≤2 次，落 RETRY 轨迹），成功直过
    let attempt = 0;
    while (rt.level === 'HARNESS' && toolDef && (result as any)?.error && attempt < 2) {
      attempt++;
      extraTraces.push({
        id: nextTraceId(`${call.name}_retry${attempt}`),
        index: stepIndex,
        type: 'RETRY',
        content: `第${attempt}次重试 ${call.name}：${String((result as any).error).slice(0, 120)}`,
        toolName: call.name,
        toolCallId: call.id,
        meta: { attempt, error: String((result as any).error).slice(0, 300) },
        timestamp: new Date().toISOString(),
      } as any);
      result = await this.tool.execute(toolDef, args);
    }
    // afterToolUse：可改写结果
    for (const h of rt.hooks) {
      try {
        const patched = await h.afterToolUse?.({ name: call.name, args, result });
        if (patched !== undefined) result = patched;
      } catch {}
    }
    return this.buildToolTraces(messages, call, args, result, stepIndex, rawCalls, extraTraces);
  }

  private buildToolTraces(
    messages: ChatMessage[],
    call: { id: string; name: string },
    args: any,
    result: any,
    stepIndex: number,
    rawCalls: any[],
    extraTraces: TraceStep[],
  ) {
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
    return { args, result, toolTrace, resultTrace, extraTraces };
  }

  /**
   * PLANNING 首轮：不带 tools 调一次模型，只要结构化计划。
   * 成功落 PLAN 轨迹并返回计划 JSON 文本；解析失败返回 null（调用方回退 REACT）。
   */
  private async *makePlan(
    agentConfig: AgentConfig,
    messages: ChatMessage[],
    traces: TraceStep[],
  ): AsyncGenerator<{ event: string; data: any }, string | null> {
    yield { event: 'step_start', data: { index: 0 } };
    const planSystem = `${messages[0].content}\n\n[PLANNING 模式] 你现在只做计划、不调用工具。以 JSON 输出执行计划，格式：{"steps":[{"title":"步骤名","tool":"工具名或null","hint":"给执行者的提示"}]}。只输出 JSON，不要解释。`;
    const planMsgs: ChatMessage[] = [{ role: 'system', content: planSystem }, ...messages.slice(1)];
    let planText = '';
    let planUsage: any = null;
    for await (const chunk of this.llm.chatStream({ ...agentConfig, tools: [] }, planMsgs)) {
      if (chunk.delta) planText += chunk.delta;
      if ((chunk as any).usage) planUsage = (chunk as any).usage;
      if (chunk.done) break;
    }
    let plan: any = null;
    try {
      plan = JSON.parse((planText.match(/\{[\s\S]*\}/)?.[0] || 'null') as string);
      if (!plan || !Array.isArray(plan.steps)) plan = null;
    } catch { plan = null; }
    const pretty = plan
      ? plan.steps.map((s: any, i: number) => `${i + 1}. ${s.title || ''}${s.tool ? ` [${s.tool}]` : ''}${s.hint ? ` — ${s.hint}` : ''}`).join('\n')
      : planText.slice(0, 2000);
    const planTrace: TraceStep = {
      id: nextTraceId('plan'),
      index: 0,
      type: 'PLAN',
      content: pretty,
      meta: plan
        ? { steps: plan.steps.length, planJson: JSON.stringify(plan).slice(0, 4000), ...(planUsage ? { usage: planUsage } : {}) }
        : { parseFailed: true, ...(planUsage ? { usage: planUsage } : {}) },
      timestamp: new Date().toISOString(),
    };
    traces.push(planTrace);
    yield { event: 'step_end', data: planTrace };
    return plan ? JSON.stringify(plan) : null;
  }

  async *run(
    agentConfig: AgentConfig,
    userInput: string,
    history: ChatMessage[] = [],
    opts?: {
      manualTools?: boolean;
      pendingToolCalls?: Array<{ id: string; name: string; args: any }>;
      traceIndex?: number;
      /** 续跑时带回已产出的 plan JSON（PLAN 轨迹 meta.planJson），避免每步重做计划 */
      planJson?: string;
      /** 本轮已声明过的 skill 名，避免 SKILL 轨迹重复落 */
      skillsDeclared?: string[];
    },
  ): AsyncGenerator<{ event: string; data: any }> {
    let messages: ChatMessage[] = [
      { role: 'system', content: agentConfig.systemPrompt.replace('{{now}}', new Date().toISOString()) },
      ...history,
      { role: 'user', content: userInput },
    ];

    let stepIndex = 0;
    let traces: TraceStep[] = [];
    const maxSteps = agentConfig.loopConfig?.maxSteps ?? 5;
    // HARNESS 专属可编排点；其他 level 保持纯净 loop，演示对比才明显
    const rt = { hooks: agentConfig.level === 'HARNESS' ? this.hooks : [], level: agentConfig.level };

    // Skill 按需注入：关键词命中即把 playbook 拼进 system（全文只在命中时花 token）；
    // 轨迹只落一次（续跑带回 skillsDeclared 去重），system 每次重建都注入（无状态，重建必需）
    if (!opts?.pendingToolCalls?.length) {
      const hits = matchSkills(userInput);
      if (hits.length) {
        const declared = new Set(opts?.skillsDeclared || []);
        const enabled = new Set((agentConfig.tools || []).filter((t) => t.enabled !== false).map((t) => t.name));
        for (const s of hits) {
          const missing = s.tools.filter((t) => !enabled.has(t));
          messages[0] = { role: 'system', content: `${messages[0].content}\n\n<skill name="${s.name}">\n${s.playbook}\n</skill>` };
          if (declared.has(s.name)) continue;
          const skillTrace: TraceStep = {
            id: nextTraceId(`skill_${s.name}`),
            index: 0,
            type: 'THOUGHT',
            content: `【Skill】命中 ${s.name}：${s.description}${missing.length ? `（缺配套工具：${missing.join(', ')}）` : ''}`,
            meta: { kind: 'skill', skill: s.name, missingTools: missing },
            timestamp: new Date().toISOString(),
          };
          traces.push(skillTrace);
          yield { event: 'step_end', data: skillTrace };
        }
      }
    }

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
      const { args, result, resultTrace, extraTraces } = await this.runToolCall(agentConfig, messages, next, stepIndex, [next], rt);
      traces.push(...extraTraces, resultTrace);
      yield { event: 'tool_call', data: { toolName: next.name, toolArgs: args, index: stepIndex } };
      yield { event: 'tool_result', data: { toolName: next.name, result, index: stepIndex } };
      for (const et of extraTraces) yield { event: 'step_end', data: et };
      yield { event: 'step_end', data: resultTrace };
      if (pending.length) {
        yield { event: 'pending', data: { calls: pending, index: stepIndex } };
      }
      yield { event: 'traces', data: traces };
      return;
    }

    // 记忆压缩：上下文超阈值，把最老的消息摘要成一条，保最近 N 条原文；
    // 摘要落 THOUGHT(meta.kind='compaction') 轨迹，前端重建时会把它当 assistant 消息带回，可渐进复用
    {
      const threshold = agentConfig.loopConfig?.compactThresholdChars ?? 48000;
      const keepN = agentConfig.loopConfig?.compactKeepMessages ?? 12;
      const chars = messages.reduce((n, m: any) => n + JSON.stringify(m.content ?? '').length, 0);
      const middle = messages.slice(1, -1);
      if (chars > threshold && middle.length > keepN) {
        const target = middle.slice(0, middle.length - keepN);
        const kept = middle.slice(middle.length - keepN);
        let summary = '';
        for await (const chunk of this.llm.chatStream({ ...agentConfig, tools: [] }, [
          { role: 'system', content: '你是对话压缩器。把以下多轮对话压缩成300字内的中文摘要，保留关键事实、已调用的工具及结果、待办事项。只输出摘要。' },
          { role: 'user', content: target.map((m: any) => `[${m.role}] ${typeof m.content === 'string' ? m.content : JSON.stringify(m.content)}`.slice(0, 2000)).join('\n') },
        ] as any)) {
          if (chunk.delta) summary += chunk.delta;
          if (chunk.done) break;
        }
        summary = summary.trim() || '（此前对话，无实质内容）';
        const compactTrace: TraceStep = {
          id: nextTraceId('compaction'),
          index: 0,
          type: 'THOUGHT',
          content: `【记忆压缩】${summary.slice(0, 1500)}`,
          meta: { kind: 'compaction', compactedChars: chars, keptMessages: kept.length },
          timestamp: new Date().toISOString(),
        };
        traces.push(compactTrace);
        yield { event: 'step_end', data: compactTrace };
        messages = [messages[0], { role: 'assistant', content: `【此前对话摘要】\n${summary}` } as any, ...kept, messages[messages.length - 1]];
      }
    }

    // PLANNING：首轮先出结构化计划（不带 tools 调模型），落 PLAN 轨迹，后续步骤 system 携带计划执行；
    // 续跑带回 planJson 则复用，不重做（解析失败就地回退 REACT，不卡演示）
    if (agentConfig.level === 'PLANNING') {
      const planText: string | null = opts?.planJson || (yield* this.makePlan(agentConfig, messages, traces));
      if (planText) {
        messages[0] = { role: 'system', content: `${messages[0].content}\n\n当前执行计划：\n${planText.slice(0, 4000)}` };
      }
    }

    for (let step = 0; step < maxSteps; step++) {
      stepIndex = step + 1;
      yield { event: 'step_start', data: { index: stepIndex } };

      let thought = '';
      let thinking = '';
      let toolCalls: any[] = [];
      let stepUsage: any = null;
      const t0 = Date.now();

      for (const h of rt.hooks) {
        try { await h.beforeModel?.({ messages, tools: agentConfig.tools }); } catch {}
      }
      for await (const chunk of this.llm.chatStream(agentConfig, messages)) {
        if ((chunk as any).usage) stepUsage = (chunk as any).usage;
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
      for (const h of rt.hooks) {
        try { await h.afterModel?.({ text: thought, calls: toolCalls }); } catch {}
      }

      // 三字段并列：thinking / content / tool_calls 均独立落库
      // 本步 usage 只挂一条轨迹（优先 content），避免后续汇总重复计数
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
          meta: stepUsage ? { usage: stepUsage } : undefined,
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
            meta: stepUsage ? { usage: stepUsage } : undefined,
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
        meta: { kind: 'content', ...(stepUsage && !hasContent ? { usage: stepUsage } : {}) },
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
        const { args, result, toolTrace, resultTrace, extraTraces } = await this.runToolCall(
          agentConfig, messages, { id: tc.id, name: tc.function.name, args: tc.function.arguments }, stepIndex, toolCalls, rt,
        );
        yield { event: 'tool_call', data: { toolName: tc.function.name, toolArgs: args, index: stepIndex } };
        yield { event: 'tool_result', data: { toolName: tc.function.name, result, index: stepIndex } };
        traces.push(toolTrace, ...extraTraces, resultTrace);
        yield { event: 'step_end', data: toolTrace };
        for (const et of extraTraces) yield { event: 'step_end', data: et };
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
