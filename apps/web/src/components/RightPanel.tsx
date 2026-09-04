import { useEffect, useRef, useState } from 'react';
import type { AgentConfig, TraceStep } from '@agent-harness/shared';

type Turn = {
  id: string;
  userInput: string;
  traces: TraceStep[];
  createdAt: string;
};

type Props = {
  config: AgentConfig;
  traces: TraceStep[]; // kept for compatibility, not primary
  setTraces: (t: TraceStep[]) => void;
  replaySession: any | null;
  onSaved: () => void;
  onNewAll: () => void;
  onClearReplay: () => void;
};

function badgeFor(type: string) {
  if (type === 'THOUGHT') return { label: 'Thought', cls: 'badge-thought' };
  if (type === 'TOOL_CALL') return { label: 'Tool Call', cls: 'badge-tool' };
  if (type === 'TOOL_RESULT') return { label: 'Tool Result', cls: 'badge-result' };
  if (type === 'FINAL_ANSWER') return { label: 'Final Answer', cls: 'badge-final' };
  return { label: type, cls: 'badge-thought' };
}
function accentFor(type: string) {
  if (type === 'THOUGHT') return '#8b5cf6';
  if (type === 'TOOL_CALL') return '#f59e0b';
  if (type === 'TOOL_RESULT') return '#06b6d4';
  if (type === 'FINAL_ANSWER') return '#10b981';
  return '#e2e8f0';
}

function ThinkingView({ content, meta }: { content: string; meta?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ border: '1px solid #e9d5ff', borderRadius: 8, overflow: 'hidden', background: '#faf5ff' }}>
      <button
        onClick={() => setOpen((v) => !v)}
        style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 10px', background: 'transparent', border: 'none', cursor: 'pointer', fontSize: 11, fontWeight: 700, color: '#7c3aed' }}
      >
        <span>● Thinking {open ? '▴' : '▾'} <span style={{ fontWeight: 400, color: '#a78bfa' }}>{open ? '收起' : '展开'}</span> {meta && <span style={{ fontWeight: 400, color: '#c4b5fd', marginLeft: 6 }}>{meta}</span>}</span>
        <span style={{ fontSize: 10, color: '#a78bfa' }}>{content.length}字</span>
      </button>
      <div style={{ maxHeight: open ? 320 : 88, overflow: 'auto', background: 'white', borderTop: '1px solid #e9d5ff', padding: '8px 10px' }}>
        <pre style={{ margin: 0, fontSize: 12, lineHeight: 1.6, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{content}</pre>
      </div>
    </div>
  );
}

