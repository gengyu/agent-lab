import { useEffect, useRef, useState } from 'react';
import type { AgentConfig, TraceStep } from '@agent-harness/shared';

type Turn = {
  id: string;
  idx?: number;
  userInput: string;
  traces: TraceStep[];
  createdAt: string;
  superseded?: boolean;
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
  if (type === 'PLAN') return { label: 'Plan', cls: 'badge-plan' };
  if (type === 'RETRY') return { label: 'Retry', cls: 'badge-retry' };
  return { label: type, cls: 'badge-thought' };
}
function accentFor(type: string) {
  if (type === 'THOUGHT') return '#8b5cf6';
  if (type === 'TOOL_CALL') return '#f59e0b';
  if (type === 'TOOL_RESULT') return '#06b6d4';
  if (type === 'FINAL_ANSWER') return '#10b981';
  if (type === 'PLAN') return '#6366f1';
  if (type === 'RETRY') return '#ef4444';
  return '#e2e8f0';
}

/** 时序节点样式：条带与弹窗共用 */
function flowNodeOf(t: TraceStep) {
  if (t.type === 'THOUGHT') {
    return t.meta?.kind === 'thinking'
      ? { short: '思', label: `思考·S${t.index}`, color: '#7c3aed', bg: '#f5f3ff', bd: '#ddd6fe' }
      : { short: '想', label: `想法·S${t.index}`, color: '#6d28d9', bg: '#faf5ff', bd: '#e9d5ff' };
  }
  if (t.type === 'TOOL_CALL') return { short: '调', label: `${(t.toolName || '工具').slice(0, 12)}·S${t.index}`, color: '#92400e', bg: '#fffbeb', bd: '#fde68a' };
  if (t.type === 'TOOL_RESULT') return { short: '果', label: `结果·S${t.index}`, color: '#0891b2', bg: '#ecfeff', bd: '#a5f3fc' };
  return { short: '答', label: `答复·S${t.index}`, color: '#059669', bg: '#ecfdf5', bd: '#a7f3d0' };
}

function argPreviewOf(t: any): string {
  const a: any = t.toolArgs || {};
  if (a.todos) return `writetodo([${a.todos.map((x: any) => `${x.status}:${x.content.slice(0, 18)}`).join(', ')}])`;
  if (a.filePath) return `${t.toolName}("${a.filePath}")`;
  if (a.command) return `${t.toolName}("${String(a.command).slice(0, 50)}")`;
  if (a.url) return `${t.toolName}("${a.url}")`;
  const keys = Object.keys(a);
  if (keys.length === 1) return `${t.toolName}(${JSON.stringify(a[keys[0]]).slice(0, 80)})`;
  return `${t.toolName}(${JSON.stringify(a).slice(0, 100)})`;
}

/** 本轮时序条：compact 时为顶栏单行版 */
function TurnFlow({ traces, onPick, compact }: { traces: TraceStep[]; onPick: (traceId: string) => void; compact?: boolean }) {
  const ordered = traces
    .filter((t) => t.type !== 'THOUGHT' || t.content?.trim())
    .sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  if (!ordered.length) return null;
  const nodes = (
    <>
      <span style={{ background: '#eef2ff', border: '1px solid #c7d2fe', color: '#4338ca', borderRadius: 999, padding: '2px 8px', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap', flexShrink: 0 }}>问</span>
      {ordered.map((t) => {
        const n = flowNodeOf(t);
        return (
          <span key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            <span style={{ color: '#cbd5e1', fontSize: 11 }}>→</span>
            <button
              onClick={() => onPick(t.id)}
              title={`${n.label} · ${new Date(t.timestamp).toLocaleTimeString()}`}
              style={{ background: n.bg, border: `1px solid ${n.bd}`, color: n.color, borderRadius: 999, padding: '2px 8px', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap', cursor: 'pointer' }}
            >
              {n.short}·S{t.index}
            </button>
          </span>
        );
      })}
    </>
  );
  if (compact) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, overflowX: 'auto', paddingBottom: 2, scrollbarWidth: 'none' }}>
        {nodes}
      </div>
    );
  }
  return (
    <div style={{ marginTop: 10, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 10px' }}>
      <div style={{ fontSize: 10, fontWeight: 700, color: '#94a3b8', letterSpacing: '0.06em', marginBottom: 6 }}>时序 · 点击节点查看图解</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, overflowX: 'auto', paddingBottom: 2 }}>
        {nodes}
      </div>
    </div>
  );
}

