// Joint-name mapping layer: finds the roles the editor needs (hips, spine chain, head, legs) on ANY
// humanoid skeleton. Names are only a hint; hierarchy decides (e.g. Rigify's "spine" is the pelvis
// because it is the common parent of both thighs).
const END = /(^|[^a-z])(end|top|nub|leaf|tip)([^a-z]|$)|_end$|end$/i;

function parseName(raw) {
  let n = raw.replace(/^.*[:|]/, '');                       // namespace: mixamorig:Hips -> Hips
  n = n.replace(/^(bip0*1|cc_base_|b_|def[-_]|j_bip_[lcr]_)/i, '');
  let side = null;
  const rules = [
    [/(^|[._\s-])(l|left)([._\s-]|$)/i, 'L'], [/(^|[._\s-])(r|right)([._\s-]|$)/i, 'R'],
    [/^left/i, 'L'], [/^right/i, 'R'], [/left$/i, 'L'], [/right$/i, 'R'],
    [/[a-z0-9][._-]?l$/, 'L'], [/[a-z0-9][._-]?r$/, 'R'],     // thighL / thigh_l / thigh.L (case-sensitive tail)
  ];
  for (const [re, s] of rules) { if (re.test(n)) { side = s; break; } }
  let base = n
    .replace(/(^|[._\s-])(l|left|r|right)(?=[._\s-]|$)/ig, '$1')
    .replace(/^(left|right)/i, '').replace(/(left|right)$/i, '')
    .replace(/[._-]?[lr]$/, (m, off, s) => (side && /[a-z0-9]/i.test(s[off - 1] || '') && /[LR]$/.test(m) ? '' : m));
  base = base.toLowerCase().replace(/[^a-z0-9]/g, '');
  return { side, base };
}

const THIGH = /^(thigh|upleg|upperleg|legupper|femur)$/;
const CALF = /^(calf|shin|lowerleg|lowleg|leg|knee)$/;
const FOOT = /^(foot|ankle)$/;

export function mapSkeleton(names, parents, positionOf) {
  const n = names.length, info = names.map(parseName);
  const stem = i => info[i].base.replace(/\d+$/, '');   // thigh01 -> thigh
  const children = names.map(() => []);
  parents.forEach((p, i) => { if (p >= 0) children[p].push(i); });
  const size = new Array(n).fill(0);       // subtree sizes; works for any bone order (three.js skins are not parent-first)
  const count = i => size[i] || (size[i] = 1 + children[i].reduce((a, c) => a + count(c), 0));
  for (let i = 0; i < n; i++) count(i);

  // ---- legs: thigh -> calf -> foot, both sides
  const legs = { L: null, R: null };
  const candidates = [];
  for (let i = 0; i < n; i++) if (THIGH.test(stem(i))) candidates.push(i);
  for (const t of candidates) {
    const calf = children[t].find(c => CALF.test(stem(c)));
    const foot = calf !== undefined && children[calf].find(c => FOOT.test(stem(c)));
    if (calf === undefined || foot === undefined) continue;
    let side = info[t].side;
    if (!side && positionOf) side = (positionOf(t)[0] >= 0) ? 'L' : 'R';  // model faces +Z => left = +X
    if (side && !legs[side]) legs[side] = { hip: t, knee: calf, ankle: foot };
  }
  if (!legs.L && !legs.R) return { ok: false, error: 'لم يتم العثور على الساقين (فخذ/ساق/قدم).' };

  // ---- hips: common parent of the thighs (or the thigh parent if only one leg was found)
  const first = legs.L || legs.R;
  let hips = parents[first.hip];
  if (legs.L && legs.R && parents[legs.L.hip] !== parents[legs.R.hip]) hips = parents[legs.L.hip];
  if (hips < 0) return { ok: false, error: 'الفخذ بلا مفصل حوض أب.' };

  // ---- axial chain: from hips follow the heaviest non-leg child down to the head
  const legRoots = new Set([legs.L?.hip, legs.R?.hip]);
  const axial = [];
  for (let c = hips; ;) {
    // centre-line bones only: skip legs and anything carrying an L/R marker (clavicles, shoulders, arms)
    const next = children[c].filter(x => !legRoots.has(x) && !info[x].side).sort((a, b) => size[b] - size[a])[0];
    if (next === undefined) break;
    axial.push(next); c = next;
  }
  while (axial.length && END.test(names[axial[axial.length - 1]])) axial.pop();
  if (axial.length < 2) return { ok: false, error: 'سلسلة العمود الفقري/الرأس قصيرة جداً.' };

  const head = axial[axial.length - 1];
  return {
    ok: true, hips, root: hips,
    upperRoot: axial[0],            // upper-body layer starts here
    aimChain: axial,                // spine..neck..head (parent -> child)
    head, legs,
  };
}
