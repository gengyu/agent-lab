import { useEffect, useState } from 'react';
import type { AgentConfig, TraceStep } from '@agent-harness/shared';
import { DEFAULT_AGENT_CONFIG } from '@agent-harness/shared';
import LeftPanel from './components/LeftPanel';
import RightPanel from './components/RightPanel';
import ModelsPage from './pages/ModelsPage';
import ToolsPage from './pages/ToolsPage';
import ProjectsPage from './pages/ProjectsPage';

type View = 'playground' | 'models' | 'tools' | 'projects';

export default function App() {
  const [config, setConfig] = useState<AgentConfig>(DEFAULT_AGENT_CONFIG);
  const [sessions, setSessions] = useState<any[]>([]);
  const [activeTraces, setActiveTraces] = useState<TraceStep[]>([]);
  const [replaySession, setReplaySession] = useState<any | null>(null);
  const [view, setView] = useState<View>('playground');

  const fetchSessions = async () => {
    const res = await fetch('/api/sessions');
    const data = await res.json();
    setSessions(data);
    return data;
  };
  useEffect(() => {
    fetchSessions();
    const params = new URLSearchParams(window.location.search);
    const pid = params.get('project') || window.location.hash.replace(/^#\/?project\//, '') || '';
    if (pid) {
      // 优先新表 Conversation，fallback 旧 Session
      fetch(`/api/conversations/${pid}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((p) => {
          if (p && p.id) {
            const turns = p.turns || p.history || [];
            if (p.agentSnapshot) setConfig({ ...p.agentSnapshot, id: p.agentSnapshot.id || `agent_${Date.now()}` });
            setReplaySession({ ...p, history: turns });
            setActiveTraces(turns.flatMap((t: any) => t.traces || []));
            setView('playground');
            return;
          }
          return fetch(`/api/sessions/${pid}`).then((r) => r.json());
        })
        .then((p) => {
          if (p && p.id && !p.turns) {
            if (p.agentSnapshot) setConfig({ ...p.agentSnapshot, id: p.agentSnapshot.id || `agent_${Date.now()}` });
            setReplaySession(p);
            setActiveTraces(p.history ? p.history.flatMap((t: any) => t.traces) : p.traces || []);
            setView('playground');
          }
        });
    }
  }, []);

  const handleNewAll = () => {
    if (!confirm('新建工程将重置左侧所有配置（工具/模型/提示词）并清空右侧对话，确定？')) return;
    setConfig({ ...DEFAULT_AGENT_CONFIG, id: `agent_${Date.now()}` });
    setActiveTraces([]);
    setReplaySession(null);
    history.replaceState(null, '', window.location.pathname);
  };

  const handleLoadProject = (p: any) => {
    if (p.agentSnapshot) setConfig({ ...p.agentSnapshot, id: p.agentSnapshot.id || `agent_${Date.now()}` });
    setReplaySession(p);
    setActiveTraces(p.history ? p.history.flatMap((t: any) => t.traces) : p.traces || []);
    setView('playground');
    const url = new URL(window.location.href);
    url.searchParams.set('project', p.id);
    history.pushState(null, '', url.toString());
  };

  return (
    <div className="app-shell">
      <aside className="app-side">
        <div className="brand">
          <div className="brand-mark">A</div>
          <div>
            <div className="brand-title">Agent Harness</div>
            <div className="brand-sub">对话演进 · 单步重执行</div>
          </div>
        </div>
        <nav style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 16 }}>
          <button className={`btn btn-sm ${view === 'playground' ? 'btn-primary' : ''}`} style={{ justifyContent: 'flex-start' }} onClick={() => setView('playground')}>演练场</button>
          <button className={`btn btn-sm ${view === 'projects' ? 'btn-primary' : ''}`} style={{ justifyContent: 'flex-start' }} onClick={() => setView('projects')}>Agent 工程</button>
          <button className={`btn btn-sm ${view === 'tools' ? 'btn-primary' : ''}`} style={{ justifyContent: 'flex-start' }} onClick={() => setView('tools')}>工具管理</button>
          <button className={`btn btn-sm ${view === 'models' ? 'btn-primary' : ''}`} style={{ justifyContent: 'flex-start' }} onClick={() => setView('models')}>模型管理</button>
        </nav>
        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="badge badge-live" style={{ alignSelf: 'flex-start' }}>Mock Ready</span>
          <div className="header-actions">
            <span className="dot" />
            <span>4783 / 4784</span>
          </div>
        </div>
      </aside>

      {view === 'models' ? (
        <div style={{ flex: 1, overflow: 'auto', background: '#f8fafc' }}>
          <ModelsPage />
        </div>
      ) : view === 'tools' ? (
        <div style={{ flex: 1, overflow: 'auto', background: '#f8fafc' }}>
          <ToolsPage />
        </div>
      ) : view === 'projects' ? (
        <div style={{ flex: 1, overflow: 'auto', background: '#f8fafc' }}>
          <ProjectsPage onLoad={handleLoadProject} />
        </div>
      ) : (
        <div className="app-main">
          <aside className="pane-left">
            <LeftPanel config={config} onChange={setConfig} onNav={setView} />
          </aside>
          <main className="pane-right">
            <RightPanel
              config={config}
              traces={activeTraces}
              setTraces={setActiveTraces}
              replaySession={replaySession}
              onSaved={async () => {
                const data: any = await fetchSessions();
                // 保存后若当前为已加载工程，刷新 URL 保持
                if (replaySession?.id) {
                  const url = new URL(window.location.href);
                  url.searchParams.set('project', replaySession.id);
                  history.replaceState(null, '', url.toString());
                }
              }}
              onNewAll={handleNewAll}
              onClearReplay={() => {
                setReplaySession(null);
                history.replaceState(null, '', window.location.pathname);
              }}
            />
          </main>
        </div>
      )}
    </div>
  );
}
