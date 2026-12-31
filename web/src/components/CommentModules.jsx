import ActionIcon from "./ActionIcon";
import HtmlSelect from "./HtmlSelect";
import { useEffect, useMemo, useRef, useState } from 'react';
import { moduleIds, selectionState, toggleIds, bodyMoveTargets, validateSettings } from '../lib/commentModules.mjs';
import './CommentModules.css';

function IconButton({ label, name, ...props }) {
  return <button type="button" className="module-icon" title={label} aria-label={label} {...props}><ActionIcon name={name} /></button>;
}
function ModuleCheckbox({ label, checked, partial, ...props }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = partial; }, [partial]);
  return <span className="module-check-hit" onClick={e => {
    if (e.target === e.currentTarget && !props.disabled) ref.current?.click();
  }}><input ref={ref} type="checkbox" aria-label={label} checked={checked} {...props} /></span>;
}
function Modal({ title, busy, returnFocus = null, onClose, children }) {
  const ref = useRef(null);
  const stateRef = useRef({ busy, onClose });
  stateRef.current = { busy, onClose };
  useEffect(() => {
    const previous = returnFocus || document.activeElement;
    (ref.current?.querySelector('input:not(:disabled),select:not(:disabled),button:not(:disabled),textarea:not(:disabled)') || ref.current)?.focus({ preventScroll: true });
    return () => {
      const target = previous?.closest?.('details:not([open])')?.querySelector('summary') || previous;
      if (target?.isConnected && !target.closest?.('[hidden]')) target.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    if (busy || !ref.current || ref.current.contains(document.activeElement)) return;
    (ref.current.querySelector('input:not(:disabled),select:not(:disabled),button:not(:disabled),textarea:not(:disabled)') || ref.current).focus({ preventScroll: true });
  }, [busy]);
  useEffect(() => {
    const handleKeyDown = e => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || !ref.current) return;
      if (e.key === 'Escape' && !stateRef.current.busy) {
        e.preventDefault();
        e.stopPropagation();
        stateRef.current.onClose();
        return;
      }
      if (e.key === 'Tab') {
        const controls = [...ref.current.querySelectorAll('button,input,select,textarea,[tabindex]')].filter(n => !n.disabled && n.tabIndex >= 0);
        const first = controls[0], last = controls[controls.length - 1];
        if (!first) { e.preventDefault(); ref.current.focus({ preventScroll: true }); }
        else if (!controls.includes(document.activeElement)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
        else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);
  return <div className="dialog-backdrop" onClick={() => !busy && onClose()}><section className="dialog module-dialog" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref} onClick={e => e.stopPropagation()} onKeyDown={e => {
    if (e.isComposing || e.nativeEvent?.isComposing || e.keyCode === 229 || e.nativeEvent?.keyCode === 229) return;
    e.stopPropagation();
    if (e.key === 'Escape' && !busy) { e.preventDefault(); onClose(); }
    if (e.key === 'Tab') {
      const controls = [...ref.current.querySelectorAll('button,input,select,textarea,[tabindex]')].filter(n => !n.disabled && n.tabIndex >= 0);
      const first = controls[0], last = controls[controls.length - 1];
      if (!first) { e.preventDefault(); ref.current.focus({ preventScroll: true }); }
      else if (!controls.includes(document.activeElement)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }}><h2>{title}</h2>{children}</section></div>;
}

export function ModuleSettingsDialog({ settings, noteId, readError, onSave, onClose }) {
  const [base] = useState(() => settings);
  const override = base.cardOverrides[noteId];
  const [scope, setScope] = useState(override ? 'card' : 'global');
  const [globalDraft, setGlobalDraft] = useState(() => ({ profileId: base.defaultProfileId, includeTitle: base.includeTitle }));
  const [cardDraft, setCardDraft] = useState(() => override || globalDraft);
  const [profiles, setProfiles] = useState(base.profiles);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const { profileId, includeTitle } = scope === 'global' ? globalDraft : cardDraft;
  const setChoice = scope === 'global' ? setGlobalDraft : setCardDraft;
  const profile = profiles.find(p => p.id === profileId);
  const updateProfile = patch => setProfiles(items => items.map(p => p.id === profileId ? { ...p, ...patch } : p));
  const conflict = base.revision !== settings.revision;
  const save = async reset => {
    if (busy || readError || conflict) return;
    setBusy(true); setError('');
    try {
      let next;
      if (reset) {
        const cardOverrides = { ...base.cardOverrides };
        delete cardOverrides[noteId];
        next = { ...base, cardOverrides };
      } else if (scope === 'global') {
        next = { ...base, profiles, defaultProfileId: profileId, includeTitle };
      } else {
        next = { ...base, profiles, cardOverrides: { ...base.cardOverrides, [noteId]: cardDraft } };
      }
      await onSave(validateSettings(next), base.revision);
      onClose();
    } catch (e) { setError(e.message || String(e)); } finally { setBusy(false); }
  };
  return <Modal title="模块划分" busy={busy} onClose={onClose}>
    <p>当前卡片可单独选方案。修改方案规则会影响所有使用它的卡片。</p>
    {(readError || conflict) ? <p className="dialog-error" role="alert">{readError || '模块配置已变化，请取消后重新打开设置。'}</p> : null}
    <label>设置范围<HtmlSelect value={scope} disabled={busy} onChange={e => setScope(e.target.value)}><option value="global">全局默认</option><option value="card">当前卡片</option></HtmlSelect></label>
    <label className="module-inline-label"><input type="checkbox" checked={includeTitle} disabled={busy} onChange={e => setChoice({ profileId, includeTitle: e.target.checked })} />选择整个模块时也选中标题</label>
    <label>划分方案<HtmlSelect value={profileId} disabled={busy} onChange={e => setChoice({ profileId: e.target.value, includeTitle })}>{profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</HtmlSelect></label>
    <fieldset disabled={busy}><legend>方案规则（所有使用此方案的卡片）</legend>
      {['html','nested','text'].includes(profile.mode) ? <><label>匹配方式<HtmlSelect value={profile.match} onChange={e => updateProfile({ match: e.target.value })}><option value="all">全部匹配</option><option value="exact">精确匹配</option><option value="prefix">前缀匹配</option><option value="contains">包含匹配</option></HtmlSelect></label>
      {profile.match !== 'all' ? <label>匹配文本<input value={profile.value} maxLength={2000} onChange={e => updateProfile({ value: e.target.value })} /></label> : null}</> : null}
      {['markdown','nested'].includes(profile.mode) ? <div className="module-levels">标题级别{[1,2,3,4,5,6].map(level => <label key={level}><input type="checkbox" checked={profile.levels.includes(level)} onChange={e => updateProfile({ levels: e.target.checked ? [...profile.levels, level].sort() : profile.levels.filter(n => n !== level) })} />H{level}</label>)}<p>也能识别 HtmlMD 标题。</p></div> : null}
    </fieldset>
    {scope === 'global' && override ? <p>当前卡片有单独设置，更改全局默认不会影响它。</p> : null}
    {error ? <p className="dialog-error" role="alert">{error}</p> : null}
    {profiles !== base.profiles && <p>保存后，修改过的规则将影响所有使用相应方案的卡片。</p>}
    <div className="dialog-actions"><button type="button" className="secondary" disabled={busy} onClick={onClose}>取消</button>{override ? <button type="button" className="secondary" disabled={busy || !!readError || conflict} onClick={() => save(true)}>恢复全局默认</button> : null}<button type="button" className="primary" disabled={busy || !!readError || conflict} onClick={() => save(false)}>{busy ? '保存中…' : '保存'}</button></div>
  </Modal>;
}

export function ModuleCommentList({ tree, comments, visibleComments, matchingComments, selected, includeTitle, hidden, onHide, onSelect, loading, foldSupported, onFold, onAction, onModalOpen, onModalChange, children }) {
  const rows = new Map(visibleComments.map((c,i) => [c.index, children[i]]));
  const matching = useMemo(() => new Set(matchingComments.map(c => c.index)), [matchingComments]);
  useEffect(() => {
    const closeMenusOutside = event => {
      document.querySelectorAll('.module-menu[open]').forEach(menu => {
        if (!menu.contains(event.target)) menu.open = false;
      });
    };
    const closeMenusOnEscape = event => {
      if (event.isComposing || event.keyCode === 229 || event.key !== 'Escape') return;
      const openMenus = [...document.querySelectorAll('.module-menu[open]')];
      if (!openMenus.length) return;
      event.preventDefault();
      event.stopPropagation();
      const activeMenu = openMenus.find(menu => menu.contains(document.activeElement)) || openMenus[0];
      openMenus.forEach(menu => { menu.open = false; });
      activeMenu?.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', closeMenusOutside);
    document.addEventListener('touchstart', closeMenusOutside, { passive: true });
    document.addEventListener('click', closeMenusOutside);
    document.addEventListener('keydown', closeMenusOnEscape, true);
    return () => {
      document.removeEventListener('pointerdown', closeMenusOutside);
      document.removeEventListener('touchstart', closeMenusOutside);
      document.removeEventListener('click', closeMenusOutside);
      document.removeEventListener('keydown', closeMenusOnEscape, true);
    };
  }, []);
  // Selection changes only affect checkboxes. Structural move/fold plans and
  // comment lookups are reused until the comments or module layout changes.
  const plans = useMemo(() => {
    const byIndex = new Map(comments.map(c => [c.index, c]));
    const positions = new Map(comments.map((c, position) => [c.index, position]));
    return new Map((tree?.flat || []).map(node => {
      const ids = moduleIds(node, comments, tree.titleIds, includeTitle);
      const move = tree.movesById.get(node.id);
      const contents = [...node.items.map(c => ({ start: positions.get(c.index), index: c.index })), ...node.children.map(child => ({ start: child.start, child }))];
      if (node.titleId !== null) contents.push({ start: node.start, index: node.titleId });
      return [node.id, {
        ids, hiddenCount: ids.filter(i => !matching.has(i)).length,
        folded: ids.length > 0 && ids.every(i => byIndex.get(i)?.collapsed === true),
        enabledFold: foldSupported && ids.length <= 200 && ids.every(i => byIndex.get(i)?.capabilities?.canSetCollapsed),
        canMoveUp: !!move?.up, canMoveDown: !!move?.down,
        hasBody: moduleIds(node, comments, tree.titleIds, false).length > 0,
        hasMatch: comments.slice(node.start, node.end).some(c => matching.has(c.index)),
        contents: contents.sort((a, b) => a.start - b.start),
      }];
    }));
  }, [tree, comments, includeTitle, matching, foldSupported]);
  const [action, setAction] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [target, setTarget] = useState(''), [title, setTitle] = useState(''), [remove, setRemove] = useState(false);
  const onModalChangeRef = useRef(onModalChange);
  onModalChangeRef.current = onModalChange;
  useEffect(() => {
    onModalChangeRef.current?.(Boolean(action));
    return () => { if (action) onModalChangeRef.current?.(false); };
  }, [action]);
  const open = (kind,node,returnFocus = null) => { onModalOpen?.(); setAction({ kind,node,returnFocus }); setTitle(node.title); setRemove(false); setError(''); setTarget(''); };
  const bodyIndices = useMemo(() => action?.kind === 'body' ? moduleIds(action.node, comments, tree.titleIds, false) : [], [action, comments, tree]);
  const targets = useMemo(() => bodyIndices.length ? bodyMoveTargets(tree, comments, bodyIndices) : [], [tree, comments, bodyIndices]);
  const submit = async () => {
    setBusy(true); setError('');
    try { await onAction(action.kind, { moduleId: action.node.id, indices: bodyIndices, targetId: target || targets[0]?.id, title, removeOriginal: remove }); setAction(null); }
    catch (e) { setError(e.message || String(e)); } finally { setBusy(false); }
  };
  const renderNode = node => {
    const { ids, hiddenCount, folded, enabledFold, canMoveUp, canMoveDown, contents, hasBody, hasMatch } = plans.get(node.id);
    const state = selectionState(ids, selected);
    const closed = hidden.has(node.id);
    return <section className="comment-module" id={node.id} key={node.id}>
      <header className="comment-module-head" data-closed={closed ? 'true' : undefined}>
        <IconButton label={`${closed ? '显示' : '隐藏'}模块内容：${node.title}`} aria-expanded={!closed} aria-controls={`${node.id}-content`} onClick={() => onHide(node.id)} name="folder" />
        {state.checked ? <button type="button" className="comment-fold-button module-comment-fold" aria-expanded={!folded} aria-label={`${folded ? '展开' : '折叠'}模块评论：${node.title}`} title={enabledFold ? `${folded ? '展开' : '折叠'}模块内所选评论（包含筛选隐藏成员）` : '宿主未支持折叠，或超过 200 条评论'} disabled={loading || !enabledFold} onClick={() => onFold(ids,!folded)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg></button> : null}
        <ModuleCheckbox label={`选择模块：${node.title}${includeTitle ? '（含标题）' : '（仅正文）'}`} checked={state.checked} partial={state.partial} disabled={loading || !ids.length} onChange={() => onSelect(toggleIds(selected,ids),hiddenCount)} />
        <strong className="comment-module-title" title={node.title}>{node.title}</strong><span className="module-count" title={`模块共 ${node.end-node.start} 条评论`}>{node.end-node.start}</span>
        {hiddenCount ? <span className="module-hidden-count" title="整组选中时也会选中被筛选隐藏的评论">隐藏 {hiddenCount}</span> : null}
        <IconButton label={`上移模块：${node.title}`} disabled={loading || !canMoveUp} onClick={() => onAction('reorder',{moduleId:node.id,direction:'up'}).catch(() => {})} name="arrow-up" />
        <IconButton label={`下移模块：${node.title}`} disabled={loading || !canMoveDown} onClick={() => onAction('reorder',{moduleId:node.id,direction:'down'}).catch(() => {})} name="arrow-down" />
        <details className="module-menu" onToggle={e => {
          if (e.currentTarget.open) {
            document.querySelectorAll('.module-menu[open]').forEach(menu => { if (menu !== e.currentTarget) menu.open = false; });
          }
        }}><summary aria-label={`模块操作：${node.title}`} title="模块操作">⋯</summary><div><button type="button" disabled={loading || !hasBody} onClick={e => { const details = e.currentTarget.closest('details'); details.open=false; open('body',node,details.querySelector('summary')); }}>移动正文</button><button type="button" disabled={loading || !ids.length} onClick={e => { const details = e.currentTarget.closest('details'); details.open=false; open('extract',node,details.querySelector('summary')); }}>提取为子卡片</button></div></details>
      </header>
      <div id={`${node.id}-content`} hidden={closed}>
        {closed ? null : contents.map((item,i) => item.child ? renderNode(item.child) : (rows.has(item.index) ? <div key={`row-${i}`}>{rows.get(item.index)}</div> : null))}
        {node.items.length === 0 && node.children.length === 0 ? <p className="module-empty">模块正文为空</p> : !hasMatch ? <p className="module-empty">当前筛选条件下没有可见的模块内容</p> : null}
      </div>
      {closed ? <p className="module-empty">模块内容已隐藏 · {node.end-node.start} 条评论</p> : null}
    </section>;
  };
  if (!tree) return <>{children}</>;
  return <>{tree.roots.map(renderNode)}{action ? <Modal title={action.kind === 'body' ? '移动模块正文' : '提取模块为子卡片'} busy={busy} returnFocus={action.returnFocus} onClose={() => setAction(null)}>
    {action.kind === 'body' ? <><p>移动完整正文到目标模块末尾；当前模块与子模块的结构标题保留。</p><label>目标模块<HtmlSelect value={target || targets[0]?.id || ''} disabled={busy || !targets.length} onChange={e => setTarget(e.target.value)}>{targets.map(n => <option key={n.id} value={n.id}>{`${'　'.repeat(n.depth)}${n.title}（#${n.start}）`}</option>)}</HtmlSelect></label>{!targets.length ? <p>没有可接收正文的其他模块。</p> : null}</> : <><label>子卡片标题<input value={title} disabled={busy} onChange={e => setTitle(e.target.value)} /></label><label className="module-inline-label"><input type="checkbox" checked={remove} disabled={busy} onChange={e => setRemove(e.target.checked)} />提取后删除原内容</label><p>提取范围遵循当前标题选择设置，包含筛选隐藏成员。</p></>}
    {error ? <p className="dialog-error" role="alert">{error}</p> : null}<div className="dialog-actions"><button type="button" className="secondary" disabled={busy} onClick={() => setAction(null)}>取消</button><button type="button" className="primary" disabled={busy || loading || (action.kind==='body' && !targets.length)} onClick={submit}>{busy ? '处理中…' : '确认'}</button></div>
  </Modal> : null}</>;
}
