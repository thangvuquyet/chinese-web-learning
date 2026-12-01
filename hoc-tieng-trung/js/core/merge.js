const Merge = (() => {
  const copy = x => x === undefined ? undefined : JSON.parse(JSON.stringify(x));
  const keys = (a, b) => [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])];
  const num = x => +x || 0;
  const max = (x, y) => Math.max(num(x), num(y));
  const text = x => Sync.stable(x === undefined ? null : x);
  const DEFAULTS = { name: 'Huyền Anh Hoàng', avatar: '🐱', color: '#F8F0DC', goal: 40 };
  function prefer(x, y, rank) {
    if (x === undefined || x === null) return copy(y);
    if (y === undefined || y === null) return copy(x);
    const rx = rank(x), ry = rank(y);
    for (let i = 0; i < rx.length; i++) {
      if (rx[i] > ry[i]) return copy(x);
      if (ry[i] > rx[i]) return copy(y);
    }
    return copy(text(x) >= text(y) ? x : y);
  }
  function record(a, b, join) {
    const out = {};
    keys(a, b).forEach(k => {
      const x = a ? a[k] : undefined, y = b ? b[k] : undefined;
      out[k] = x === undefined ? copy(y) : y === undefined ? copy(x) : join(x, y);
    });
    return out;
  }
  const highest = (a, b) => record(a, b, max);
  const earliest = (a, b) => record(a, b, (x, y) => Math.min(x, y));
  const newest = (o, limit) => Object.fromEntries(Object.keys(o).sort().slice(-limit).map(k => [k, o[k]]));
  function day(x, y) {
    const out = {};
    keys(x, y).forEach(k => {
      const a = x[k], b = y[k];
      if (a === undefined) out[k] = copy(b);
      else if (b === undefined) out[k] = copy(a);
      else if (k === 'claimed') out[k] = earliest(a, b);
      else if (typeof a === 'number' && typeof b === 'number') out[k] = Math.max(a, b);
      else out[k] = prefer(a, b, () => []);
    });
    return out;
  }
  function node(x, y) {
    const out = Object.assign({}, prefer(x, y, r => [num(r.at)]), { done: !!(x.done || y.done), stars: max(x.stars, y.stars), best: max(x.best, y.best), at: max(x.at, y.at) });
    if (x.skipped && y.skipped) out.skipped = true; else delete out.skipped;
    return out;
  }
  const lesson = (x, y) => Object.assign({}, prefer(x, y, r => [num(r.at)]), { best: max(x.best, y.best), at: max(x.at, y.at) });
  function mistakes(a, b, fixed) {
    const all = record(a, b, (x, y) => prefer(x, y, m => [num(m.t || m.at), num(m.n)]));
    Object.keys(all).forEach(k => { if (num(fixed[k]) >= num(all[k].t || all[k].at)) delete all[k]; });
    return all;
  }
  function exams(a, b) {
    const byKey = {};
    [...(a || []), ...(b || [])].forEach(e => { const k = e.date + ':' + e.level + ':' + e.no; byKey[k] = prefer(byKey[k], e, () => []); });
    return Object.keys(byKey).sort((x, y) => byKey[x].date - byKey[y].date || (x < y ? -1 : 1)).map(k => byKey[k]);
  }
  function run(days, last) {
    let n = 0;
    for (let k = last; k && num(days[k]) > 0; k = U.dayKey(new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8) - 1))) n++;
    return n;
  }
  function profile(a, b) {
    if (!a) return copy(b);
    if (!b) return copy(a);
    const one = a.id === b.id;
    if (one && num(a.resetAt) > num(b.updated) && num(a.resetAt) > num(b.resetAt)) return copy(a);
    if (one && num(b.resetAt) > num(a.updated) && num(b.resetAt) > num(a.resetAt)) return copy(b);
    const out = {};
    keys(a, b).forEach(k => { out[k] = prefer(a[k], b[k], () => []); });
    Object.keys(DEFAULTS).forEach(k => {
      const ea = num(a.edited), eb = num(b.edited);
      if (ea !== eb) out[k] = copy(ea > eb ? a[k] : b[k]);
      else if (untouched(a) !== untouched(b)) out[k] = copy(untouched(a) ? b[k] : a[k]);
      else if (a[k] === DEFAULTS[k]) out[k] = copy(b[k]);
      else if (b[k] === DEFAULTS[k]) out[k] = copy(a[k]);
    });
    out.created = Math.min(num(a.created) || Infinity, num(b.created) || Infinity);
    if (!isFinite(out.created)) out.created = 0;
    if (a.updated || b.updated) out.updated = max(a.updated, b.updated);
    if (a.edited || b.edited) out.edited = max(a.edited, b.edited);
    if (a.resetAt || b.resetAt) out.resetAt = max(a.resetAt, b.resetAt);
    out.days = highest(a.days, b.days);
    out.mins = highest(a.mins, b.mins);
    out.xp = Math.max(num(a.xp), num(b.xp), Object.values(out.days).reduce((n, v) => n + num(v), 0));
    const streak = prefer(a.streak, b.streak, s => [s.last || '', num(s.n), -num(s.freeze)]);
    if (streak) {
      streak.n = max(streak.n, run(out.days, streak.last));
      streak.best = Math.max(max(a.streak && a.streak.best, b.streak && b.streak.best), streak.n);
    }
    out.streak = streak;
    out.nodes = record(a.nodes, b.nodes, node);
    out.cards = record(a.cards, b.cards, (x, y) => prefer(x, y, c => [num(c.last), num(c.reps)]));
    out.grammar = record(a.grammar, b.grammar, lesson);
    out.exams = exams(a.exams, b.exams);
    out.checks = highest(a.checks, b.checks);
    out.stats = highest(a.stats, b.stats);
    out.badges = earliest(a.badges, b.badges);
    out.testOut = earliest(a.testOut, b.testOut);
    out.daily = newest(record(a.daily, b.daily, day), 21);
    out.fixed = highest(a.fixed, b.fixed);
    out.miss = mistakes(a.miss, b.miss, out.fixed);
    return out;
  }
  const resolve = (alias, id) => {
    const seen = new Set();
    while (alias[id] && !seen.has(id)) { seen.add(id); id = alias[id]; }
    return id;
  };
  const sameName = p => String(p.name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
  const older = (x, y) => num(x.created) - num(y.created) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0);
  const untouched = p => !p.xp && !Object.keys(p.cards || {}).length && !(p.exams || []).length;
  function side(data, alias, removed) {
    const out = {};
    Object.keys(data.profiles || {}).sort().forEach(id => {
      const to = resolve(alias, id);
      if (removed[id] || removed[to]) return;
      const p = Object.assign(copy(data.profiles[id]), { id: to });
      out[to] = out[to] ? profile(out[to], p) : p;
    });
    return out;
  }
  function join(a, b, alias) {
    const shared = Object.keys(a).filter(id => b[id]);
    const onlyA = Object.values(a).filter(p => !b[p.id]).sort(older);
    const onlyB = Object.values(b).filter(p => !a[p.id]).sort(older);
    const pairs = [], used = new Set();
    onlyA.forEach(x => {
      const y = onlyB.find(p => !used.has(p.id) && sameName(p) === sameName(x));
      if (y) { used.add(x.id); used.add(y.id); pairs.push([x, y]); }
    });
    if (!shared.length && !pairs.length && onlyA.length === 1 && onlyB.length === 1) {
      used.add(onlyA[0].id); used.add(onlyB[0].id); pairs.push([onlyA[0], onlyB[0]]);
    }
    let left = onlyA.filter(p => !used.has(p.id)), right = onlyB.filter(p => !used.has(p.id));
    if (!shared.length && !pairs.length && left.length && right.length) {
      const freshLeft = left.every(untouched), freshRight = right.every(untouched);
      if (freshLeft && !freshRight) left = [];
      if (freshRight && !freshLeft) right = [];
    }
    const out = {};
    shared.forEach(id => { out[id] = profile(a[id], b[id]); });
    pairs.forEach(([x, y]) => {
      const [keep, drop] = older(x, y) <= 0 ? [x, y] : [y, x];
      alias[drop.id] = keep.id;
      out[keep.id] = Object.assign(profile(x, y), { id: keep.id });
    });
    [...left, ...right].forEach(p => { out[p.id] = copy(p); });
    return out;
  }
  function words(a, b) {
    const byKey = {};
    [...(a || []), ...(b || [])].forEach(w => { const k = w.hz + '|' + w.py; byKey[k] = prefer(byKey[k], w, () => []); });
    return Object.keys(byKey).sort().map(k => byKey[k]);
  }
  function db(a, b) {
    const removed = highest(a.removed, b.removed);
    const alias = record(a.alias, b.alias, (x, y) => x < y ? x : y);
    const joined = join(side(a, alias, removed), side(b, alias, removed), alias);
    const order = Object.values(joined).sort(older).map(p => p.id);
    const profiles = {};
    order.forEach(id => { profiles[id] = joined[id]; });
    const exam = prefer({ at: num(a.examAt), date: a.examDate || '' }, { at: num(b.examAt), date: b.examDate || '' }, e => [e.at, e.date]);
    return { v: 1, profiles, order, custom: words(a.custom, b.custom), removed, alias, examDate: exam.date, examAt: exam.at };
  }
  return { db, profile };
})();
