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
  const [runningId, setRunningId] = useState<string | null>(null);
  const [liveMap, setLiveMap] = useState<Record<string, string>>({});
  const [draftMap, setDraftMap] = useState<Record<string, string>>({});
  const turnsRef = useRef<Turn[]>([]);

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

  const buildHistoryMessages = (upToIdx: number) => {
    const msgs: any[] = [];
    for (let i = 0; i < upToIdx; i++) {
      const t = history[i];
      msgs.push({ role: 'user', content: t.userInput });
      const final = t.traces.find((x) => x.type === 'FINAL_ANSWER')?.content;
      const thought = t.traces.find((x) => x.type === 'THOUGHT')?.content;
      if (final || thought) msgs.push({ role: 'assistant', content: final || thought || '' });
      // include tool results as context
      t.traces.filter((x) => x.type === 'TOOL_RESULT').forEach((tr) => {
        msgs.push({ role: 'tool', content: JSON.stringify(tr.toolResult), name: tr.toolName });
      });
    }
    return msgs;
  };

  const runTurn = async (turnId: string, userInput: string, idx: number) => {
    setRunningId(turnId);
    setLiveMap((m) => ({ ...m, [turnId]: '' }));
    // clear traces for this turn
    setHistory((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], traces: [] };
      turnsRef.current = next;
      return next;
    });

    const historyMsgs = buildHistoryMessages(idx);
    let doneTraces: TraceStep[] = [];
    try {
      const res = await fetch('/api/agent/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentConfig: config, userInput, history: historyMsgs }),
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
            setLiveMap((m) => ({ ...m, [turnId]: (m[turnId] || '') + data.delta }));
          } else if (event === 'llm_chunk') {
            setLiveMap((m) => ({ ...m, [turnId]: (m[turnId] || '') + data.delta }));
          } else if (event === 'tool_call') {
            setLiveMap((m) => ({ ...m, [turnId]: (m[turnId] || '') + `\n[调用 ${data.toolName} ${JSON.stringify(data.toolArgs)}]` }));
          } else if (event === 'tool_result') {
            setLiveMap((m) => ({ ...m, [turnId]: (m[turnId] || '') + `\n[结果 ${JSON.stringify(data.result).slice(0, 120)}]` }));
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
      alert(e.message);
    } finally {
      setRunningId(null);
      setLiveMap((m) => {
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
    await runTurn(turn.id, effectiveInput, nextHistory.length - 1);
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
    await runTurn(turn.id, effectiveInput, idx);
  };

  const handleSave = async () => {
    if (!history.length) return alert('无对话可保存为工程');
    const flat = history.flatMap((t) => t.traces);
    const isUpdate = !!(replaySession && replaySession.id);
    const title = isUpdate ? replaySession.title : (prompt('工程名称', history[0]?.userInput.slice(0, 20) || '未命名工程') || history[0]?.userInput.slice(0, 20) || '未命名工程');
    const snapshotWithDefault = { ...config, defaultUserPrompt };
    const url = isUpdate ? `/api/sessions/${replaySession.id}` : '/api/sessions';
    const method = isUpdate ? 'PUT' : 'POST';
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, userInput: history[0].userInput, agentSnapshot: snapshotWithDefault, traces: flat, history }),
    });
    if (res.ok) {
      alert(isUpdate ? '已自动更新工程' : '已保存为 Agent 工程（含默认用户提示词）');
      onSaved();
    }
  };

  const handleNew = () => {
    onNewAll();
    setHistory([]);
    turnsRef.current = [];
    setTraces([]);
    setLiveMap({});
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
          <button className="btn btn-sm" onClick={handleNew} title="重置左侧所有配置与右侧对话">新建工程</button>
          <button className="btn btn-sm btn-primary" disabled={!history.length} onClick={handleSave} style={{ opacity: history.length ? 1 : 0.5 }}>保存为工程</button>
          {replaySession && <button className="btn btn-sm btn-ghost" onClick={onClearReplay}>退出</button>}
        </div>
      </div>

      {/* 顶部默认用户提示词 */}
      <div style={{ padding: '12px 20px', background: 'white', borderBottom: '1px solid #e2e8f0' }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: '#475569', letterSpacing: '0.04em', marginBottom: 6 }}>默认用户提示词 <span style={{ fontWeight: 400, color: '#94a3b8' }}>（如 sol / name 等，会自动拼接到每轮问题前）</span></div>
        <textarea
          className="textarea"
          value={defaultUserPrompt}
          onChange={(e) => setDefaultUserPrompt(e.target.value)}
          placeholder="sol: xxx\nname: 张三\nrole: ..."
          rows={3}
          style={{ minHeight: 84 }}
        />
      </div>

      {replaySession && isReplayMode && (
        <div style={{ margin: '12px 20px 0', background: '#eef2ff', border: '1px solid #c7d2fe', color: '#4338ca', padding: '9px 12px', borderRadius: 10, fontSize: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
          <span>◐</span> 已加载 Agent 工程 <b>{replaySession.title}</b> — {new Date(replaySession.createdAt).toLocaleString()}
        </div>
      )}

      <div className="timeline-wrap" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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
                  <button className="btn btn-sm btn-primary" disabled={!!runningId} onClick={() => handleReExecute(idx)}>执行 ▶</button>
                </div>

                <textarea
                  className="textarea"
                  value={draftVal}
                  onChange={(e) => setDraftMap((m) => ({ ...m, [turn.id]: e.target.value }))}
                  rows={3}
                  style={{ minHeight: 72, background: 'white' }}
                  placeholder="编辑问题后点右侧执行，将从该步重调大模型"
                />

                {/* Live for this turn — 限高避免抖动 */}
                {isRunning && (
                  <div className="live-card" style={{ marginTop: 10, marginBottom: 0 }}>
                    <div className="live-head"><span className="live-dot" /> 正在执行 · {config.modelConfig.model}</div>
                    <pre className="live-text" style={{ maxHeight: 88, overflow: 'auto' }}>{live || '等待输出...'}</pre>
                  </div>
                )}

                {/* Traces for this turn */}
                {turn.traces.length > 0 && (
                  <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {turn.traces.map((t) => {
                      if (t.type === 'THOUGHT') {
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
                            {t.type === 'TOOL_CALL' && (
                              <div style={{ marginTop: 6 }}>
                                <div style={{ fontSize: 11, fontWeight: 700 }}><span style={{ background: '#0f172a', color: '#fff', padding: '2px 6px', borderRadius: 6, fontFamily: 'JetBrains Mono', fontSize: 11 }}>{t.toolName}</span> 参数</div>
                                <pre className="code-block" style={{ background: '#fff', color: '#0f172a', border: '1px solid #e2e8f0' }}>{JSON.stringify(t.toolArgs, null, 2)}</pre>
                                <div style={{ fontSize: 11, fontWeight: 600, color: '#475569', marginTop: 6 }}>返回</div>
                                <pre className="code-block">{JSON.stringify(t.toolResult, null, 2)?.slice(0, 2000)}</pre>
                              </div>
                            )}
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
            <button className="btn btn-primary" disabled={!!runningId} onClick={handleSend} style={{ alignSelf: 'flex-end', padding: '10px 18px', whiteSpace: 'nowrap' }}>
              {runningId ? '运行中…' : '发送 ▶'}
            </button>
          </div>
          <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>⌘+Enter 快捷发送</div>
        </div>
        <div style={{ height: 80 }} aria-hidden />
      </div>
    </>
  );
}
