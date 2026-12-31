import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ReactFlow, Background, Controls, MiniMap, addEdge, useEdgesState,
  useNodesState, Handle, Position, MarkerType
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './style.css';

const initialNodes = [
  { id: '1', type: 'plan', position: { x: 80, y: 100 }, data: { title: 'Новая идея', body: 'Опиши главную цель проекта', kind: 'Задача' } },
  { id: '2', type: 'plan', position: { x: 390, y: 100 }, data: { title: 'Следующий шаг', body: 'Разбей цель на действия', kind: 'Заметка' } }
];
const initialEdges = [{ id: 'e1-2', source: '1', target: '2', markerEnd: { type: MarkerType.ArrowClosed } }];
const kinds = ['Задача', 'Условие', 'Заметка', 'Срок', 'Изображение'];

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', ...(options.headers || {}) },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Не удалось выполнить запрос.');
  return data;
}

function PlanNode({ data }) {
  return <div className={`plan-node kind-${data.kind.toLowerCase()}`}>
    <Handle type="target" position={Position.Left} />
    <div className="node-kind">{data.kind}</div>
    <strong>{data.title}</strong>
    <p>{data.body}</p>
    <Handle type="source" position={Position.Right} />
  </div>;
}
const nodeTypes = { plan: PlanNode };