export default function RightPanel({ config, setTraces, replaySession, onSaved, onNewAll, onClearReplay }: Props) {
  const [history, setHistory] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [defaultUserPrompt, setDefaultUserPrompt] = useState('');
  const [showDefault, setShowDefault] = useState(false);
  const [autoLoop, setAutoLoop] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [liveMap, setLiveMap] = useState<Record<string, string>>({});
  const [thinkingLiveMap, setThinkingLiveMap] = useState<Record<string, string>>({});
  const [draftMap, setDraftMap] = useState<Record<string, string>>({});
  const turnsRef = useRef<Turn[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const pausedRef = useRef(false);

  // when replaySession changes, load its history or flat traces
  useEffect(() => {
    if (!replaySession) return;
    if (replaySession.agentSnapshot?.defaultUserPrompt) {
      setDefaultUserPrompt(replaySession.agentSnapshot.defaultUserPrompt);
    }
    let turns: Turn[] = [];
    if (Array.isArray(replaySession.history) && replaySession.history.length) {
      turns = replaySession.history;
    } else if (Array.isArray(replaySession.traces) && replaySession.traces.length) {
      turns = [
        {
          id: replaySession.id || `turn_${Date.now()}`,
          userInput: replaySession.userInput || '历史会话',
          traces: replaySession.traces,
          createdAt: replaySession.createdAt,
        },
      ];
    }
    setHistory(turns);
    turnsRef.current = turns;
    const flat = turns.flatMap((t) => t.traces);
    setTraces(flat);
  }, [replaySession]);

  const buildHistoryMessages = (upToIdx: number, includeCurrent = false) => {
    const msgs: any[] = [];
    const upto = includeCurrent ? upToIdx + 1 : upToIdx;
    for (let i = 0; i < upto; i++) {
      const t = turnsRef.current[i] || history[i];
      if (!t) continue;
      msgs.push({ role: 'user', content: t.userInput });
      const thought = t.traces.find((x) => x.type === 'THOUGHT')?.content;
      const final = t.traces.find((x) => x.type === 'FINAL_ANSWER')?.content;
      const toolCalls = t.traces.filter((x) => x.type === 'TOOL_CALL');
      if (thought || final || toolCalls.length) {
        const assistant: any = { role: 'assistant', content: final || thought || '' };
        if (toolCalls.length) {
          assistant.tool_calls = toolCalls.map((tc: any) => ({
            id: tc.tool_call_id || tc.id || `call_${Math.random().toString(36).slice(2, 8)}`,
            type: 'function',
            function: { name: tc.toolName, arguments: JSON.stringify(tc.toolArgs || {}) },
          }));
          if (!assistant.content) assistant.content = `Calling ${toolCalls.map((c: any) => c.toolName).join(', ')}`;
        }
        msgs.push(assistant);
      }
      t.traces.filter((x) => x.type === 'TOOL_RESULT').forEach((tr: any) => {
        msgs.push({ role: 'tool', content: JSON.stringify(tr.toolResult), tool_call_id: tr.tool_call_id || tr.id, name: tr.toolName });
      });
    }
    return msgs;
  };

  // 自动滚动到底部
  useEffect(() => {
    if (timelineRef.current) {
      timelineRef.current.scrollTop = timelineRef.current.scrollHeight;
    }
  }, [liveMap, thinkingLiveMap, history]);

  const runTurn = async (turnId: string, userInput: string, idx: number, opts?: { singleStep?: boolean; isContinue?: boolean }) => {
    const abort = new AbortController();
    abortRef.current = abort;
    pausedRef.current = false;
    setRunningId(turnId);
    setLiveMap((m) => ({ ...m, [turnId]: '' }));
    setThinkingLiveMap((m) => ({ ...m, [turnId]: '' }));
    const isContinue = !!opts?.isContinue;
    if (!opts?.singleStep || !isContinue) {
      // 非续跑才清空当前轮轨迹，续跑则保留
      if (!isContinue) {
        setHistory((prev) => {
          const next = [...prev];
          next[idx] = { ...next[idx], traces: [] };
          turnsRef.current = next;
          return next;
        });
      }
    }

    const historyMsgs = isContinue ? buildHistoryMessages(idx, true) : buildHistoryMessages(idx);
    let doneTraces: TraceStep[] = isContinue ? (turnsRef.current[idx]?.traces || []) : opts?.singleStep ? (turnsRef.current[idx]?.traces || []) : [];
    try {
      const res = await fetch('/api/agent/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentConfig: { ...config, loopConfig: { ...config.loopConfig, maxSteps: opts?.singleStep ? 1 : config.loopConfig.maxSteps } }, userInput, history: historyMsgs }),
        signal: abort.signal,
      });
      if (!res.body) throw new Error('no body');
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';
        for (const part of parts) {
          const lines = part.split('\n');
          let event = '';
          let dataStr = '';
          for (const line of lines) {
            if (line.startsWith('event: ')) event = line.slice(7).trim();
            if (line.startsWith('data: ')) dataStr = line.slice(6);
          }
          if (!event || !dataStr) continue;
          const data = JSON.parse(dataStr);
          if (event === 'thinking_chunk') {
            setThinkingLiveMap((m) => ({ ...m, [turnId]: (m[turnId] || '') + data.delta }));
          } else if (event === 'llm_chunk') {
            setLiveMap((m) => ({ ...m, [turnId]: (m[turnId] || '') + data.delta }));
          } else if (event === 'tool_call') {
            const argStr = (() => {
              const a = data.toolArgs;
              if (a.todos) return `(${a.todos.length} todos)`;
              const keys = Object.keys(a || {});
              if (keys.length === 1) return `(${JSON.stringify(a[keys[0]]).slice(0, 60)})`;
              return `(${JSON.stringify(a).slice(0, 80)})`;
            })();
            setLiveMap((m) => ({ ...m, [turnId]: (m[turnId] || '') + `\n${data.toolName}${argStr}` }));
          } else if (event === 'tool_result') {
            const r = data.result;
            const summary = r.todos ? `→ ${r.todos.length} todos` : r.content ? `→ ${String(r.content).slice(0, 60)}` : `→ ${JSON.stringify(r).slice(0, 80)}`;
            setLiveMap((m) => ({ ...m, [turnId]: (m[turnId] || '') + ` ${summary}` }));
          } else if (event === 'step_end') {
            doneTraces = [...doneTraces, data];
            setHistory((prev) => {
              const next = [...prev];
              next[idx] = { ...next[idx], traces: [...doneTraces] };
              turnsRef.current = next;
              setTraces(next.flatMap((t) => t.traces));
              return next;
            });
          } else if (event === 'done') {
            const finalTraces = data.traces || doneTraces;
            setHistory((prev) => {
              const next = [...prev];
              next[idx] = { ...next[idx], traces: finalTraces.length ? finalTraces : doneTraces };
              turnsRef.current = next;
              setTraces(next.flatMap((t) => t.traces));
              return next;
            });
          } else if (event === 'error') {
            alert(data.message);
          }
        }
      }
    } catch (e: any) {
      if ((e as any)?.name === 'AbortError' || String(e.message).includes('aborted')) {
        // 暂停不弹 alert，仅保留已产出
      } else {
        alert(e.message);
      }
    } finally {
      setRunningId(null);
      abortRef.current = null;
      setLiveMap((m) => {
        const n = { ...m };
        delete n[turnId];
        return n;
      });
      setThinkingLiveMap((m) => {
        const n = { ...m };
        delete n[turnId];
        return n;
      });
    }
  };

  const handleSend = async () => {
    if (!input.trim() || runningId) return;
    const effectiveInput = defaultUserPrompt.trim() ? `${defaultUserPrompt.trim()}\n\n用户问题：${input.trim()}` : input.trim();
    const turn: Turn = { id: `turn_${Date.now()}`, userInput: input.trim(), traces: [], createdAt: new Date().toISOString() };
    const nextHistory = [...history, turn];
    setHistory(nextHistory);
    turnsRef.current = nextHistory;
    setInput('');
    if (replaySession) onClearReplay();
    await runTurn(turn.id, effectiveInput, nextHistory.length - 1, { singleStep: !autoLoop });
  };

  const handleReExecute = async (idx: number) => {
    if (runningId) return;
    const turn = history[idx];
    const draftVal = draftMap[turn.id];
    const rawInput = (draftVal !== undefined ? draftVal : turn.userInput).trim();
    if (!rawInput) return alert('输入不能为空');
    const effectiveInput = defaultUserPrompt.trim() ? `${defaultUserPrompt.trim()}\n\n用户问题：${rawInput}` : rawInput;
    const truncated = history.slice(0, idx + 1).map((t, i) => (i === idx ? { ...t, userInput: rawInput, traces: [] } : t));
    setHistory(truncated);
    turnsRef.current = truncated;
    setTraces(truncated.flatMap((t) => t.traces));
    await runTurn(turn.id, effectiveInput, idx, { singleStep: !autoLoop });
  };

  const handleContinue = async () => {
    if (!history.length || runningId) return;
    const idx = history.length - 1;
    const turn = history[idx];
    // 手动续跑不发占位用户消息，直接沿用该轮已有 history 续下一 Loop
    await runTurn(turn.id, turn.userInput, idx, { singleStep: true, isContinue: true });
  };

  const handleSave = async () => {
    if (!history.length) return alert('无对话可保存为工程');
    const isUpdate = !!(replaySession && replaySession.id);
    const title = isUpdate ? replaySession.title : (prompt('工程名称', history[0]?.userInput.slice(0, 20) || '未命名工程') || history[0]?.userInput.slice(0, 20) || '未命名工程');
    const snapshotWithDefault = { ...config, defaultUserPrompt };
    // 新存储优先走 Conversation，需按 Turn/Trace 结构
    const turnsPayload = history.map((t, idx) => ({ id: t.id, idx, userInput: t.userInput, createdAt: t.createdAt, traces: t.traces }));
    const flat = history.flatMap((t) => t.traces);
    const isConv = !!(replaySession as any)?.turns || (replaySession as any)?._isConv;
    const url = isUpdate ? (isConv ? `/api/conversations/${replaySession.id}` : `/api/sessions/${replaySession.id}`) : '/api/conversations';
    const method = isUpdate ? 'PUT' : 'POST';
    const body: any = isUpdate && isConv
      ? { title, defaultUserPrompt, agentSnapshot: snapshotWithDefault, turns: turnsPayload }
      : isUpdate
        ? { title, userInput: history[0].userInput, agentSnapshot: snapshotWithDefault, traces: flat, history }
        : { title, defaultUserPrompt, agentSnapshot: snapshotWithDefault, turns: turnsPayload };
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (res.ok) {
      alert(isUpdate ? '已自动更新工程' : '已保存为 Agent 工程');
      onSaved();
    }
  };

  const handlePause = () => {
    pausedRef.current = true;
    abortRef.current?.abort();
    setRunningId(null);
  };

  const handleNew = () => {
    abortRef.current?.abort();
    onNewAll();
    setHistory([]);
    turnsRef.current = [];
    setTraces([]);
    setLiveMap({});
    setThinkingLiveMap({});
    setDraftMap({});
  };

  const isReplayMode = !!replaySession && history.length > 0 && !runningId && history.every((t) => t.traces.length > 0) && replaySession.history;

  return (
    <>
      <div className="right-header">
        <div>
          <div className="right-title">对话演练 {runningId && <span className="badge badge-live">RUNNING</span>}</div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 600, color: autoLoop ? '#7c3aed' : '#64748b', cursor: 'pointer' }}>
            <input type="checkbox" checked={autoLoop} onChange={(e) => setAutoLoop(e.target.checked)} style={{ accentColor: '#7c3aed' }} />
            自动 Loop
          </label>
          {runningId && (
            <button className="btn btn-sm" onClick={handlePause} style={{ background: '#fef2f2', borderColor: '#fecaca', color: '#dc2626' }}>
              暂停
            </button>
          )}
          <span style={{ width: 1, height: 16, background: '#e2e8f0' }} />
          <button className="btn btn-sm" onClick={handleNew} title="重置左侧所有配置与右侧对话">新建工程</button>
          <button className="btn btn-sm btn-primary" disabled={!history.length} onClick={handleSave} style={{ opacity: history.length ? 1 : 0.5 }}>保存为工程</button>
          {replaySession && <button className="btn btn-sm btn-ghost" onClick={onClearReplay}>退出</button>}
        </div>
      </div>

      {/* 顶部默认用户提示词 — 默认折叠 */}
      <div style={{ padding: '10px 20px', background: 'white', borderBottom: '1px solid #e2e8f0' }}>
        <button onClick={() => (document.getElementById('default-prompt-block') as any)?.classList.toggle('hidden')} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'transparent', border: 'none', cursor: 'pointer', padding: 0 }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: '#475569', letterSpacing: '0.04em' }}>默认用户提示词 <span style={{ fontWeight: 400, color: '#94a3b8' }}>（sol / name 等）</span> {defaultUserPrompt && <span style={{ background: '#eef2ff', color: '#6366f1', padding: '1px 6px', borderRadius: 999, fontSize: 10, marginLeft: 6 }}>{defaultUserPrompt.split('\n').length} 行</span>}</span>
          <span style={{ fontSize: 11, color: '#94a3b8' }}>{defaultUserPrompt ? '▾' : '▸'} {defaultUserPrompt ? '收起' : '展开'}</span>
        </button>
        <div id="default-prompt-block" className={defaultUserPrompt ? '' : 'hidden'} style={{ marginTop: 8, display: defaultUserPrompt ? 'block' : 'none' }}>
          <textarea
            className="textarea"
            value={defaultUserPrompt}
            onChange={(e) => setDefaultUserPrompt(e.target.value)}
            placeholder="sol: xxx\nname: 张三\nrole: ..."
            rows={3}
            style={{ minHeight: 84 }}
          />
        </div>
      </div>

      {replaySession && isReplayMode && (
        <div style={{ margin: '12px 20px 0', background: '#eef2ff', border: '1px solid #c7d2fe', color: '#4338ca', padding: '9px 12px', borderRadius: 10, fontSize: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
          <span>◐</span> 已加载 Agent 工程 <b>{replaySession.title}</b> — {new Date(replaySession.createdAt).toLocaleString()}
        </div>
      )}

      <div ref={timelineRef} className="timeline-wrap" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {history.length === 0 && !runningId ? (
          <div className="empty-state">
            <div className="empty-icon">✧</div>
            <div style={{ fontSize: 13, fontWeight: 600, color: '#334155' }}>暂无对话</div>
            <div style={{ fontSize: 12, marginTop: 4 }}>在底部输入问题，左侧工具/模型下拉即时生效，每轮都可编辑后重执行</div>
          </div>
        ) : (
          history.map((turn, idx) => {
            const isRunning = runningId === turn.id;
            const live = liveMap[turn.id] || '';
            const draftVal = draftMap[turn.id] ?? turn.userInput;
            return (
              <div key={turn.id} className="card" style={{ padding: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#6366f1', letterSpacing: '0.04em' }}>Q{idx + 1} · {new Date(turn.createdAt).toLocaleTimeString()}</span>
                  <button className="btn btn-sm btn-primary" disabled={!!runningId} onClick={() => handleReExecute(idx)} title="⌘R 重跑本轮">重跑本轮 ↺</button>
                </div>

                <textarea
                  className="textarea"
                  value={draftVal}
                  onChange={(e) => setDraftMap((m) => ({ ...m, [turn.id]: e.target.value }))}
                  rows={3}
                  style={{ minHeight: 72, background: 'white' }}
                  placeholder="编辑问题后点右侧执行，将从该步重调大模型"
                />

                {/* Live for this turn — 思考与正文分开展示，限高 88 自动滚动 */}
                {isRunning && (
                  <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {(thinkingLiveMap[turn.id] || config.modelConfig.thinkingMode) && (
                      <div className="live-card" style={{ marginBottom: 0, borderColor: '#e9d5ff' }}>
                        <div className="live-head" style={{ color: '#7c3aed' }}><span className="live-dot" style={{ background: '#7c3aed' }} /> 思考中 · {thinkingLiveMap[turn.id] ? `${thinkingLiveMap[turn.id].length}字` : '等待思考...'}</div>
                        <pre className="live-text" style={{ maxHeight: 88, overflow: 'auto', background: '#faf5ff' }}>{thinkingLiveMap[turn.id] || (config.modelConfig.thinkingMode ? '正在思考...' : '思考已关闭')}</pre>
                      </div>
                    )}
                    <div className="live-card" style={{ marginBottom: 0 }}>
                      <div className="live-head"><span className="live-dot" /> 正在执行 · {config.modelConfig.model}</div>
                      <pre className="live-text" style={{ maxHeight: 88, overflow: 'auto' }}>{live || '等待输出...'}</pre>
                    </div>
                  </div>
                )}

                {/* Traces — 三字段并列展示，有即显 */}
                {turn.traces.length > 0 && (
                  <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {turn.traces.map((t) => {
                      if (t.type === 'THOUGHT') {
                        if (!t.content?.trim()) return null;
                        return (
                          <div key={t.id} style={{ marginTop: 2 }}>
                            <ThinkingView content={t.content} meta={`Step ${t.index} · ${new Date(t.timestamp).toLocaleTimeString()}${t.latencyMs ? ` · ${t.latencyMs}ms` : ''}`} />
                          </div>
                        );
                      }
                      const b = badgeFor(t.type);
                      return (
                        <div key={t.id} className="step" style={{ boxShadow: 'none' }}>
                          <div className="step-accent" style={{ background: accentFor(t.type) }} />
                          <div className="step-body" style={{ padding: '10px 12px' }}>
                            <div className="step-head">
                              <span className={`step-badge ${b.cls}`}>● {b.label}</span>
                              <span className="step-meta">Step {t.index} · {new Date(t.timestamp).toLocaleTimeString()} {t.latencyMs ? `· ${t.latencyMs}ms` : ''}</span>
                            </div>
                            {t.type === 'TOOL_CALL' && (() => {
                              const a: any = (t as any).toolArgs || {};
                              const rawToolCalls = (t as any).rawToolCalls || [{ id: (t as any).tool_call_id || t.id, type: 'function', function: { name: t.toolName, arguments: JSON.stringify(a) } }];
                              const argPreview = (() => {
                                if (a.todos) return `writetodo([${a.todos.map((x: any) => `${x.status}:${x.content.slice(0, 18)}`).join(', ')}])`;
                                if (a.filePath) return `${t.toolName}("${a.filePath}")`;
                                if (a.command) return `${t.toolName}("${String(a.command).slice(0, 50)}")`;
                                if (a.url) return `${t.toolName}("${a.url}")`;
                                const keys = Object.keys(a);
                                if (keys.length === 1) return `${t.toolName}(${JSON.stringify(a[keys[0]]).slice(0, 80)})`;
                                return `${t.toolName}(${JSON.stringify(a).slice(0, 100)})`;
                              })();
                              return (
                                <div style={{ marginTop: 6, background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, padding: '7px 10px', fontFamily: 'JetBrains Mono', fontSize: 12 }}>
                                  <div style={{ fontWeight: 700, color: '#92400e' }}>{argPreview}</div>
                                  <div style={{ fontSize: 10, color: '#a16207', marginTop: 2 }}>tool_calls: {rawToolCalls.length} 项</div>
                                  <details style={{ marginTop: 6 }} open>
                                    <summary style={{ fontSize: 11, color: '#a16207', cursor: 'pointer' }}>大模型返回的 tool_calls 原始字段</summary>
                                    <pre className="code-block" style={{ background: 'white', color: '#78350f', border: '1px solid #fde68a', marginTop: 6 }}>{JSON.stringify(rawToolCalls, null, 2).slice(0, 3000)}</pre>
                                  </details>
                                  <details style={{ marginTop: 6 }}>
                                    <summary style={{ fontSize: 11, color: '#a16207', cursor: 'pointer' }}>参数/返回详情</summary>
                                    <pre className="code-block" style={{ background: 'white', color: '#78350f', border: '1px solid #fde68a', marginTop: 6 }}>{JSON.stringify({ args: t.toolArgs, result: t.toolResult }, null, 2).slice(0, 3000)}</pre>
                                  </details>
                                </div>
                              );
                            })()}
                            {t.type === 'TOOL_RESULT' && <pre className="code-block">{JSON.stringify(t.toolResult, null, 2)}</pre>}
                            {t.type === 'FINAL_ANSWER' && <pre style={{ marginTop: 6, fontSize: 12.5, lineHeight: 1.6, background: '#f0fdf4', border: '1px solid #a7f3d0', padding: 8, borderRadius: 8, whiteSpace: 'pre-wrap' }}>{t.content}</pre>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}

        {/* 最底部对话输入 — 跟随文档流 */}
        <div className="card" style={{ padding: 12, marginTop: 4 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#475569', letterSpacing: '0.04em', marginBottom: 6 }}>对话</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <textarea
              className="textarea"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="在此输入对话内容…"
              rows={3}
              style={{ minHeight: 84, flex: 1 }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleSend();
              }}
            />
            <button className="btn btn-primary" disabled={!!runningId} onClick={handleSend} style={{ alignSelf: 'flex-end', padding: '10px 18px', whiteSpace: 'nowrap' }} title="⌘+Enter 发送新问">
              {runningId ? '运行中…' : '发送新问 ▶'}
            </button>
          </div>
          <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>⌘+Enter 发送新问 · ⌘R 重跑本轮</div>
        </div>
        {!autoLoop && history.length > 0 && (() => {
          const last = history[history.length - 1];
          const lastTrace = last.traces[last.traces.length - 1];
          const isEnded = lastTrace?.type === 'FINAL_ANSWER' || (!last.traces.some((t) => t.type === 'TOOL_CALL') && last.traces.length > 0);
          if (isEnded) return null;
          const hasPendingTool = last.traces.some((t) => t.type === 'TOOL_CALL');
          if (!hasPendingTool) return null;
          return (
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: 8 }}>
              <button className="btn btn-primary" disabled={!!runningId} onClick={handleContinue} style={{ padding: '8px 20px' }}>
                {runningId ? '执行中…' : '继续执行下一步 ▶'}
              </button>
            </div>
          );
        })()}
        <div style={{ flex: '0 0 30vh', minHeight: 80 }} aria-hidden />
      </div>
    </>
  );
}
