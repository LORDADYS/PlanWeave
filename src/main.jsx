import React, { useCallback, useEffect, useMemo, useState } from 'react';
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

function PlanNode({ id, data }) {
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

  useEffect(() => { localStorage.setItem('pw-nodes', JSON.stringify(nodes)); }, [nodes]);
  useEffect(() => { localStorage.setItem('pw-edges', JSON.stringify(edges)); }, [edges]);
  useEffect(() => { localStorage.setItem('pw-theme', dark ? 'dark' : 'light'); }, [dark]);

  const onConnect = useCallback((connection) => setEdges((eds) => addEdge({ ...connection, markerEnd: { type: MarkerType.ArrowClosed } }, eds)), [setEdges]);
  const addNode = (kind = 'Задача') => {
    const id = String(Date.now());
    setNodes((nds) => [...nds, { id, type: 'plan', position: { x: 160 + nds.length * 35, y: 180 + nds.length * 28 }, data: { title: 'Новый блок', body: 'Нажми, чтобы изменить описание', kind } }]);
  };
  const updateSelected = (key, value) => setNodes((nds) => nds.map((n) => n.id === selected ? { ...n, data: { ...n.data, [key]: value } } : n));
  const deleteSelected = () => { setNodes((nds) => nds.filter((n) => n.id !== selected)); setEdges((eds) => eds.filter((e) => e.source !== selected && e.target !== selected)); setSelected(null); };
  const selectedNode = useMemo(() => nodes.find((n) => n.id === selected), [nodes, selected]);

  return <div className={dark ? 'app dark' : 'app'}>
    <header className="topbar">
      <div className="brand"><div className="brand-mark">P</div><span>PlanWeave</span></div>
      <input className="project-name" value={project} onChange={(e) => setProject(e.target.value)} aria-label="Название проекта" />
      <div className="top-actions">
        <span className="save-status">● Сохранено локально</span>
        <button className="icon-button" onClick={() => setDark((v) => !v)}>{dark ? '☀' : '☾'} Тема</button>
        <button className="share-button" onClick={() => { navigator.clipboard?.writeText(location.href); alert('Ссылка на демо скопирована. Публичный доступ появится после подключения аккаунтов.'); }}>Поделиться</button>
      </div>
    </header>
    <div className="workspace">
      <aside className="sidebar">
        <div className="side-heading">Блоки</div>
        <p className="side-hint">Добавляй элементы на холст и соединяй их.</p>
        {['Задача', 'Условие', 'Заметка', 'Срок', 'Изображение'].map((kind) => <button className="add-block" key={kind} onClick={() => addNode(kind)}><span className="plus">＋</span>{kind}</button>)}
        <div className="sidebar-bottom"><strong>Быстрый старт</strong><p>Выбери блок, перетащи его и соедини с другим блоком за круглые маркеры.</p></div>
      </aside>
      <main className="canvas-wrap">
        <div className="canvas-toolbar"><span>Холст проекта</span><span className="toolbar-note">Перетаскивай · Соединяй · Масштабируй</span></div>
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect} onNodeClick={(_, node) => setSelected(node.id)} onPaneClick={() => setSelected(null)} fitView>
          <Background gap={22} size={1} />
          <Controls />
          <MiniMap pannable zoomable />
        </ReactFlow>
      </main>
      <aside className="inspector">
        <div className="side-heading">Свойства</div>
        {selectedNode ? <>
          <label>Тип блока<select value={selectedNode.data.kind} onChange={(e) => updateSelected('kind', e.target.value)}>{['Задача','Условие','Заметка','Срок','Изображение'].map(k => <option key={k}>{k}</option>)}</select></label>
          <label>Заголовок<input value={selectedNode.data.title} onChange={(e) => updateSelected('title', e.target.value)} /></label>
          <label>Описание<textarea rows="5" value={selectedNode.data.body} onChange={(e) => updateSelected('body', e.target.value)} /></label>
          <button className="delete-button" onClick={deleteSelected}>Удалить блок</button>
        </> : <p className="empty-state">Выбери блок на холсте, чтобы изменить его свойства.</p>}
        <div className="sidebar-bottom"><strong>Сохранение</strong><p>Изменения автоматически сохраняются в этом браузере.</p></div>
      </aside>
    </div>
  </div>;
}
createRoot(document.getElementById('root')).render(<App />);