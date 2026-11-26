'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef, useState, PointerEvent as ReactPointerEvent } from 'react';
import { apiFetch } from './api';
import './studio.css';

type Mode = 'local' | 'tone' | 'room';
type Region = {x: number; y: number; w: number; h: number; note: string};
type Draft = {local_regions: Region[]; room_regions: Region[]; local_note: string; tone_note: string; room_note: string; tone: string; style: string; viewpoint: string};
type Version = {id: string; parent_id: string | null; kind: string; label: string; thumbnail: string; metadata: {instruction?: string; mode?: Mode}};
type Project = {id: string; title: string; versions: Version[]};
type Summary = {id: string; title: string; version_count: number};
export type StudioInput = {image: string; mime?: string; title?: string; context?: string};
export type StudioHandle = {importImage: (input: StudioInput, show?: boolean) => Promise<void>};
const emptyDraft = (): Draft => ({local_regions: [], room_regions: [], local_note: '', tone_note: '', room_note: '', tone: 'warm', style: 'keep', viewpoint: 'entry'});
const modeNames: Record<Mode, string> = {local: '局部修正', tone: '风格色调', room: '房间 3D'};
const uri = (image: string) => `data:image/png;base64,${image}`;
async function json(path: string, method = 'GET', body?: unknown) {
  return (await apiFetch(path, {method, ...(body ? {headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : {})})).json();
}
function download(image: string, name: string) {
  const link = document.createElement('a'); link.href = uri(image); link.download = name.replace(/[<>:"/\\|?*]/g, '_') + '.png'; link.click();
}

export const ImageStudio = forwardRef<StudioHandle, {externalBusy: boolean; onBusy: (busy: boolean) => void}>(function ImageStudio({externalBusy, onBusy}, ref) {
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<Summary[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [active, setActive] = useState<Version | null>(null);
  const [image, setImage] = useState('');
  const [parentImage, setParentImage] = useState('');
  const [mode, setMode] = useState<Mode>('local');
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [zoom, setZoom] = useState(100);
  const [compare, setCompare] = useState(false);
  const [drawing, setDrawing] = useState<Region | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const start = useRef<{x: number; y: number} | null>(null);
  const drawingRef = useRef<Region | null>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const cache = useRef(new Map<string, {project: string; version: string}>());
  const busyRef = useRef(false);
  const regions = mode === 'room' ? draft.room_regions : draft.local_regions;
  const locked = busy || loading || externalBusy;

  useEffect(() => { json('/studio/projects').then(setProjects).catch(() => {}); }, []);
  useEffect(() => { onBusy(busy || loading); }, [busy, loading, onBusy]);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden'; dialog.current?.focus();
    return () => { document.body.style.overflow = overflow; previous?.focus(); };
  }, [open]);

  async function refreshProjects() { setProjects(await json('/studio/projects')); }
  function editDraft(patch: Partial<Draft>) { setDraft(d => ({...d, ...patch})); setDirty(true); setNotice(''); }
  async function saveDraft() {
    if (active && dirty) {
      await json(`/studio/versions/${active.id}/draft`, 'PUT', draft);
      setDirty(false);
    }
  }
  async function loadVersion(p: Project, id: string) {
    const version = p.versions.find(v => v.id === id);
    if (!version) throw new Error('图片版本不存在，请刷新项目。');
    const data = await json(`/studio/versions/${id}`);
    setProject(p); setActive(version); setImage(data.image_base64); setDraft({...emptyDraft(), ...data.draft});
    setDirty(false); setCompare(false); setParentImage(''); setDrawing(null); setSelected(null); setZoom(100);
    if (version.kind === 'perspective') setMode('local');
    cache.current.set(data.image_base64, {project: p.id, version: id});
    if (version.parent_id) {
      const parent = await json(`/studio/versions/${version.parent_id}`);
      setParentImage(parent.image_base64);
    }
  }
  async function openProject(id: string, versionId?: string) {
    if (busyRef.current) return;
    setLoading(true); setError(''); setNotice('');
    try {
      await saveDraft();
      const p: Project = await json(`/studio/projects/${id}`);
      await loadVersion(p, versionId || p.versions[p.versions.length-1].id);
    } catch (e) { setError(e instanceof Error ? e.message : '读取项目失败'); }
    finally { setLoading(false); }
  }
  async function importImage(input: StudioInput, show = true) {
    if (busyRef.current || loading) return;
    if (show) setOpen(true);
    setLoading(true); setError('');
    try {
      await saveDraft();
      const known = cache.current.get(input.image);
      const result = known ? {project_id: known.project, version_id: known.version} : await json('/studio/projects', 'POST', {image_base64: input.image, image_mime_type: input.mime || 'image/png', title: input.title || '房间设计方案', context: input.context || ''});
      const p: Project = await json(`/studio/projects/${result.project_id}`);
      await loadVersion(p, known && project?.id === p.id && active ? active.id : result.version_id); await refreshProjects();
      cache.current.set(input.image, {project: p.id, version: result.version_id});
      setNotice('原始方案已保存，可随时继续编辑。');
    } catch (e) { setError(e instanceof Error ? e.message : '图片保存失败，请下载原图后重试。'); }
    finally { setLoading(false); }
  }
  useImperativeHandle(ref, () => ({importImage}));

  async function close() {
    if (locked) return;
    setLoading(true);
    try { await saveDraft(); setOpen(false); }
    catch (e) { setError(e instanceof Error ? e.message : '标注保存失败，请重试。'); }
    finally { setLoading(false); }
  }
  function coordinates(event: ReactPointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return {x: Math.max(0, Math.min(1, (event.clientX-rect.left)/rect.width)), y: Math.max(0, Math.min(1, (event.clientY-rect.top)/rect.height))};
  }
  function pointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (locked || mode === 'tone' || compare || event.button !== 0) return;
    if (mode === 'local' && regions.length >= 12) {setError('最多可同时选择 12 个区域。'); return;}
    event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
    start.current = coordinates(event); drawingRef.current = null; setDrawing(null); setError('');
  }
  function pointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (!start.current) return;
    const point = coordinates(event), a = start.current;
    const next = {x: Math.min(a.x, point.x), y: Math.min(a.y, point.y), w: Math.abs(a.x-point.x), h: Math.abs(a.y-point.y), note: ''};
    drawingRef.current = next; setDrawing(next);
  }
  function pointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    if (!start.current) return;
    pointerMove(event);
    const next = drawingRef.current;
    start.current = null; drawingRef.current = null; setDrawing(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (!next || next.w < .01 || next.h < .01) {setError('选区太小，请拖动框选完整物体或房间。'); return;}
    if (mode === 'room') {editDraft({room_regions: [next]}); setSelected(0);}
    else {editDraft({local_regions: [...regions, next]}); setSelected(regions.length);}
  }
  function updateRegions(value: Region[]) { editDraft(mode === 'room' ? {room_regions: value} : {local_regions: value}); }
  function fit() {
    if (!imageRef.current || !viewport.current) return;
    const img = imageRef.current, v = viewport.current;
    setZoom(Math.min(100, Math.max(25, (v.clientHeight-40) / (v.clientWidth-40) * img.naturalWidth / img.naturalHeight * 100)));
  }
  async function generate() {
    if (!active || !project || busyRef.current || loading) return;
    const note = draft[`${mode}_note`];
    if (mode === 'local' && (!regions.length || (!note.trim() && !regions.some(r => r.note.trim())))) {setError('请先框选区域，并填写整体要求或区域备注。'); return;}
    if (mode === 'room' && regions.length !== 1) {setError('请框选一个完整房间。'); return;}
    if (mode === 'tone' && draft.tone === 'keep' && draft.style === 'keep' && !note.trim()) {setError('请选择色调、风格或填写修改说明。'); return;}
    busyRef.current = true; setBusy(true); setError(''); setNotice('');
    try {
      await saveDraft();
      const response = await json(`/studio/versions/${active.id}/edit`, 'POST', {request_id: crypto.randomUUID(), mode, instruction: note, regions: mode === 'tone' ? [] : regions, tone: draft.tone, style: draft.style, viewpoint: draft.viewpoint});
      const p: Project = await json(`/studio/projects/${response.project_id}`);
      await loadVersion(p, response.version_id); await refreshProjects();
      setNotice('新版本已保存。可与来源对比，也可在这个版本上继续修改。');
    } catch (e) {setError(e instanceof Error ? e.message : '生成失败，原版本已保留。');}
    finally {busyRef.current = false; setBusy(false);}
  }
  function trapFocus(event: React.KeyboardEvent) {
    if (event.key === 'Escape') {event.preventDefault(); void close();}
    if (event.key !== 'Tab') return;
    const elements = dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),[tabindex="0"]');
    if (!elements?.length) return;
    const first = elements[0], last = elements[elements.length-1];
    if (event.shiftKey && document.activeElement === first) {event.preventDefault(); last.focus();}
    else if (!event.shiftKey && document.activeElement === last) {event.preventDefault(); first.focus();}
  }

  return <>
    <section className="studio-entry">
      <div><span className="studio-eyebrow">DESIGN STUDIO</span><h2>让方案，一步步更接近想法</h2><p>多区域修正 · 风格色调 · 房间 3D 效果图 · 本机版本留存</p></div>
      <button className="studio-primary" type="button" data-testid="studio-open" disabled={locked} onClick={() => {setOpen(true); void refreshProjects().catch(() => setError('无法读取项目，请检查本地服务。'));}}>进入图片工作台 <span aria-hidden>↗</span></button>
      {!open && error && <p role="alert" className="studio-error">{error}</p>}
      {!open && notice && <p className="studio-muted">{notice}</p>}
    </section>
    {open && <div className="studio-overlay">
      <div className="studio-dialog" role="dialog" aria-modal="true" aria-labelledby="studio-title" tabIndex={-1} ref={dialog} onKeyDown={trapFocus}>
        <header className="studio-header">
          <div><span className="studio-eyebrow">TIANDA / IMAGE STUDIO</span><h2 id="studio-title">{project?.title || '图片编辑工作台'}</h2><p>{active ? `V${(project?.versions.findIndex(v => v.id === active.id) ?? 0)+1} · ${active.label} · ${active.kind === 'perspective' ? '房间透视效果图' : '布局方案'}` : '导入一张已有方案，或从生成图片进入'}</p></div>
          <div className="studio-actions">
            {active && <button disabled={locked} onClick={() => download(image, `${project?.title}-V${(project?.versions.findIndex(v => v.id === active.id) ?? 0)+1}`)}>下载 PNG</button>}
            <button className="studio-close" aria-label="关闭图片工作台" disabled={locked} onClick={() => void close()}>✕</button>
          </div>
        </header>
        <div className="studio-projectbar">
          <label>项目 <select aria-label="已保存的项目" value={project?.id || ''} disabled={locked} onChange={e => void openProject(e.target.value)}><option value="" disabled>选择已保存的方案</option>{projects.map(p => <option key={p.id} value={p.id}>{p.title} · {p.version_count} 个版本</option>)}</select></label>
          <button disabled={locked} onClick={() => fileInput.current?.click()}>＋ 导入已有图片</button>
          <button disabled={locked} onClick={() => {if (project) void openProject(project.id); void refreshProjects().catch(() => setError('读取版本失败，请稍后重试。'));}}>刷新版本</button>
          <span className="studio-save-status">{busy ? '生成中，请稍候…' : loading ? '正在读取…' : dirty ? '标注尚未保存' : '已保存在本机'}</span>
          <input ref={fileInput} type="file" data-testid="studio-file" className="studio-hidden" accept="image/png,image/jpeg,image/webp" onChange={async e => {
            const file = e.target.files?.[0]; e.target.value = '';
            if (!file) return;
            if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 10*1024*1024) {setError('请导入 10 MB 以内的 PNG、JPEG 或 WebP 图片。'); return;}
            const reader = new FileReader(); reader.onerror = () => setError('图片读取失败。');
            reader.onload = () => void importImage({image: String(reader.result).split(',')[1], mime: file.type, title: file.name.replace(/\.[^.]+$/, '')}); reader.readAsDataURL(file);
          }}/>
        </div>
        {error && <div role="alert" className="studio-banner studio-error">{error}</div>}
        {notice && <div role="status" className="studio-banner studio-success">{notice}</div>}
        {!active ? <div className="studio-empty"><div className="studio-empty-mark">▧</div><h3>从一张方案图开始</h3><p>生成的俯瞰图可以在这里标注、修正和延伸。<br/>也可以导入以前保存的方案图，继续你的设计。</p><button className="studio-primary" disabled={locked} onClick={() => fileInput.current?.click()}>导入方案图片</button></div> : <div className="studio-layout">
          <aside className="studio-history" aria-label="图片版本记录">
            <div className="studio-section-title">版本记录 <span>{project?.versions.length}</span></div>
            {project?.versions.map((v, index) => <button key={v.id} className={`studio-version ${v.id === active.id ? 'is-active' : ''}`} disabled={locked} onClick={() => void openProject(project.id, v.id)} data-testid={`version-${index+1}`}>
              <img src={uri(v.thumbnail)} alt={`版本 ${index+1} ${v.label}`} draggable={false}/><strong>V{index+1} <span>{v.label}</span></strong><small>{v.parent_id ? `源自 V${project.versions.findIndex(p => p.id === v.parent_id)+1}` : '保留的原始图'}{v.kind === 'perspective' ? ' · 透视' : ''}</small>
            </button>)}
          </aside>
          <section className="studio-stage">
            <div className="studio-toolbar"><span>{compare ? '正在查看来源版本' : mode === 'tone' ? '整体调整 · 保留布局' : mode === 'room' ? '拖动框选一个完整房间' : `拖动添加选区 · 已选 ${regions.length}/12`}</span><div>
              <button aria-label="缩小图片" onClick={() => setZoom(z => Math.max(25, z-25))}>−</button><span>{Math.round(zoom)}%</span><button aria-label="放大图片" onClick={() => setZoom(z => Math.min(250,z+25))}>＋</button><button onClick={fit}>适应</button>
            </div></div>
            <div className="studio-viewport" ref={viewport}>
              <div className="studio-canvas" style={{width: `${zoom}%`}}>
                <img ref={imageRef} src={uri(compare && parentImage ? parentImage : image)} alt="当前设计版本" draggable={false} onLoad={() => {}}/>
                {!compare && mode !== 'tone' && <svg aria-label="在图片上拖动框选区域" data-testid="selection-canvas" viewBox="0 0 1000 1000" preserveAspectRatio="none" className={`studio-selection ${locked ? 'is-locked' : ''}`} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={() => {start.current=null; drawingRef.current=null; setDrawing(null);}}>
                  {[...regions, ...(drawing ? [drawing] : [])].map((r,i) => <g key={i}><rect x={r.x*1000} y={r.y*1000} width={r.w*1000} height={r.h*1000} fill={mode==='room' ? '#f59e0b25' : '#38bdf830'} stroke={selected===i ? '#ffffff' : mode==='room' ? '#fbbf24' : '#38bdf8'} strokeWidth="2" vectorEffect="non-scaling-stroke"/><text x={r.x*1000+8} y={r.y*1000+28} fill="white" stroke="#0f172a" strokeWidth="3" paintOrder="stroke" fontSize="22" fontWeight="700">{i+1}</text></g>)}
                </svg>}
              </div>
              {loading && <div className="studio-loading">正在读取版本…</div>}
            </div>
            <div className="studio-stage-footer"><span>{active.metadata.instruction || '原图与每次修改均独立保留，可从任意版本继续。'}</span>{parentImage && <button onPointerDown={() => setCompare(true)} onPointerUp={() => setCompare(false)} onPointerLeave={() => setCompare(false)} onKeyDown={e => {if (e.key===' ') setCompare(true);}} onKeyUp={() => setCompare(false)} onBlur={() => setCompare(false)}>按住对比来源</button>}</div>
          </section>
          <aside className="studio-inspector">
            <div className="studio-tabs" role="tablist" aria-label="编辑模式">{(['local','tone','room'] as Mode[]).map(m => <button key={m} role="tab" aria-selected={mode===m} disabled={locked || (m==='room' && active.kind==='perspective')} onClick={() => {setMode(m); setSelected(null); setError('');}}>{modeNames[m]}</button>)}</div>
            <div className="studio-controls">
              <div className="studio-step">{mode === 'local' ? '01 / 标注要修正的部分' : mode === 'tone' ? '02 / 调整整体视觉' : '03 / 从平面走入房间'}</div>
              <h3>{mode === 'local' ? '哪里需要再改一下？' : mode === 'tone' ? '保留布局，换种氛围' : '选一个房间，看见空间'}</h3>
              <p className="studio-help">{mode === 'local' ? '可连续框选多个区域，分别备注。选区外像素保持不变，建议稍微框大以容纳完整物体。' : mode === 'tone' ? '只修改色调、材质或视觉风格，要求模型保留房间结构和家具位置。' : '框选一个完整房间，生成单张室内透视效果图。它将另存为新版本，不会替换俯瞰图。'}</p>
              {mode !== 'tone' && <>
                <div className="studio-selection-actions"><button disabled={locked || !regions.length} onClick={() => updateRegions(regions.slice(0,-1))}>撤销选区</button><button disabled={locked || !regions.length} onClick={() => {updateRegions([]); setSelected(null);}}>清空选区</button></div>
                {!regions.length && <div className="studio-region-empty">在左侧图片上按住鼠标拖动框选</div>}
                {regions.map((r,i) => <div className={`studio-region ${selected===i ? 'is-active' : ''}`} key={i}><div><button onClick={() => setSelected(i)}>区域 {i+1}</button><button aria-label={`删除区域 ${i+1}`} disabled={locked} onClick={() => updateRegions(regions.filter((_,index) => index!==i))}>删除</button></div>{mode==='local' && <textarea aria-label={`区域 ${i+1} 修改备注`} disabled={locked} maxLength={600} value={r.note} onChange={e => updateRegions(regions.map((item,index) => index===i ? {...item,note:e.target.value} : item))} placeholder="例如：把画歪的衣柜改为贴墙的竖直衣柜"/>}</div>)}
              </>}
              {mode === 'tone' && <><label>色调<select aria-label="目标色调" disabled={locked} value={draft.tone} onChange={e => editDraft({tone:e.target.value})}><option value="keep">保持原色调</option><option value="warm">暖色 · 温润舒适</option><option value="cool">冷色 · 清爽克制</option><option value="neutral">中性 · 自然日光</option></select></label><label>风格与表达<select aria-label="目标风格" disabled={locked} value={draft.style} onChange={e => editDraft({style:e.target.value})}><option value="keep">保留现有风格</option><option value="modern">现代简约</option><option value="cream">奶油风格</option><option value="chinese">新中式</option><option value="industrial">工业风格</option>{active.kind!=='perspective' && <><option value="high_end_3d">高级 3D 俯瞰表达</option><option value="simple_layout">简洁平面表达</option><option value="cad_like">CAD 风格表达</option></>}</select></label></>}
              {mode === 'room' && <label>观看方向<select aria-label="房间观看方向" disabled={locked} value={draft.viewpoint} onChange={e => editDraft({viewpoint:e.target.value})}><option value="entry">从入口看向房间内部</option><option value="window">从窗边看向室内</option><option value="corner">从角落展示两面墙</option></select></label>}
              <label>{mode === 'local' ? '整体修改要求' : '补充说明'}<textarea aria-label={`${modeNames[mode]}说明`} disabled={locked} value={draft[`${mode}_note`]} maxLength={2500} onChange={e => editDraft({[`${mode}_note`]:e.target.value})} placeholder={mode==='local' ? '例如：只修正标注区域，保持其他家具和门窗不变。' : mode==='tone' ? '例如：去掉橙黄色灯光，木材保留原色，整体更清爽。' : '例如：展示床头墙和衣柜，日光自然，不增加家具。'}/></label>
              <button className="studio-save" disabled={locked || !dirty} onClick={async () => {setLoading(true); try {await saveDraft(); setNotice('标注与备注已保存，下次打开可继续。');} catch(e) {setError(e instanceof Error ? e.message : '保存失败');} finally {setLoading(false);}}}>保存标注与备注</button>
              <button className="studio-primary studio-generate" data-testid="studio-generate" disabled={locked} onClick={() => void generate()}>{busy ? '正在生成新版本…' : mode==='local' ? '生成局部修正版' : mode==='tone' ? '生成风格色调版本' : '生成房间 3D 效果图'}</button>
              <p className="studio-footnote">每次点击生成会产生 API 用量。失败保留原图；超时后可先刷新版本记录。{mode==='room' ? '透视图依据平面推测，需核对实际尺寸，不是可编辑三维模型。' : ''}</p>
            </div>
          </aside>
        </div>}
      </div>
    </div>}
  </>;
});
