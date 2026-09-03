import { useEffect, useRef, useState } from 'react';
import type { AgentConfig } from '@agent-harness/shared';

type Props = {
  config: AgentConfig;
  onChange: (c: AgentConfig) => void;
  onNav: (v: 'playground' | 'tools' | 'models' | 'projects') => void;
};

export default function LeftPanel({ config, onChange, onNav }: Props) {
  const [models, setModels] = useState<any[]>([]);
  const [toolsRegistry, setToolsRegistry] = useState<any[]>([]);
  const [showPrompt, setShowPrompt] = useState(true);
  const [modelOpen, setModelOpen] = useState(false);
  const [toolOpen, setToolOpen] = useState(false);
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const load = async () => {
    const r1 = await fetch('/api/config/models');
    const d1 = await r1.json();
    setModels(d1.models || []);
    const r2 = await fetch('/api/config/tools');
    const d2 = await r2.json();
    setToolsRegistry(Array.isArray(d2) ? d2 : d2.tools || []);
    // 仅在初始空配置时同步默认模型，避免覆盖已加载的工程快照
    const cur = configRef.current;
    if (d1.models?.length && (!cur.modelConfig.apiKey || cur.modelConfig.model === 'gpt-4o-mini')) {
      const defId = d1.defaultModelId || d1.models[0]?.id;
      try {
        const rr = await fetch('/api/config/raw');
        const raw = await rr.json();
        const full = raw.models?.find((m: any) => m.id === defId) || raw.models?.[0];
        const def = d1.models.find((m: any) => m.id === defId) || d1.models[0];
        if (full && def && cur.modelConfig.model !== def.model) {
          onChange({
            ...cur,
            modelConfig: {
              provider: full.provider || def.provider,
              baseUrl: full.baseUrl || def.baseUrl,
              model: full.model || def.model,
              apiKey: full.apiKey || '',
              temperature: full.temperature ?? def.temperature ?? 0.7,
              maxTokens: full.maxTokens ?? def.maxTokens ?? 4096,
            },
          });
        }
      } catch {}
    }
  };
  useEffect(() => { load(); }, []);

  const selectModel = (id: string) => {
    const m = models.find((x) => x.id === id);
    if (!m) return;
    // need raw apiKey: fetch raw? For now use masked? need raw endpoint. Fetch raw.
    fetch('/api/config/raw').then(r=>r.json()).then(raw=>{
      const full = raw.models?.find((x:any)=>x.id===id);
      onChange({
        ...config,
        modelConfig: {
          provider: m.provider,
          baseUrl: m.baseUrl,
          model: m.model,
          apiKey: full?.apiKey || '',
          temperature: full?.temperature ?? m.temperature ?? 0.7,
          maxTokens: full?.maxTokens ?? m.maxTokens ?? 4096,
        },
      });
    });
    setModelOpen(false);
  };

  const toggleTool = (name: string) => {
    const exists = config.tools.find((t) => t.name === name);
    let next: any[];
    if (exists) {
      // toggle enabled
      next = config.tools.map((t) => t.name === name ? { ...t, enabled: !t.enabled } : t);
      // if disabled and not needed, keep but disabled; if not exists in config, add from registry
    } else {
      const reg = toolsRegistry.find((t) => t.name === name);
      if (!reg) return;
      next = [...config.tools, { ...reg, enabled: true }];
    }
    // also ensure registry tools not in config are added as disabled? Instead, ensure config.tools reflects selection
    // For multi-select, we want config.tools = selected subset from registry
    const selectedNames = new Set(next.filter((t) => t.enabled).map((t) => t.name));
    // rebuild from registry to keep parameters up to date
    const rebuilt = toolsRegistry
      .filter((r) => selectedNames.has(r.name))
      .map((r) => {
        const cur = next.find((t) => t.name === r.name);
        return cur || { ...r, enabled: true };
      });
    // keep custom tools not in registry
    const custom = next.filter((t) => !toolsRegistry.find((r) => r.name === t.name));
    onChange({ ...config, tools: [...rebuilt, ...custom] });
  };

  const currentModel = models.find((m) => m.model === config.modelConfig.model) || models.find((m) => m.id === config.modelConfig.model);
  const selectedToolNames = new Set(config.tools.filter((t) => t.enabled).map((t) => t.name));
  // 调试：回显是否正常
  // console.log('LeftPanel config.tools', config.tools.map((t:any)=>t.name), 'selected', Array.from(selectedToolNames), 'registry', toolsRegistry.map((t:any)=>t.name));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Model selector */}
      <div className="card">
        <div className="card-header">
          <div className="card-icon" style={{ background: '#ecfeff', color: '#0891b2' }}>⬢</div>
          <div>
            <div className="card-title">模型</div>
            <div className="card-desc">下拉单选 · 持久化到 ~/.code/config.json</div>
          </div>
          <button className="btn btn-sm" style={{ marginLeft: 'auto' }} onClick={() => onNav('models')}>管理</button>
        </div>
        <div style={{ position: 'relative' }}>
          <button className="select" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }} onClick={() => setModelOpen((v) => !v)}>
            <span>{currentModel ? `${currentModel.name} · ${currentModel.provider}` : config.modelConfig.model || '请选择模型'}</span>
            <span style={{ color: '#94a3b8' }}>▾</span>
          </button>
          {modelOpen && (
            <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: 'white', border: '1px solid #e2e8f0', borderRadius: 10, boxShadow: '0 8px 24px rgba(15,23,42,0.12)', zIndex: 20, marginTop: 6, maxHeight: 260, overflow: 'auto' }}>
              {models.length === 0 && <div style={{ padding: 10, fontSize: 12, color: '#94a3b8' }}>暂无模型，去管理页新增</div>}
              {models.map((m) => (
                <div
                  key={m.id}
                  onClick={() => selectModel(m.id)}
                  style={{ padding: '9px 12px', cursor: 'pointer', background: currentModel?.id === m.id ? '#eef2ff' : 'white', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                >
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{m.name}</div>
                    <div style={{ fontSize: 11, color: '#64748b' }}>{m.model} · {m.baseUrl}</div>
                  </div>
                  <span className="badge">{m.provider}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
          <span style={{ fontSize: 11, fontWeight: 600, color: config.modelConfig.thinkingMode ? '#7c3aed' : '#64748b' }}>思考模式</span>
          <div className={`switch ${config.modelConfig.thinkingMode ? 'on' : ''}`} onClick={() => onChange({ ...config, modelConfig: { ...config.modelConfig, thinkingMode: !config.modelConfig.thinkingMode } })} style={{ cursor: 'pointer' }}>
            <div className="switch-dot" />
          </div>
          <span style={{ fontSize: 11, color: '#94a3b8' }}>{config.modelConfig.thinkingMode ? '开（慢，更全）' : '关（快）'}</span>
          {config.modelConfig.thinkingMode && <span style={{ fontSize: 10, color: '#f59e0b', background: '#fffbeb', border: '1px solid #fde68a', padding: '1px 5px', borderRadius: 999 }}>天气等查询会多 10-20s 推理</span>}
        </div>
        <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>当前：{config.modelConfig.provider} / {config.modelConfig.model}</div>
      </div>

      {/* Tools multi-select */}
      <div className="card">
        <div className="card-header">
          <div className="card-icon" style={{ background: '#f5f3ff', color: '#7c3aed' }}>⚙</div>
          <div>
            <div className="card-title">工具</div>
            <div className="card-desc">下拉多选 · 已选 {selectedToolNames.size} / {toolsRegistry.length}</div>
          </div>
          <button className="btn btn-sm" style={{ marginLeft: 'auto' }} onClick={() => onNav('tools')}>管理</button>
        </div>
        <div style={{ position: 'relative' }}>
          <button className="select" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', minHeight: 36 }} onClick={() => setToolOpen((v) => !v)}>
            <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {selectedToolNames.size === 0 ? <span style={{ color: '#94a3b8' }}>请选择工具</span> : Array.from(selectedToolNames).map((n) => (
                <span key={n} style={{ background: '#6366f1', color: 'white', padding: '2px 7px', borderRadius: 999, fontSize: 11, fontWeight: 600 }}>{n}</span>
              ))}
            </span>
            <span style={{ color: '#94a3b8', marginLeft: 8 }}>▾</span>
          </button>
          {toolOpen && (
            <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: 'white', border: '1px solid #e2e8f0', borderRadius: 10, boxShadow: '0 8px 24px rgba(15,23,42,0.12)', zIndex: 20, marginTop: 6, maxHeight: 300, overflow: 'auto' }}>
              {toolsRegistry.map((t) => (
                <label key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 12px', cursor: 'pointer', borderBottom: '1px solid #f1f5f9' }}>
                  <input type="checkbox" checked={selectedToolNames.has(t.name)} onChange={() => toggleTool(t.name)} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, fontFamily: 'JetBrains Mono' }}>{t.name}</div>
                    <div style={{ fontSize: 11, color: '#64748b' }}>{t.description}</div>
                  </div>
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* System Prompt collapsed */}
      <div className="card">
        <div className="card-header" style={{ cursor: 'pointer' }} onClick={() => setShowPrompt((v) => !v)}>
          <div className="card-icon" style={{ background: '#fef3c7', color: '#d97706' }}>✦</div>
          <div>
            <div className="card-title">System Prompt</div>
            <div className="card-desc">点击展开编辑 · 支持 {'{{now}}'}</div>
          </div>
          <span style={{ marginLeft: 'auto', color: '#94a3b8' }}>{showPrompt ? '▴' : '▾'}</span>
        </div>
        {showPrompt && <textarea className="textarea textarea--large" value={config.systemPrompt} onChange={(e) => onChange({ ...config, systemPrompt: e.target.value })} rows={10} placeholder="设定 Agent 的角色、约束与思考方式..." />}
        {!showPrompt && <div style={{ fontSize: 12, color: '#475569', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: 8, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{config.systemPrompt || '—'}</div>}
      </div>

      <div style={{ display: 'flex', justifyContent: 'center', marginTop: 4 }}>
        <button className="btn btn-sm" onClick={() => onNav('projects')} style={{ width: '100%', justifyContent: 'center' }}>
          查看全部 Agent 工程 →
        </button>
      </div>
    </div>
  );
}
