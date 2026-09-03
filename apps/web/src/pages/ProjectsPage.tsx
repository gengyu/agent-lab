import { useEffect, useState } from 'react';

type Props = {
  onLoad: (s: any) => void;
};

export default function ProjectsPage({ onLoad }: Props) {
  const [projects, setProjects] = useState<any[]>([]);

  const load = async () => {
    const [r1, r2] = await Promise.all([fetch('/api/conversations').then((r) => (r.ok ? r.json() : [])).catch(() => []), fetch('/api/sessions').then((r) => (r.ok ? r.json() : [])).catch(() => [])]);
    const convs = Array.isArray(r1) ? r1 : [];
    const sess = Array.isArray(r2) ? r2 : [];
    // 合并，去重（同 id 优先取 Conversation 新表）
    const map = new Map<string, any>();
    for (const s of sess) if (!map.has(s.id)) map.set(s.id, { ...s, turns: s.history || [], _legacy: true });
    for (const c of convs) map.set(c.id, { ...c, history: c.turns, _isConv: true });
    setProjects(Array.from(map.values()).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
  };
  useEffect(() => { load(); }, []);

  const del = async (p: any) => {
    if (!confirm('删除该工程？')) return;
    const url = p._isConv ? `/api/conversations/${p.id}` : `/api/sessions/${p.id}`;
    await fetch(url, { method: 'DELETE' });
    load();
  };

  return (
    <div style={{ padding: 20, maxWidth: 1000, margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 800 }}>Agent 工程</h2>
          <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>每个工程 = 左侧工具/模型/提示词 + 右侧多轮对话完整快照 · 点击卡片加载到演练场</div>
        </div>
        <button className="btn btn-sm" onClick={load}>刷新</button>
      </div>

      {projects.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon">◐</div>
          <div style={{ fontSize: 13, fontWeight: 600, color: '#334155' }}>暂无工程</div>
          <div style={{ fontSize: 12, marginTop: 4 }}>在演练场右侧发送对话后点「保存为工程」即可在此查看</div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 14 }}>
          {projects.map((p) => {
            const toolsCount = p.agentSnapshot?.tools?.filter((t: any) => t.enabled)?.length ?? 0;
            const modelName = p.agentSnapshot?.modelConfig?.model || '—';
            const provider = p.agentSnapshot?.modelConfig?.provider || '—';
            const turns = Array.isArray(p.history) ? p.history.length : 0;
            const prompt = (p.agentSnapshot?.systemPrompt || '').slice(0, 48);
            return (
              <div
                key={p.id}
                className="card"
                style={{ cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 8 }}
                onClick={() => onLoad(p)}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ fontSize: 14, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: 1 }}>{p.title}</div>
                  <span style={{ fontSize: 11, color: '#94a3b8', marginLeft: 8, flexShrink: 0 }}>{new Date(p.createdAt).toLocaleString()}</span>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <span className="meta-pill">{provider} · {modelName}</span>
                  <span className="meta-pill">{toolsCount} 工具</span>
                  <span className="meta-pill">{turns || p.traces?.length || 0} 轮</span>
                </div>
                <div style={{ fontSize: 11, color: '#64748b', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '6px 8px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  Prompt: {prompt || '—'}
                </div>
                <div style={{ fontSize: 12, color: '#475569', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  首问：{p.userInput || p.history?.[0]?.userInput || '—'}
                </div>
                <div style={{ display: 'flex', gap: 6, marginTop: 4 }} onClick={(e) => e.stopPropagation()}>
                  <button className="btn btn-sm btn-primary" onClick={() => onLoad(p)}>加载到演练场</button>
                  <button className="btn btn-sm" onClick={() => del(p)}>删除</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