function App() {
  const [dark, setDark] = useState(() => localStorage.getItem('pw-theme') === 'dark');
  const [project, setProject] = useState('Мой первый план');
  const [nodes, setNodes, onNodesChange] = useNodesState(() => {
    try { return JSON.parse(localStorage.getItem('pw-nodes')) || initialNodes; } catch { return initialNodes; }
  });
  const [edges, setEdges, onEdgesChange] = useEdgesState(() => {
    try { return JSON.parse(localStorage.getItem('pw-edges')) || initialEdges; } catch { return initialEdges; }
  });
  const [selected, setSelected] = useState(null);
  const [user, setUser] = useState(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState('login');
  const [login, setLogin] = useState('');
  const [atNickname, setAtNickname] = useState('');
  const [atProfile, setAtProfile] = useState('');
  const [password, setPassword] = useState('');
  const [backupPassword, setBackupPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveStatus, setSaveStatus] = useState('Локально');
  const [projects, setProjects] = useState([]);
  const projectId = useRef(null);
  const loadedCloud = useRef(false);
  const saveTimer = useRef(null);

  useEffect(() => { localStorage.setItem('pw-nodes', JSON.stringify(nodes)); }, [nodes]);
  useEffect(() => { localStorage.setItem('pw-edges', JSON.stringify(edges)); }, [edges]);
  useEffect(() => { localStorage.setItem('pw-theme', dark ? 'dark' : 'light'); }, [dark]);

  useEffect(() => {
    api('/api/me').then(({ user: current }) => setUser(current)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!user) { loadedCloud.current = false; projectId.current = null; return; }
    let cancelled = false;
    setSaveStatus('Загружаю проекты…');
    api('/api/projects').then(async ({ projects: list }) => {
      if (cancelled) return;
      setProjects(list);
      if (list.length) {
        const p = list[0];
        projectId.current = p.id;
        setProject(p.name);
        setNodes(p.data.nodes || []);
        setEdges(p.data.edges || []);
      } else {
        const created = await api('/api/projects', { method: 'POST', body: JSON.stringify({ name: 'Мой первый план', data: { nodes, edges } }) });
        if (cancelled) return;
        projectId.current = created.project.id;
        setProjects([created.project]);
      }
      loadedCloud.current = true;
      setSaveStatus('В облаке');
    }).catch(error => { if (!cancelled) setSaveStatus(error.message); });
    return () => { cancelled = true; };
  }, [user]);

  useEffect(() => {
    if (!user || !loadedCloud.current || !projectId.current) return;
    setSaveStatus('Сохраняю…');
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      try {
        await api('/api/projects/' + projectId.current, {
          method: 'PUT',
          body: JSON.stringify({ name: project, data: { nodes, edges } }),
        });
        setSaveStatus('Сохранено в облаке');
      } catch (error) { setSaveStatus(error.message); }
    }, 700);
    return () => clearTimeout(saveTimer.current);
  }, [nodes, edges, project, user]);

  const onConnect = useCallback((connection) => setEdges(eds => addEdge({ ...connection, markerEnd: { type: MarkerType.ArrowClosed } }, eds)), [setEdges]);
  const addNode = (kind = 'Задача') => {
    const id = crypto.randomUUID();
    setNodes(nds => [...nds, { id, type: 'plan', position: { x: 160 + nds.length * 35, y: 180 + nds.length * 28 }, data: { title: 'Новый блок', body: 'Добавь описание', kind } }]);
  };
  const updateSelected = (key, value) => setNodes(nds => nds.map(n => n.id === selected ? { ...n, data: { ...n.data, [key]: value } } : n));
  const deleteSelected = () => {
    setNodes(nds => nds.filter(n => n.id !== selected));
    setEdges(eds => eds.filter(e => e.source !== selected && e.target !== selected));
    setSelected(null);
  };
  const selectedNode = useMemo(() => nodes.find(n => n.id === selected), [nodes, selected]);

  async function submitAuth(event) {
    event.preventDefault(); setBusy(true); setAuthError('');
    try {
      const path = authMode === 'register' ? '/api/register' : authMode === 'recover' ? '/api/recover' : '/api/login';
      const payload = authMode === 'register'
        ? { login, atNickname, atProfile, password, backupPassword }
        : authMode === 'recover'
          ? { login, backupPassword, newPassword }
          : { login, password };
      const result = await api(path, { method: 'POST', body: JSON.stringify(payload) });
      setUser(result.user); setAuthOpen(false);
      setPassword(''); setBackupPassword(''); setNewPassword('');
    } catch (error) { setAuthError(error.message); }
    finally { setBusy(false); }
  }
  async function logout() {
    try { await api('/api/logout', { method: 'POST', body: '{}' }); } catch {}
    setUser(null); setProjects([]); setSaveStatus('Локально');
  }
  async function newProject() {
    if (!user) { setAuthOpen(true); return; }
    try {
      const result = await api('/api/projects', { method: 'POST', body: JSON.stringify({ name: 'Новый проект', data: { nodes: initialNodes, edges: initialEdges } }) });
      projectId.current = result.project.id;
      setProjects(old => [result.project, ...old]);
      setProject(result.project.name); setNodes(result.project.data.nodes); setEdges(result.project.data.edges);
    } catch (error) { setSaveStatus(error.message); }
  }
  async function switchProject(id) {
    try {
      const result = await api('/api/projects/' + id);
      projectId.current = id;
      setProject(result.project.name);
      setNodes(result.project.data.nodes || []);
      setEdges(result.project.data.edges || []);
      setSaveStatus('Загружено из облака');
    } catch (error) { setSaveStatus(error.message); }
  }

  return <div className={dark ? 'app dark' : 'app'}>
    <header className="topbar">
      <div className="brand"><div className="brand-mark">P</div><span>PlanWeave</span></div>
      {user && projects.length > 1 ? <select className="project-picker" value={projectId.current || ''} onChange={e => switchProject(e.target.value)}>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select> : <input className="project-name" value={project} onChange={e => setProject(e.target.value)} aria-label="Название проекта" />}
      <div className="top-actions">
        <span className="save-status">● {user ? saveStatus : 'Только в этом браузере'}</span>
        <button className="icon-button" onClick={() => setDark(v => !v)}>{dark ? '☀' : '☾'} Тема</button>
        <button className="icon-button" onClick={newProject}>＋ Проект</button>
        {user ? <button className="share-button" onClick={logout}>Выйти</button> : <button className="share-button" onClick={() => setAuthOpen(true)}>Войти</button>}
      </div>
    </header>
    <div className="workspace">
      <aside className="sidebar">
        <div className="side-heading">Блоки</div>
        <p className="side-hint">Добавляй элементы на холст и соединяй их.</p>
        {kinds.map(kind => <button className="add-block" key={kind} onClick={() => addNode(kind)}><span className="plus">＋</span>{kind}</button>)}
        <div className="sidebar-bottom"><strong>Быстрый старт</strong><p>Перетаскивай блоки и соединяй их за круглые маркеры.</p></div>
      </aside>
      <main className="canvas-wrap">
        <div className="canvas-toolbar"><span>Холст проекта</span><span className="toolbar-note">Перетаскивай · Соединяй · Масштабируй</span></div>
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect} onNodeClick={(_, node) => setSelected(node.id)} onPaneClick={() => setSelected(null)} fitView>
          <Background gap={22} size={1} /><Controls /><MiniMap pannable zoomable />
        </ReactFlow>
      </main>
      <aside className="inspector">
        <div className="side-heading">Свойства</div>
        {selectedNode ? <>
          <label>Тип блока<select value={selectedNode.data.kind} onChange={e => updateSelected('kind', e.target.value)}>{kinds.map(k => <option key={k}>{k}</option>)}</select></label>
          <label>Заголовок<input value={selectedNode.data.title} onChange={e => updateSelected('title', e.target.value)} /></label>
          <label>Описание<textarea rows="5" value={selectedNode.data.body} onChange={e => updateSelected('body', e.target.value)} /></label>
          <button className="delete-button" onClick={deleteSelected}>Удалить блок</button>
        </> : <p className="empty-state">Выбери блок на холсте, чтобы изменить его свойства.</p>}
        <div className="sidebar-bottom"><strong>Сохранение</strong><p>{user ? 'Проект автоматически сохраняется в облаке.' : 'Войди в аккаунт, чтобы включить облачное сохранение.'}</p></div>
      </aside>
    </div>
    {authOpen && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setAuthOpen(false); }}>
      <form className="auth-card" onSubmit={submitAuth}>
        <button type="button" className="modal-close" onClick={() => setAuthOpen(false)}>×</button>
        <div className="brand auth-brand"><div className="brand-mark">P</div><span>PlanWeave</span></div>
        <h2>{authMode === 'login' ? 'С возвращением' : authMode === 'register' ? 'Создать аккаунт' : 'Восстановить доступ'}</h2>
        <p>{authMode === 'recover' ? 'Введи логин и резервный пароль, чтобы задать новый основной пароль.' : 'Для аккаунта PlanWeave понадобится логин и профиль Author.Today.'}</p>
        <label>Логин<input autoComplete="username" minLength={3} maxLength={30} required value={login} onChange={e => setLogin(e.target.value)} placeholder="Твой логин PlanWeave" /></label>
        {authMode === 'register' && <>
          <label>Никнейм на Author.Today<input required minLength={2} maxLength={60} value={atNickname} onChange={e => setAtNickname(e.target.value)} placeholder="Имя автора на Author.Today" /></label>
          <label>Профиль Author.Today — часть после /u/<input required maxLength={80} value={atProfile} onChange={e => setAtProfile(e.target.value)} placeholder="Например, 123456" /></label>
        </>}
        {authMode !== 'recover' && <label>Основной пароль<input type="password" autoComplete={authMode === 'login' ? 'current-password' : 'new-password'} minLength={12} maxLength={128} required value={password} onChange={e => setPassword(e.target.value)} /></label>}
        {authMode !== 'login' && <label>{authMode === 'recover' ? 'Резервный пароль' : 'Резервный пароль (для восстановления)'}<input type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={backupPassword} onChange={e => setBackupPassword(e.target.value)} /></label>}
        {authMode === 'recover' && <label>Новый основной пароль<input type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={newPassword} onChange={e => setNewPassword(e.target.value)} /></label>}
        {authMode === 'register' && <small>Оба пароля должны быть разными и содержать не менее 12 символов. Резервный пароль понадобится, если забудешь основной.</small>}
        {authError && <div className="auth-error">{authError}</div>}
        <button className="share-button auth-submit" disabled={busy}>{busy ? 'Подожди…' : authMode === 'login' ? 'Войти' : authMode === 'register' ? 'Зарегистрироваться' : 'Изменить основной пароль'}</button>
        <div className="auth-tabs" role="tablist" aria-label="Действия с аккаунтом">
          <button type="button" role="tab" aria-selected={authMode === 'login'} className={authMode === 'login' ? 'auth-tab active' : 'auth-tab'} onClick={() => { setAuthMode('login'); setAuthError(''); }}>Вход</button>
          <button type="button" role="tab" aria-selected={authMode === 'register'} className={authMode === 'register' ? 'auth-tab active' : 'auth-tab'} onClick={() => { setAuthMode('register'); setAuthError(''); }}>Регистрация</button>
          <button type="button" role="tab" aria-selected={authMode === 'recover'} className={authMode === 'recover' ? 'auth-tab active' : 'auth-tab'} onClick={() => { setAuthMode('recover'); setAuthError(''); }}>Восстановление</button>
        </div>
      </form>
    </div>}
  </div>;
}
createRoot(document.getElementById('root')).render(<App />);
