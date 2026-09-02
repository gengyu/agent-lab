import { useEffect, useState } from 'react';

type Tool = {
  id: string;
  name: string;
  description: string;
  parameters: Record<string, any>;
  enabled: boolean;
  endpoint?: string;
  mockHandler?: string;
};

export default function ToolsPage() {
  const [tools, setTools] = useState<Tool[]>([]);
  const [editing, setEditing] = useState<Partial<Tool> & { paramsStr?: string } | null>(null);
  const [showForm, setShowForm] = useState(false);

  const load = async () => {
    const res = await fetch('/api/config/tools');
    const data = await res.json();
    setTools(Array.isArray(data) ? data : data.tools || []);
  };
  useEffect(() => { load(); }, []);

  const openNew = () => {
    setEditing({ name: '', description: '', parameters: { type: 'object', properties: {} }, enabled: true, paramsStr: '{\n  "type": "object",\n  "properties": { "input": { "type": "string" } },\n  "required": ["input"]\n}' });
    setShowForm(true);
  };
  const openEdit = (t: Tool) => {
    setEditing({ ...t, paramsStr: JSON.stringify(t.parameters, null, 2) });
    setShowForm(true);
  };
  const save = async () => {
    if (!editing?.name) return alert('name 必填');
    let params: any = { type: 'object', properties: {} };
    try { params = JSON.parse(editing.paramsStr || '{}'); } catch { return alert('parameters JSON 非法'); }
    await fetch('/api/config/tools', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...editing, parameters: params, id: editing.id || editing.name }),
    });
    setShowForm(false);
    setEditing(null);
    load();
  };
  const del = async (id: string) => {
    if (!confirm('删除该工具？')) return;
    await fetch(`/api/config/tools/${id}`, { method: 'DELETE' });
    load();
  };

  return (
    <div style={{ padding: 20, maxWidth: 900, margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 800 }}>工具管理</h2>
          <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>工具持久化到 <code>~/.code/config.json</code> 的 <code>tools</code> 字段，左侧多选下拉即时生效</div>
        </div>
        <button className="btn btn-primary" onClick={openNew}>+ 新增工具</button>
      </div>

      <div style={{ display: 'grid', gap: 12 }}>
        {tools.map((t) => (
          <div key={t.id} className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 700, fontFamily: 'JetBrains Mono', fontSize: 13 }}>{t.name}</span>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span className="badge" style={{ background: t.enabled ? '#ecfdf5' : '#f1f5f9', color: t.enabled ? '#059669' : '#64748b' }}>{t.enabled ? '启用' : '停用'}</span>
                <button className="btn btn-sm" onClick={() => openEdit(t)}>编辑</button>
                <button className="btn btn-sm btn-ghost" style={{ color: '#ef4444' }} onClick={() => del(t.id)}>删除</button>
              </div>
            </div>
            <div style={{ fontSize: 12, color: '#475569', marginTop: 6 }}>{t.description}</div>
            <pre className="code-block" style={{ background: '#fff', color: '#0f172a', border: '1px solid #e2e8f0' }}>{JSON.stringify(t.parameters, null, 2)}</pre>
            {t.endpoint && <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>endpoint: {t.endpoint}</div>}
          </div>
        ))}
      </div>

      {showForm && editing && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', display: 'grid', placeItems: 'center', zIndex: 50 }}>
          <div className="card" style={{ width: 560, maxHeight: '90vh', overflow: 'auto' }}>
            <h3 style={{ fontWeight: 700, marginBottom: 8 }}>{editing.id ? '编辑工具' : '新增工具'}</h3>
            <label className="field"><span className="field-label">name (英文唯一)</span><input className="input" value={editing.name || ''} onChange={(e) => setEditing({ ...editing, name: e.target.value, id: e.target.value })} /></label>
            <label className="field"><span className="field-label">description</span><input className="input" value={editing.description || ''} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></label>
            <label className="field"><span className="field-label">parameters (JSON Schema)</span><textarea className="textarea" style={{ minHeight: 140, fontFamily: 'JetBrains Mono', fontSize: 12 }} value={editing.paramsStr || ''} onChange={(e) => setEditing({ ...editing, paramsStr: e.target.value })} /></label>
            <label className="field"><span className="field-label">endpoint (可选)</span><input className="input" value={editing.endpoint || ''} onChange={(e) => setEditing({ ...editing, endpoint: e.target.value })} placeholder="https://..." /></label>
            <label className="field" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><input type="checkbox" checked={!!editing.enabled} onChange={(e) => setEditing({ ...editing, enabled: e.target.checked })} /> <span style={{ fontSize: 12, fontWeight: 600 }}>启用</span></label>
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
