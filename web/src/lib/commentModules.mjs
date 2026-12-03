// Shared rules: every native comment remains indivisible. Keep this file free of imports.
export const PRESETS = [
  { id: 'html', name: 'HTML 字段', mode: 'html', match: 'all', value: '', levels: [1, 2, 3, 4, 5, 6] },
  { id: 'markdown', name: 'Markdown 章节', mode: 'markdown', match: 'all', value: '', levels: [1, 2, 3, 4, 5, 6] },
  { id: 'nested', name: 'HTML＋Markdown', mode: 'nested', match: 'all', value: '', levels: [1, 2, 3, 4, 5, 6] },
  { id: 'text', name: '指定文本', mode: 'text', match: 'prefix', value: '模块：', levels: [1, 2, 3, 4, 5, 6] },
];

export function plainText(value = '') {
  return String(value).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]*>/g, '').replace(/&#(x[\da-f]+|\d+);/gi, (_, n) => {
      const code = n[0].toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : Number(n);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }).replace(/&(?:nbsp|amp|lt|gt|quot|apos);/g, s => ({ '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" }[s])).trim();
}

export function effectiveSettings(settings, noteId) {
  const override = Object.prototype.hasOwnProperty.call(settings.cardOverrides, noteId) ? settings.cardOverrides[noteId] : null;
  return {
    profile: settings.profiles.find(p => p.id === (override?.profileId || settings.defaultProfileId)) || settings.profiles[0],
    includeTitle: override?.includeTitle ?? settings.includeTitle,
    overridden: !!override,
  };
}

export function matches(text, profile) {
  if (profile.match === 'all') return true;
  const value = profile.value.trim();
  if (!value) return false;
  if (profile.match === 'exact') return text === value;
  if (profile.match === 'prefix') return text.startsWith(value);
  return text.includes(value);
}

const MARKDOWN_TYPES = ['markdownComment', 'mergedMarkdownComment', 'markdownLinkComment'];
const TEXT_TYPES = ['textComment', 'mergedTextComment', 'tagComment', 'blankTextComment'].concat(MARKDOWN_TYPES);

function heading(comment, profile) {
  if (!MARKDOWN_TYPES.includes(comment.type)) return null;
  const firstLine = String(comment.text || '').trim().split(/\r?\n/)[0];
  const markdown = firstLine.match(/^(#{1,6})\s+(.+?)\s*#*$/);
  if (markdown && profile.levels.includes(markdown[1].length)) return { rank: markdown[1].length, title: markdown[2] };
  const htmlmd = firstLine.replace(/^-\s+/, '').match(/^<span\b[^>]*\bid=["'](method|level[1-5])["'][^>]*>([\s\S]*?)<\/span>/i);
  if (!htmlmd) return null;
  const rank = htmlmd[1].toLowerCase() === 'method' ? 0 : Number(htmlmd[1].slice(5));
  return (rank === 0 || profile.levels.includes(rank)) ? { rank, title: plainText(htmlmd[2]) || htmlmd[1] } : null;
}

export function buildModules(comments, profile) {
  const roots = [], flat = [], stack = [];
  const titleIds = new Set();
  const movesById = new Map(), lastSibling = new Map();
  let loose = null;
  const endAt = position => { while (stack.length) stack.pop().end = position; };
  for (let i = 0; i < comments.length; i++) {
    const comment = comments[i];
    let marker = null;
    if (['html', 'nested'].includes(profile.mode) && comment.type === 'HtmlComment' && matches(plainText(comment.htmlText || comment.text), profile)) {
      marker = { rank: -1, title: plainText(comment.htmlText || comment.text) || '空标题' };
    } else if (profile.mode === 'text' && TEXT_TYPES.includes(comment.type) && matches(plainText(comment.htmlText || comment.text), profile)) {
      const text = plainText(comment.htmlText || comment.text);
      marker = { rank: -1, title: (profile.match === 'prefix' ? text.slice(profile.value.trim().length).trim() : text) || '未命名模块' };
    } else if (['markdown', 'nested'].includes(profile.mode)) marker = heading(comment, profile);
    if (marker) {
      while (stack.length && stack[stack.length - 1].rank >= marker.rank) stack.pop().end = i;
      if (loose) { loose.end = i; loose = null; }
      const parent = stack[stack.length - 1] || null;
      const node = { id: `module-${comment.index}`, titleId: comment.index, title: marker.title, rank: marker.rank, start: i, end: comments.length, parentId: parent?.id || null, children: [], items: [], depth: parent ? parent.depth + 1 : 0 };
      const group = `${node.parentId || ''}:${node.rank}`;
      const up = lastSibling.get(group);
      movesById.set(node.id, { node, up, down: null });
      if (up) movesById.get(up.id).down = node;
      lastSibling.set(group, node);
      (parent ? parent.children : roots).push(node);
      flat.push(node); stack.push(node); titleIds.add(comment.index);
    } else {
      let node = stack[stack.length - 1];
      if (!node) {
        if (!loose) {
          loose = { id: 'module-ungrouped', titleId: null, title: '未分组', rank: -2, start: i, end: comments.length, parentId: null, children: [], items: [], depth: 0 };
          roots.push(loose); flat.push(loose);
        }
        node = loose;
      }
      node.items.push(comment);
    }
  }
  endAt(comments.length);
  return { roots, flat, titleIds, movesById };
}

export function moduleIds(node, comments, titleIds, includeTitle = true) {
  return comments.slice(node.start, node.end).filter(c => includeTitle || !titleIds.has(c.index)).map(c => c.index);
}

export function filterComments(comments, filter, query) {
  const q = query.trim().toLocaleLowerCase();
  return comments.filter(c => (filter === 'all' || c.type === filter || (filter === 'text' && ['textComment', 'markdownComment'].includes(c.type))) &&
    (!q || `${plainText(c.text)} ${c.type}`.toLocaleLowerCase().includes(q)));
}

export function selectionState(ids, selected) {
  const count = ids.filter(id => selected.has(id)).length;
  return { checked: ids.length > 0 && count === ids.length, partial: count > 0 && count < ids.length, count };
}

export function toggleIds(selected, ids) {
  const next = new Set(selected);
  const remove = ids.length > 0 && ids.every(id => next.has(id));
  for (const id of ids) remove ? next.delete(id) : next.add(id);
  return next;
}

export function defaultSettings() {
  return { version: 1, revision: 0, profiles: PRESETS.map(p => ({ ...p, levels: p.levels.slice() })), defaultProfileId: 'html', includeTitle: true, cardOverrides: {} };
}

export function validateSettings(value) {
  if (!value || value.version !== 1 || !Number.isSafeInteger(value.revision) || value.revision < 0 ||
      !Array.isArray(value.profiles) || value.profiles.length < 1 || value.profiles.length > 30 ||
      typeof value.includeTitle !== 'boolean' || !value.cardOverrides || Array.isArray(value.cardOverrides) || typeof value.cardOverrides !== 'object') throw new Error('模块配置格式或版本不受支持，原文件已保留');
  const ids = new Set();
  const profiles = value.profiles.map(p => {
    if (!p || typeof p.id !== 'string' || !/^[\w-]{1,80}$/.test(p.id) || ids.has(p.id) || typeof p.name !== 'string' || !p.name.trim() || p.name.length > 80 ||
        !['html', 'markdown', 'nested', 'text'].includes(p.mode) || !['all', 'exact', 'prefix', 'contains'].includes(p.match) ||
        typeof p.value !== 'string' || p.value.length > 2000 || (p.match !== 'all' && !p.value.trim()) || !Array.isArray(p.levels) || !p.levels.length ||
        p.levels.some(n => !Number.isInteger(n) || n < 1 || n > 6) || new Set(p.levels).size !== p.levels.length) throw new Error(p && typeof p.name === 'string' && p.name.trim() ? '模块划分方案无效：' + p.name.trim() : '模块划分方案无效');
    ids.add(p.id);
    return { id: p.id, name: p.name.trim(), mode: p.mode, match: p.match, value: p.value, levels: p.levels.slice() };
  });
  if (!ids.has(value.defaultProfileId)) throw new Error('模块默认方案不存在');
  const cardOverrides = {};
  Object.keys(value.cardOverrides).sort().forEach(id => {
    const p = value.cardOverrides[id];
    if (!id || ['__proto__', 'constructor', 'prototype'].includes(id) || !p || !ids.has(p.profileId) || typeof p.includeTitle !== 'boolean') throw new Error('单卡片模块设置无效');
    cardOverrides[id] = { profileId: p.profileId, includeTitle: p.includeTitle };
  });
  return { version: 1, revision: value.revision, profiles, defaultProfileId: value.defaultProfileId, includeTitle: value.includeTitle, cardOverrides };
}

function orderDigest(source) {
  let a = 2166136261, b = 5381;
  for (let i = 0; i < source.length; i++) { a = Math.imul(a ^ source.charCodeAt(i), 16777619); b = Math.imul(b, 33) ^ source.charCodeAt(i); }
  return `${a >>> 0}:${b >>> 0}`;
}

export function structureSignature(comments) {
  const rows = comments.map(c => [c.index, c.type, c.text || '', c.htmlText || '', c.imageHash || c.imageBase64 || '',
    c.audioHash || '', c.drawingHash || '', c.linkedNoteId || '', c.orderIdentity || '']);
  return `${comments.length}:${orderDigest(JSON.stringify(rows))}`;
}

export function excerptMoveSignature(excerpt) {
  return orderDigest(JSON.stringify([!!excerpt?.present, excerpt?.type || '', excerpt?.text || '',
    !!excerpt?.textMarkdown, excerpt?.mediaHash || excerpt?.imageBase64 || '']));
}

export function moduleMovePlan(tree, comments, nodeId, direction) {
  const move = tree.movesById.get(nodeId);
  if (!move || !['up', 'down'].includes(direction)) throw new Error('模块移动参数无效');
  const other = move[direction];
  if (!other) throw new Error('模块已经位于同级边界');
  return { indices: moduleIds(move.node, comments, tree.titleIds, true), targetIndex: direction === 'up' ? other.start : other.end };
}

export function bodyMoveTargets(tree, comments, indices) {
  if (!Array.isArray(indices) || !indices.length || indices.some(i => !Number.isInteger(i) || tree.titleIds.has(i))) throw new Error('正文移动不能包含结构标题或无效评论');
  const selected = new Set(indices);
  // Prefix counts let nested modules share one pass over the selected body.
  const counts = [0];
  for (const comment of comments) counts.push(counts[counts.length - 1] + (selected.has(comment.index) ? 1 : 0));
  if (counts[comments.length] !== selected.size) throw new Error('正文移动不能包含结构标题或无效评论');
  return tree.flat.filter(node => counts[node.end] === counts[node.start]);
}

export function bodyMovePlan(tree, comments, indices, targetId) {
  const target = bodyMoveTargets(tree, comments, indices).find(node => node.id === targetId);
  if (!target) throw new Error('目标模块已包含所选正文，请选择其他模块');
  return { indices: Array.from(new Set(indices)).sort((a,b) => a-b), targetIndex: target.end };
}