/** 序列图（SVG）：参与者生命线 + 按 seq 的消息箭头 */
function SequenceSvg({ userInput, ordered, selId, onSelect }: {
  userInput: string;
  ordered: TraceStep[];
  selId: string;
  onSelect: (traceId: string) => void;
}) {
  const tools = [...new Set(ordered.filter((t) => t.toolName).map((t) => t.toolName as string))];
  const parts = ['用户', '大模型', ...tools];
  const COL = 118, ROW = 40, TOP = 66, LEFT = 32;
  const X = (i: number) => LEFT + i * COL;
  const W = LEFT * 2 + (parts.length - 1) * COL + 20;
  type Msg = { from: number; to: number; label: string; sub?: string; tid?: string; color: string; self?: boolean };
  const msgs: Msg[] = [{ from: 0, to: 1, label: (userInput || '问题').slice(0, 22), color: '#4338ca' }];
  for (const t of ordered) {
    const n = flowNodeOf(t);
    if (t.type === 'THOUGHT') msgs.push({ from: 1, to: 1, self: true, label: n.short === '思' ? '思考' : '想法', sub: (t.content || '').slice(0, 18), tid: t.id, color: n.color });
    else if (t.type === 'FINAL_ANSWER') msgs.push({ from: 1, to: 0, label: '答复', sub: (t.content || '').slice(0, 22), tid: t.id, color: n.color });
    else if (t.type === 'TOOL_CALL') msgs.push({ from: 1, to: 2 + tools.indexOf(t.toolName || ''), label: `${t.toolName}`, sub: argPreviewOf(t).slice(0, 26), tid: t.id, color: n.color });
    else if (t.type === 'TOOL_RESULT') msgs.push({ from: 2 + tools.indexOf(t.toolName || ''), to: 1, label: '返回', sub: `${JSON.stringify(t.toolResult ?? null).length}字符`, tid: t.id, color: n.color });
  }
  const H = TOP + msgs.length * ROW + 26;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, minWidth: 0 }}>
      <div style={{ padding: '8px 12px', borderBottom: '1px solid #e2e8f0', flexShrink: 0 }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: '#64748b' }}>序列图 · {msgs.length} 条消息</span>
      </div>
      <div style={{ overflow: 'auto', flex: 1, minWidth: 0, minHeight: 0, background: '#fff' }}>
        <svg xmlns="http://www.w3.org/2000/svg" width={W} height={H} style={{ display: 'block' }}>
          <defs>
            <marker id="seq-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
              <path d="M0,0 L8,4 L0,8" fill="none" stroke="#64748b" strokeWidth="1.5" />
            </marker>
          </defs>
          {parts.map((p, i) => (
            <g key={p}>
              <rect x={X(i) - 44} y={8} width={88} height={26} rx={8} fill="#f8fafc" stroke="#cbd5e1" />
              <text x={X(i)} y={26} textAnchor="middle" fontSize={12} fontWeight={700} fill="#334155">{p.length > 7 ? `${p.slice(0, 7)}…` : p}</text>
              <line x1={X(i)} y1={40} x2={X(i)} y2={H - 10} stroke="#cbd5e1" strokeDasharray="5 4" />
            </g>
          ))}
          {msgs.map((m, i) => {
            const y = TOP + i * ROW;
            const active = m.tid != null && m.tid === selId;
            const x1 = X(m.from), x2 = X(m.to);
            return (
              <g key={i} onClick={() => m.tid && onSelect(m.tid)} style={{ cursor: m.tid ? 'pointer' : 'default' }}>
                {/* 整行透明点击区：箭头太细不好点 */}
                <rect x={8} y={y - 18} width={W - 16} height={ROW - 2} fill="transparent" />
                {active && <rect x={10} y={y - 16} width={W - 20} height={ROW - 4} rx={6} fill="#eef2ff" opacity={0.7} />}
                {m.self ? (
                  <g>
                    <rect x={x1} y={y - 9} width={44} height={18} rx={9} fill="none" stroke={m.color} strokeWidth={1.5} />
                    <text x={x1 + 52} y={y - 8} fontSize={11} fill={m.color} fontWeight={700}>{m.label}</text>
                    <text x={x1 + 52} y={y + 6} fontSize={10} fill="#94a3b8">{m.sub}</text>
                  </g>
                ) : (
                  <g>
                    <text x={Math.min(x1, x2) + 6} y={y - 6} fontSize={11} fill={m.color} fontWeight={700}>
                      {m.label.length > 26 ? `${m.label.slice(0, 26)}…` : m.label}
                    </text>
                    {m.sub && <text x={Math.min(x1, x2) + 6} y={y + 20} fontSize={10} fill="#94a3b8">{m.sub.length > 30 ? `${m.sub.slice(0, 30)}…` : m.sub}</text>}
                    <line x1={x1} y1={y + 8} x2={x2} y2={y + 8} stroke={m.color} strokeWidth={1.5} markerEnd="url(#seq-arrow)" />
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

/** 时序图解弹窗：左序列图，右节点详情 */
function TraceModal({ turn, turnNo, traces, selId, onSelect, onClose }: {
  turn: { id: string; userInput: string };
  turnNo: number | string;
  traces: TraceStep[];
  selId: string;
  onSelect: (traceId: string) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  const ordered = [...traces].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const sel = ordered.find((t) => t.id === selId) || ordered[0];
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const handleSelect = (tid: string) => {
    if (rightCollapsed) setRightCollapsed(false);
    onSelect(tid);
  };
  // 中间分隔条拖拽调宽
  const [leftW, setLeftW] = useState(480);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ startX: number; startW: number } | null>(null);
  const onDragStart = (e: React.MouseEvent) => {
    e.preventDefault();
    dragRef.current = { startX: e.clientX, startW: leftW };
    setDragging(true);
    const move = (ev: MouseEvent) => {
      if (!dragRef.current) return;
      setLeftW(Math.min(700, Math.max(260, dragRef.current.startW + ev.clientX - dragRef.current.startX)));
    };
    const up = () => {
      dragRef.current = null;
      setDragging(false);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', display: 'grid', placeItems: 'center', zIndex: 60, padding: 20 }}>
      <div onClick={(e) => e.stopPropagation()} className="card" style={{ width: 920, maxWidth: '96vw', maxHeight: '88vh', display: 'flex', flexDirection: 'column', padding: 0, overflow: 'hidden' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderBottom: '1px solid #e2e8f0' }}>
          <span style={{ fontSize: 13, fontWeight: 800 }}>时序图 · Q{turnNo}</span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button className="btn btn-sm btn-ghost" title={rightCollapsed ? '展开右侧详情' : '收起右侧详情'} onClick={() => setRightCollapsed((v) => !v)}>{rightCollapsed ? '‹ 展开详情' : '收起 ›'}</button>
            <button className="btn btn-sm btn-ghost" onClick={onClose}>✕</button>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: rightCollapsed ? '1fr' : 'minmax(340px, 1.3fr) 1fr', minHeight: 0, minWidth: 0, flex: 1 }}>
          {/* 左：序列图 */}
          <div style={{ borderRight: rightCollapsed ? 'none' : '1px solid #e2e8f0', minHeight: 0, minWidth: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', background: '#f8fafc', position: 'relative' }}>
            <SequenceSvg
              userInput={turn.userInput}
              ordered={ordered}
              selId={sel?.id || ''}
              onSelect={handleSelect}
            />
            {/* 边缘点击也可收起/展开右侧 */}
            <button onClick={() => setRightCollapsed((v) => !v)} title={rightCollapsed ? '展开详情' : '收起详情'} style={{ position: 'absolute', top: '50%', right: 6, transform: 'translateY(-50%)', width: 20, height: 48, borderRadius: 10, border: '1px solid #cbd5e1', background: '#fff', color: '#64748b', cursor: 'pointer', display: 'grid', placeItems: 'center', fontSize: 11, boxShadow: '0 1px 6px rgba(0,0,0,0.08)', zIndex: 1 }}>{rightCollapsed ? '‹' : '›'}</button>
          </div>
          {/* 右：节点详情 — 点击标题栏也可收起 */}
          <div style={{ overflow: 'auto', padding: 16, display: rightCollapsed ? 'none' : 'block' }}>
            <div onClick={() => setRightCollapsed(true)} title="点击收起" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '-4px -4px 8px', padding: '2px 4px', cursor: 'pointer', borderRadius: 6 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#94a3b8' }}>节点详情 · 点击收起</span>
              <span style={{ fontSize: 11, color: '#94a3b8' }}>›</span>
            </div>
            {!sel && <div style={{ fontSize: 12, color: '#94a3b8' }}>暂无节点</div>}
            {sel && (() => {
              const n = flowNodeOf(sel);
              return (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                    <span style={{ background: n.bg, border: `1px solid ${n.bd}`, color: n.color, borderRadius: 999, padding: '2px 10px', fontSize: 12, fontWeight: 800 }}>{n.label}</span>
                    <span style={{ fontSize: 11, color: '#94a3b8' }}>{new Date(sel.timestamp).toLocaleString()}</span>
                  </div>
                  {(sel.type === 'THOUGHT' || sel.type === 'FINAL_ANSWER') && (
                    <pre style={{ margin: 0, fontSize: 12.5, lineHeight: 1.7, whiteSpace: 'pre-wrap', wordBreak: 'break-word', background: n.bg, border: `1px solid ${n.bd}`, borderRadius: 8, padding: 10 }}>{sel.content}</pre>
                  )}
                  {sel.type === 'TOOL_CALL' && (
                    <div>
                      <div style={{ fontFamily: 'JetBrains Mono', fontSize: 12, fontWeight: 700, color: '#92400e', marginBottom: 8 }}>{argPreviewOf(sel)}</div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', marginBottom: 4 }}>参数</div>
                      <pre className="code-block" style={{ background: '#fff', color: '#0f172a', border: '1px solid #e2e8f0' }}>{JSON.stringify(sel.toolArgs ?? {}, null, 2).slice(0, 3000)}</pre>
                      {sel.rawToolCalls && (
                        <div style={{ marginTop: 8 }}>
                          <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', marginBottom: 4 }}>原始 tool_calls</div>
                          <pre className="code-block" style={{ background: '#fff', color: '#0f172a', border: '1px solid #e2e8f0' }}>{JSON.stringify(sel.rawToolCalls, null, 2).slice(0, 3000)}</pre>
                        </div>
                      )}
                    </div>
                  )}
                  {sel.type === 'TOOL_RESULT' && (
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', marginBottom: 4 }}>工具返回（{JSON.stringify(sel.toolResult ?? null).length} 字符）</div>
                      <pre className="code-block" style={{ background: '#fff', color: '#0f172a', border: '1px solid #e2e8f0' }}>{JSON.stringify(sel.toolResult ?? null, null, 2).slice(0, 5000)}</pre>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      </div>
    </div>
  );
}

function ThinkingView({ content, meta }: { content: string; meta?: string }) {  const [open, setOpen] = useState(false);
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
  const [autoLoop, setAutoLoop] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [liveMap, setLiveMap] = useState<Record<string, string>>({});
  const [thinkingLiveMap, setThinkingLiveMap] = useState<Record<string, string>>({});
  const [draftMap, setDraftMap] = useState<Record<string, string>>({});
  const [pendingCalls, setPendingCalls] = useState<{ calls: any[]; index: number } | null>(null);
  const [convId, setConvId] = useState<string | null>(null);
  const [flowSel, setFlowSel] = useState<{ turnId: string; traceId: string } | null>(null);
  // 旧线（被重跑替代的轮）：主时间线只看主线，旧线经分支选择器只读查看
  const [oldLines, setOldLines] = useState<Turn[]>([]);
  // 重放：纯展示已记录轨迹，不调模型、不改数据
  const [replay, setReplay] = useState<{ turnId: string; idx: number; playing: boolean; speed: number } | null>(null);
  useEffect(() => {
    if (!replay?.playing) return;
    const turn = turnsRef.current.find((t) => t.id === replay.turnId);
    const total = turn?.traces.length ?? 0;
    if (replay.idx >= total - 1) {
      setReplay((r) => (r ? { ...r, playing: false } : r));
      return;
    }
    const timer = setTimeout(() => setReplay((r) => (r ? { ...r, idx: r.idx + 1 } : r)), replay.speed);
    return () => clearTimeout(timer);
  }, [replay, history]);
  const turnsRef = useRef<Turn[]>([]);
  const convIdRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const pausedRef = useRef(false);
  useEffect(() => { convIdRef.current = convId; }, [convId]);

  // call 的稳定 id：新数据 toolCallId，旧内存数据 tool_call_id，再旧回退 trace id
  const callIdOf = (t: any) => t.toolCallId ?? t.tool_call_id ?? t.id;
  /** 从轨迹推导挂起的 tool call（已申报未执行）——刷新/回放后也能恢复手动续跑 */
  const derivePending = (ts: any[]): { calls: any[]; index: number } | null => {
    const resultIds = new Set(ts.filter((t) => t.type === 'TOOL_RESULT').map(callIdOf));
    const calls = ts
      .filter((t) => t.type === 'TOOL_CALL' && t.meta?.declared && t.toolCallId && !resultIds.has(t.toolCallId))
      .map((t) => ({ id: t.toolCallId, name: t.toolName, args: t.toolArgs ?? {} }));
    if (!calls.length) return null;
    const declared = ts.find((t) => t.type === 'TOOL_CALL' && t.meta?.declared);
    return { calls, index: declared?.index ?? 1 };
  };

  // when replaySession changes, load its history or flat traces
  useEffect(() => {
    if (!replaySession) return;
    const isConv = !!((replaySession as any).turns || (replaySession as any)._isConv);
    setConvId(isConv ? replaySession.id : null);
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
    } else if (Array.isArray((replaySession as any).turns)) {
      const all = (replaySession as any).turns as Turn[];
      turns = all.filter((t) => !t.superseded);
      setOldLines(all.filter((t) => t.superseded));
    }
    setHistory(turns);
    turnsRef.current = turns;
    const flat = turns.flatMap((t) => t.traces);
    setTraces(flat);
    // 回放载入：从轨迹恢复挂起调用（刷新不再丢手动进度）
    setPendingCalls(derivePending(flat));
  }, [replaySession]);

  /** 忠实重建发给模型的 history：按 step 分组（seq 排序），每步一条 assistant + 其 tool 消息；
   *  已申报未执行的 call 不进 messages（provider 要求 assistant 的每个 tool_call 都有 tool 应答） */
  const buildHistoryMessages = (upToIdx: number, includeCurrent = false) => {
    const msgs: any[] = [];
    const upto = includeCurrent ? upToIdx + 1 : upToIdx;
    for (let i = 0; i < upto; i++) {
      const t = turnsRef.current[i] || history[i];
      if (!t) continue;
      msgs.push({ role: 'user', content: t.userInput });
      // 按 step 分组，组内按 seq 稳定排序
      const steps = new Map<number, any[]>();
      for (const tr of t.traces) {
        if (!steps.has(tr.index)) steps.set(tr.index, []);
        steps.get(tr.index)!.push(tr);
      }
      const sortedSteps = [...steps.entries()].sort((a, b) => a[0] - b[0]).map(([, arr]) =>
        [...arr].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)),
      );
      for (const arr of sortedSteps) {
        const resultIds = new Set(arr.filter((x) => x.type === 'TOOL_RESULT').map(callIdOf));
        const calls = arr.filter((x) => {
          if (x.type !== 'TOOL_CALL') return false;
          if (x.meta?.declared) return !!(x.toolCallId && resultIds.has(x.toolCallId));
          return true; // 自动执行 / 旧数据：TOOL_CALL 必有结果
        });
        const results = arr.filter((x) => x.type === 'TOOL_RESULT');
        const content = arr.find((x) => x.type === 'FINAL_ANSWER')?.content
          ?? (arr.find((x) => x.type === 'THOUGHT' && (x as any).meta?.kind === 'compaction') as any)?.content;
        if (calls.length) {
          msgs.push({
            role: 'assistant',
            content: content || `Calling ${calls.map((c: any) => c.toolName).join(', ')}`,
            tool_calls: calls.map((tc: any) => ({
              id: callIdOf(tc),
              type: 'function',
              function: { name: tc.toolName, arguments: JSON.stringify(tc.toolArgs ?? {}) },
            })),
          });
          const hasRealIds = calls.every((c: any) => c.toolCallId || c.tool_call_id);
          if (hasRealIds) {
            for (const r of results) msgs.push({ role: 'tool', content: JSON.stringify(r.toolResult), tool_call_id: callIdOf(r), name: r.toolName });
          } else {
            // 旧数据无 call id：步内按位置配对，保证 assistant/tool 消息成对
            results.forEach((r: any, j: number) => {
              const c = calls[j];
              msgs.push({ role: 'tool', content: JSON.stringify(r.toolResult), tool_call_id: c ? callIdOf(c) : callIdOf(r), name: r.toolName });
            });
          }
        } else if (content) {
          msgs.push({ role: 'assistant', content });
        }
      }
    }
    return msgs;
  };

  const stickRef = useRef(true);
  const rafRef = useRef(0);
  // 自动滚动：只在用户贴底时跟随，rAF 节流，避免每 token 强制 scrollTop 造成闪烁
  useEffect(() => {
    const el = timelineRef.current;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight > 200) {
      stickRef.current = false;
      return;
    }
    stickRef.current = true;
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      const n = timelineRef.current;
      if (n && stickRef.current) n.scrollTop = n.scrollHeight;
    });
  }, [liveMap, thinkingLiveMap, history]);
  useEffect(() => () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
  }, []);

  const runTurn = async (turnId: string, userInput: string, idx: number, opts?: { singleStep?: boolean; isContinue?: boolean; pending?: { calls: any[]; index: number } }) => {
    const abort = new AbortController();
    abortRef.current = abort;
    pausedRef.current = false;
    setRunningId(turnId);
    setReplay(null); // 一跑就退出重放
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
    // 默认提示词去重：全文只发一次（历史里没有才发全文），之后只带一行引用——刷新/改文案后自愈重发全文
    const fullPrompt = defaultUserPrompt.trim();
    let effectiveInput = userInput;
    if (fullPrompt) {
      const seen = historyMsgs.some((m: any) => typeof m.content === 'string' && m.content.includes(fullPrompt.slice(0, 80)));
      effectiveInput = seen
        ? `【任务上下文见上文：${fullPrompt.split('\n')[0].slice(0, 60)}】\n\n用户问题：${userInput}`
        : `${fullPrompt}\n\n用户问题：${userInput}`;
    }
    let doneTraces: TraceStep[] = isContinue ? (turnsRef.current[idx]?.traces || []) : opts?.singleStep ? (turnsRef.current[idx]?.traces || []) : [];
    let sawPending = false;
    try {
      const res = await fetch('/api/agent/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentConfig: { ...config, loopConfig: { ...config.loopConfig, maxSteps: opts?.singleStep ? 1 : config.loopConfig.maxSteps } }, userInput: effectiveInput, history: historyMsgs, manualTools: !autoLoop, pendingToolCalls: opts?.pending?.calls, traceIndex: opts?.pending?.index, conversationId: convIdRef.current ?? undefined, turnId, appendMode: !!opts?.isContinue, planJson: turnsRef.current[idx]?.traces?.find((t: any) => t.type === 'PLAN')?.meta?.planJson, skillsDeclared: (turnsRef.current[idx]?.traces || []).filter((t: any) => t.type === 'THOUGHT' && t.meta?.kind === 'skill').map((t: any) => t.meta?.skill) }),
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
          } else if (event === 'pending') {
            sawPending = true;
            setPendingCalls({ calls: data.calls || [], index: data.index ?? 1 });
            setLiveMap((m) => ({ ...m, [turnId]: (m[turnId] || '') + `\n⏸ 待执行 ${(data.calls || []).length} 个 tool call` }));
          } else if (event === 'forked') {
            // 重跑 fork：旧 turn 行已标 superseded，后续轨迹落新行——前端换 key 跟上
            setHistory((prev) => {
              const next = [...prev];
              if (next[idx] && next[idx].id === data.oldTurnId) next[idx] = { ...next[idx], id: data.newTurnId };
              turnsRef.current = next;
              return next;
            });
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
            // 后端 data.traces 只有本请求的增量，必须与已累积的按 id 合并，否则续跑会丢掉前几轮记录
            const merged = [...doneTraces];
            for (const t of data.traces || []) {
              if (!merged.some((m: any) => m.id === t.id)) merged.push(t);
            }
            const finalTraces = merged.length ? merged : doneTraces;
            setHistory((prev) => {
              const next = [...prev];
              next[idx] = { ...next[idx], traces: finalTraces.length ? finalTraces : doneTraces };
              turnsRef.current = next;
              setTraces(next.flatMap((t) => t.traces));
              return next;
            });
            // 默认自动保存：轨迹运行期已落库，这里同步快照 + 全量 history（会话/工程双写，刷新不回退）
            const toSaveHistory = turnsRef.current;
            if (convIdRef.current) {
              fetch(`/api/conversations/${convIdRef.current}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ defaultUserPrompt, agentSnapshot: { ...config, defaultUserPrompt }, turns: toSaveHistory, history: toSaveHistory }),
              }).catch(() => {});
            } else if ((replaySession as any)?.id) {
              fetch(`/api/sessions/${(replaySession as any).id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ agentSnapshot: { ...config, defaultUserPrompt }, history: toSaveHistory, traces: toSaveHistory.flatMap((t: any) => t.traces) }),
              }).catch(() => {});
            }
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
      if (!sawPending) setPendingCalls(null);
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

  const ensureConversation = async (): Promise<string | null> => {
    let cid = convIdRef.current;
    if (cid) return cid;
    // 首发送即建工程：durable run log 从第一轮就存在，刷新可通过 ?project= 恢复
    const r = await fetch('/api/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: input.trim().slice(0, 20) || '未命名工程', agentSnapshot: { ...config, defaultUserPrompt }, turns: [] }),
    });
    if (!r.ok) return null;
    const c = await r.json();
    cid = c.id;
    setConvId(cid);
    convIdRef.current = cid;
    return cid;
  };

  const handleSend = async () => {
    if (!input.trim() || runningId) return;
    const cid = await ensureConversation();
    if (cid) {
      const url = new URL(window.location.href);
      url.searchParams.set('project', cid);
      window.history.replaceState(null, '', url.toString());
    }
    const turn: Turn = { id: `turn_${Date.now()}`, userInput: input.trim(), traces: [], createdAt: new Date().toISOString() };
    const nextHistory = [...history, turn];
    setHistory(nextHistory);
    turnsRef.current = nextHistory;
    setInput('');
    setPendingCalls(null);
    if (replaySession) onClearReplay();
    await runTurn(turn.id, input.trim(), nextHistory.length - 1, { singleStep: !autoLoop });
  };

  const handleReExecute = async (idx: number) => {
    if (runningId) return;
    const turn = history[idx];
    const draftVal = draftMap[turn.id];
    const rawInput = (draftVal !== undefined ? draftVal : turn.userInput).trim();
    if (!rawInput) return alert('输入不能为空');
    // 重跑即作废后续，仅保留最新主线（不保留分支）
    const truncated = history.slice(0, idx + 1).map((t, i) => (i === idx ? { ...t, userInput: rawInput, traces: [] } : t));
    setHistory(truncated);
    turnsRef.current = truncated;
    setTraces(truncated.flatMap((t) => t.traces));
    // 清掉被截断的旧分支，避免“乱七八糟”堆积
    setOldLines((prev) => prev.filter((o) => (o.idx ?? -1) <= idx && o.id !== turn.id));
    setPendingCalls(null);
    await runTurn(turn.id, rawInput, idx, { singleStep: !autoLoop });
  };

  const handleContinue = async () => {
    if (!history.length || runningId) return;
    const idx = history.length - 1;
    const turn = history[idx];
    // 手动续跑不发占位用户消息，直接沿用该轮已有 history 续下一 Loop；
    // 有挂起 tool call 则优先续跑它（一次执行一个）
    await runTurn(turn.id, turn.userInput, idx, { singleStep: true, isContinue: true, pending: pendingCalls && pendingCalls.calls.length ? pendingCalls : undefined });
  };

  const handleExecuteOne = async (callId: string) => {
    if (!history.length || runningId || !pendingCalls?.calls.length) return;
    const idx = history.length - 1;
    const turn = history[idx];
    // 点哪个先执行哪个：把该 call 排到队首，其余保序
    const calls = [...pendingCalls.calls];
    const i = calls.findIndex((c: any) => c.id === callId);
    const ordered = i > 0 ? [calls[i], ...calls.slice(0, i), ...calls.slice(i + 1)] : calls;
    await runTurn(turn.id, turn.userInput, idx, { singleStep: true, isContinue: true, pending: { calls: ordered, index: pendingCalls.index } });
  };

  const handlePause = () => {
    pausedRef.current = true;
    abortRef.current?.abort();
    setRunningId(null);
  };

  return (
    <>
      <div className="right-header">
        <div>
          <div className="right-title">对话演练 {runningId && <span className="badge badge-live">RUNNING</span>}{replaySession && <span className="badge" title={`${replaySession.title} — ${new Date(replaySession.createdAt).toLocaleString()}`} style={{ background: '#eef2ff', color: '#4338ca', marginLeft: 6, maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'inline-block', verticalAlign: 'bottom' }}>◐ {replaySession.title}</span>}</div>
        </div>
        {/* 顶栏时序条：最后一轮，点击节点弹图解 */}
        {history.length > 0 && history[history.length - 1].traces.length > 0 && (
          <div style={{ flex: 1, minWidth: 0, margin: '0 10px', overflow: 'hidden' }}>
            <TurnFlow
              compact
              traces={history[history.length - 1].traces}
              onPick={(tid) => setFlowSel({ turnId: history[history.length - 1].id, traceId: tid })}
            />
          </div>
        )}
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
        </div>
      </div>

      {/* 顶部默认用户提示词 — 常驻展开 */}
      <div className="card" style={{ padding: '12px 16px', flexShrink: 0 }}>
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

      <div  ref={timelineRef} className="timeline-wrap" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {history.length === 0 && !runningId ? (
          <div className="empty-state">
            <div className="empty-icon">✧</div>
            <div style={{ fontSize: 13, fontWeight: 600, color: '#334155' }}>暂无对话</div>
            <div style={{ fontSize: 12, marginTop: 4 }}>在底部输入问题，左侧工具/模型下拉即时生效，每轮都可编辑后重执行</div>
          </div>
        ) : (
          history.map((turn, idx) => {
            const isRunning = runningId === turn.id;
            const draftVal = draftMap[turn.id] ?? turn.userInput;
            const live = liveMap[turn.id] || '';
            const isReplaying = replay?.turnId === turn.id;
            const shownTraces = isReplaying ? turn.traces.slice(0, replay.idx + 1) : turn.traces;
            const turnIdx = turn.idx ?? idx;
            const oldForIdx = oldLines.filter((o) => (o.idx ?? -1) === turnIdx && o.id !== turn.id);
            const stepReplay = (d: number) =>
              setReplay((r) => (r ? { ...r, playing: false, idx: Math.min(Math.max(0, r.idx + d), turn.traces.length - 1) } : r));
            return (
              <div key={turn.id} className="card" style={{ padding: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#6366f1', letterSpacing: '0.04em' }}>Q{idx + 1} · {new Date(turn.createdAt).toLocaleTimeString()}</span>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    {oldForIdx.length > 0 && (
                      <select
                        value=""
                        onChange={(e) => {
                          const oid = e.target.value;
                          if (oid) {
                            const ot = oldLines.find((o) => o.id === oid);
                            if (ot) setFlowSel({ turnId: ot.id, traceId: ot.traces[0]?.id || '' });
                          }
                          e.target.value = '';
                        }}
                        title="查看被重跑替代的旧线（只读）"
                        style={{ fontSize: 11, border: '1px solid #e2e8f0', borderRadius: 8, padding: '4px 6px', color: '#64748b', background: '#f8fafc', maxWidth: 110 }}
                      >
                        <option value="">◂ 旧线({oldForIdx.length})</option>
                        {oldForIdx.map((o) => (
                          <option key={o.id} value={o.id}>{new Date(o.createdAt).toLocaleTimeString()} · {o.traces.length}条</option>
                        ))}
                      </select>
                    )}
                    {turn.traces.length > 0 && !isReplaying && (
                      <button className="btn btn-sm" disabled={!!runningId} onClick={() => setReplay({ turnId: turn.id, idx: 0, playing: true, speed: 1500 })} title="不调模型，逐步回放已记录轨迹">重放 ▶</button>
                    )}
                    <button className="btn btn-sm btn-primary" disabled={!!runningId} onClick={() => handleReExecute(idx)} title="⌘R 重跑本轮">重跑本轮 ↺</button>
                  </div>
                </div>

                {isReplaying && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '6px 10px' }}>
                    <button className="btn btn-sm btn-primary" onClick={() => setReplay((r) => (r ? { ...r, playing: !r.playing } : r))}>{replay.playing ? '⏸' : '▶'}</button>
                    <button className="btn btn-sm" onClick={() => stepReplay(-1)}>◀</button>
                    <span style={{ fontSize: 11, fontWeight: 700, color: '#475569', fontFamily: 'JetBrains Mono' }}>{replay.idx + 1}/{turn.traces.length}</span>
                    <button className="btn btn-sm" onClick={() => stepReplay(1)}>▶</button>
                    {[
                      { label: '慢', ms: 2500 },
                      { label: '中', ms: 1500 },
                      { label: '快', ms: 700 },
                    ].map((s) => (
                      <button
                        key={s.label}
                        className="btn btn-sm"
                        onClick={() => setReplay((r) => (r ? { ...r, speed: s.ms, playing: true } : r))}
                        style={replay.speed === s.ms ? { borderColor: '#6366f1', color: '#6366f1' } : undefined}
                      >
                        {s.label}
                      </button>
                    ))}
                    <button className="btn btn-sm btn-ghost" style={{ marginLeft: 'auto' }} onClick={() => setReplay(null)}>✕ 退出重放</button>
                  </div>
                )}

                <textarea
                  className="textarea"
                  value={draftVal}
                  onChange={(e) => setDraftMap((m) => ({ ...m, [turn.id]: e.target.value }))}
                  rows={3}
                  style={{ minHeight: 72, background: 'white' }}
                  placeholder="编辑问题后点右侧执行，将从该步重调大模型"
                />

                {/* Traces — 三字段并列展示，有即显（重放时只显示进度内） */}
                {shownTraces.length > 0 && (
                  <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {shownTraces.map((t) => {
                      if (t.type === 'THOUGHT') {
                        if (!t.content?.trim()) return null;
                        return (
                          <div key={t.id} id={`trace-${t.id}`} style={{ marginTop: 2 }}>
                            <ThinkingView content={t.content} meta={`Step ${t.index} · ${new Date(t.timestamp).toLocaleTimeString()}${t.latencyMs ? ` · ${t.latencyMs}ms` : ''}`} />
                          </div>
                        );
                      }
                      const b = badgeFor(t.type);
                      return (
                        <div key={t.id} id={`trace-${t.id}`} className="step" style={{ boxShadow: 'none' }}>
                          <div className="step-accent" style={{ background: accentFor(t.type) }} />
                          <div className="step-body" style={{ padding: '10px 12px' }}>
                            <div className="step-head">
                              <span className={`step-badge ${b.cls}`}>● {b.label}</span>
                              <span className="step-meta">Step {t.index} · {new Date(t.timestamp).toLocaleTimeString()} {t.latencyMs ? `· ${t.latencyMs}ms` : ''}{(t.meta as any)?.usage ? ` · ${(t.meta as any).usage.promptTokens ?? '?'}+${(t.meta as any).usage.completionTokens ?? '?'}tk` : ''}</span>
                            </div>
                            {t.type === 'TOOL_CALL' && (() => {
                              const a: any = (t as any).toolArgs || {};
                              const rawToolCalls = (t as any).rawToolCalls || [{ id: callIdOf(t), type: 'function', function: { name: t.toolName, arguments: JSON.stringify(a) } }];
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
                                  <details style={{}} open>
                                    <summary style={{ fontSize: 11, color: '#a16207', cursor: 'pointer' }}>大模型返回的 tool_calls 原始字段（{rawToolCalls.length} 项）</summary>
                                    <pre className="code-block" style={{ background: 'white', color: '#78350f', border: '1px solid #fde68a', marginTop: 6 }}>{JSON.stringify(rawToolCalls, null, 2).slice(0, 3000)}</pre>
                                  </details>
                                  <div style={{ fontWeight: 700, color: '#92400e', marginTop: 8 }}>↓ {argPreview}</div>
                                </div>
                              );
                            })()}
                            {t.type === 'TOOL_RESULT' && (() => {
                              const body = JSON.stringify(t.toolResult, null, 2);
                              return (
                                <details style={{ marginTop: 6 }}>
                                  <summary style={{ fontSize: 11, color: '#0891b2', cursor: 'pointer' }}>工具结果（点击展开，{body.length} 字符）</summary>
                                  <pre className="code-block" style={{ marginTop: 6 }}>{body.slice(0, 5000)}</pre>
                                </details>
                              );
                            })()}
                            {t.type === 'FINAL_ANSWER' && <pre style={{ marginTop: 6, fontSize: 12.5, lineHeight: 1.6, background: '#f0fdf4', border: '1px solid #a7f3d0', padding: 8, borderRadius: 8, whiteSpace: 'pre-wrap' }}>{t.content}</pre>}
                            {t.type === 'PLAN' && <pre style={{ marginTop: 6, fontSize: 12.5, lineHeight: 1.6, background: '#eef2ff', border: '1px solid #c7d2fe', padding: 8, borderRadius: 8, whiteSpace: 'pre-wrap' }}>{t.content}</pre>}
                            {t.type === 'RETRY' && <div style={{ marginTop: 6, fontSize: 12, color: '#b91c1c', background: '#fef2f2', border: '1px solid #fecaca', padding: '6px 8px', borderRadius: 8 }}>↻ {t.content}</div>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Live for this turn — 沉底按时序展示，思考与正文分开，限高 88 自动滚动 */}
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
              </div>
            );
          })
        )}

        {/* 底部区：一轮 loop 没结束只留继续按钮，不出新对话框 */}
        {(() => {
          const last = history[history.length - 1];
          const lastTrace = last?.traces[last.traces.length - 1];
          const hasTool = !!last && last.traces.some((t) => t.type === 'TOOL_CALL');
          const hasPending = !!pendingCalls && pendingCalls.calls.length > 0;
          const ended = !!last && (lastTrace?.type === 'FINAL_ANSWER' || (!hasTool && last.traces.length > 0));
          const showContinue = !autoLoop && !!last && !ended && (hasTool || hasPending);
          return (
            <>
              {hasPending && (
                <div className="card" style={{ padding: 12, borderColor: '#fde68a', background: '#fffbeb' }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: '#92400e' }}>⏸ 待执行 {pendingCalls!.calls.length} 个 tool call</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
                    {pendingCalls!.calls.map((c: any) => {
                      const argStr = typeof c.args === 'string' ? c.args : JSON.stringify(c.args || {});
                      let pretty = argStr;
                      try { pretty = JSON.stringify(JSON.parse(argStr), null, 2); } catch {}
                      const preview = argStr.length > 80 ? `${argStr.slice(0, 80)}…` : argStr;
                      return (
                        <div key={c.id} style={{ background: 'white', border: '1px solid #fde68a', borderRadius: 8, padding: '7px 10px' }}>
                          <details>
                            <summary style={{ fontSize: 11, color: '#a16207', cursor: 'pointer' }}>原始参数</summary>
                            <pre className="code-block" style={{ background: 'white', color: '#78350f', border: '1px solid #fde68a', marginTop: 6 }}>{pretty.slice(0, 3000)}</pre>
                          </details>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 6 }}>
                            <span style={{ fontFamily: 'JetBrains Mono', fontSize: 12, fontWeight: 700, color: '#92400e', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.name}({preview})</span>
                            <button className="btn btn-sm btn-primary" disabled={!!runningId} onClick={() => handleExecuteOne(c.id)} style={{ flexShrink: 0 }}>执行</button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {!showContinue && (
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
              )}
              {showContinue && (
                <div style={{ display: 'flex', justifyContent: 'center', marginTop: 8 }}>
                  <button className="btn btn-primary" disabled={!!runningId} onClick={handleContinue} style={{ padding: '8px 20px' }}>
                    {runningId ? '执行中…' : '继续执行下一步 ▶'}
                  </button>
                </div>
              )}
            </>
          );
        })()}
        <div style={{ flex: '0 0 30vh', minHeight: 80 }} aria-hidden />
      </div>

      {/* 时序图解弹窗（主线 + 旧线只读共用） */}
      {flowSel && (() => {
        const ft = (history.find((t) => t.id === flowSel.turnId) ?? oldLines.find((t) => t.id === flowSel.turnId)) as Turn | undefined;
        if (!ft) return null;
        const fi = history.findIndex((t) => t.id === ft.id);
        const fno = fi >= 0 ? fi + 1 : (ft.idx ?? -1) >= 0 ? (ft.idx as number) + 1 : '?';
        return (
          <TraceModal
            turn={ft}
            turnNo={fno}
            traces={ft.traces}
            selId={flowSel.traceId}
            onSelect={(tid) => setFlowSel({ turnId: ft.id, traceId: tid })}
            onClose={() => setFlowSel(null)}
          />
        );
      })()}
    </>
  );
}
