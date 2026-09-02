import { useEffect, useState } from 'react';

type Model = {
  id: string;
  name: string;
  model: string;
  provider: string;
  baseUrl: string;
  apiKey?: string;
  apiKeyMasked?: string;
  temperature: number;
  maxTokens: number;
};

export default function ModelsPage() {
  const [models, setModels] = useState<Model[]>([]);
  const [defaultId, setDefaultId] = useState<string | undefined>();
  const [editing, setEditing] = useState<Partial<Model> | null>(null);
  const [showForm, setShowForm] = useState(false);

  const load = async () => {
    const res = await fetch('/api/config/models');
    const data = await res.json();
    setModels(data.models || []);
    setDefaultId(data.defaultModelId);
  };
  useEffect(() => { load(); }, []);

  const openNew = () => {
    setEditing({ provider: 'openai', baseUrl: 'https://api.openai.com/v1', temperature: 0.7, maxTokens: 4096 });
    setShowForm(true);
  };
  const openEdit = (m: Model) => {
    setEditing({ ...m, apiKey: '' }); // don't prefill key, require re-enter if change
    setShowForm(true);
  };
  const save = async () => {
    if (!editing?.name || !editing?.model) return alert('name/model 必填');
    const payload: any = { ...editing };
    // if apiKey empty on edit, keep old by not sending? backend will keep if empty -> we should not overwrite with empty if editing existing
    if (editing?.id && !payload.apiKey) delete payload.apiKey;
    await fetch('/api/config/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, id: editing.id || editing.name }),
    });
    setShowForm(false);
    setEditing(null);
    load();
  };
  const del = async (id: string) => {
    if (!confirm('删除该模型？')) return;
    await fetch(`/api/config/models/${id}`, { method: 'DELETE' });
    load();
  };
  const setDefault = async (id: string) => {
    await fetch(`/api/config/models/${id}/default`, { method: 'PUT' });
    load();
  };

  return (
    <div style={{ padding: 20, maxWidth: 900, margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 800 }}>模型管理</h2>
          <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>配置持久化到 <code>~/.code/config.json</code>，左侧下拉即时生效</div>
        </div>
        <button className="btn btn-primary" onClick={openNew}>+ 新增模型</button>
      </div>

      {models.length === 0 && <div className="empty-state">暂无模型，点击新增。当前 ~/.code/config.json 为单模型旧格式会自动迁移。</div>}

      <div style={{ display: 'grid', gap: 12 }}>
        {models.map((m) => (
          <div key={m.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontWeight: 700, fontSize: 14, fontFamily: 'JetBrains Mono' }}>{m.name}</span>
                <span className="badge">{m.provider}</span>
                {defaultId === m.id && <span className="badge badge-live">默认</span>}
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                {defaultId !== m.id && <button className="btn btn-sm" onClick={() => setDefault(m.id)}>设为默认</button>}
                <button className="btn btn-sm" onClick={() => openEdit(m)}>编辑</button>
                <button className="btn btn-sm btn-ghost" style={{ color: '#ef4444' }} onClick={() => del(m.id)}>删除</button>
              </div>
            </div>
            <div style={{ fontSize: 12, color: '#475569', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <div>model: <b>{m.model}</b></div>
              <div>baseUrl: <span style={{ fontFamily: 'JetBrains Mono', fontSize: 11 }}>{m.baseUrl}</span></div>
              <div>apiKey: {m.apiKeyMasked || '—'}</div>
              <div>temp: {m.temperature} · maxTokens: {m.maxTokens}</div>
            </div>
          </div>
        ))}
      </div>

      {showForm && editing && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', display: 'grid', placeItems: 'center', zIndex: 50 }}>
          <div className="card" style={{ width: 520, maxHeight: '90vh', overflow: 'auto' }}>
            <h3 style={{ fontWeight: 700, marginBottom: 8 }}>{editing.id ? '编辑模型' : '新增模型'}</h3>
            <label className="field"><span className="field-label">ID / 名称</span><input className="input" value={editing.name || ''} onChange={(e) => setEditing({ ...editing, name: e.target.value, id: e.target.value })} placeholder="mimo-v2.5" /></label>
            <label className="field"><span className="field-label">model 字段</span><input className="input" value={editing.model || ''} onChange={(e) => setEditing({ ...editing, model: e.target.value })} placeholder="mimo-v2.5" /></label>
            <label className="field"><span className="field-label">Provider</span>
              <select className="select" value={editing.provider || 'openai'} onChange={(e) => setEditing({ ...editing, provider: e.target.value })}>
                <option value="openai">openai</option><option value="anthropic">anthropic</option><option value="deepseek">deepseek</option><option value="custom">custom</option>
              </select>
            </label>
            <label className="field"><span className="field-label">Base URL</span><input className="input" value={editing.baseUrl || ''} onChange={(e) => setEditing({ ...editing, baseUrl: e.target.value })} /></label>
            <label className="field"><span className="field-label">API Key {editing.id ? '(留空不改)' : ''}</span><input className="input" type="password" value={editing.apiKey || ''} onChange={(e) => setEditing({ ...editing, apiKey: e.target.value })} placeholder="sk-..." /></label>
            <div className="grid2">
              <label className="field"><span className="field-label">Temperature</span><input className="input" type="number" step="0.1" value={editing.temperature ?? 0.7} onChange={(e) => setEditing({ ...editing, temperature: Number(e.target.value) })} /></label>
              <label className="field"><span className="field-label">MaxTokens</span><input className="input" type="number" value={editing.maxTokens ?? 4096} onChange={(e) => setEditing({ ...editing, maxTokens: Number(e.target.value) })} /></label>
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
              <button className="btn" onClick={() => { setShowForm(false); setEditing(null); }}>取消</button>
              <button className="btn btn-primary" onClick={save}>保存</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
