import bpy, bmesh, math, random, base64, json
from mathutils import Vector, Matrix, kdtree

random.seed(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath='/tmp/claude-0/vc.glb')
D = bpy.data
arm = D.objects['Armature']
body = D.objects['SuperHero_Male']
for n in ('VYRA_Dark_Trousers', 'VYRA_Short_Dark_Hair'):
    D.objects.remove(D.objects[n], do_unlink=True)

# ---------- materials ----------
def mat(name, col, rough=.7, metal=0., emit=None, es=0.):
    m = D.materials.new(name); m.use_nodes = True
    p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (*col, 1)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    if emit:
        p.inputs['Emission Color'].default_value = (*emit, 1)
        p.inputs['Emission Strength'].default_value = es
    return m
M = {
 'cloth': mat('EW_Cloth', (.055, .028, .016), .85),
 'cloth2': mat('EW_ClothLight', (.09, .047, .026), .85),
 'leather': mat('EW_Leather', (.028, .018, .013), .5, .1),
 'gold': mat('EW_Gold', (.75, .48, .12), .32, 1.),
 'gem': mat('EW_Gem', (1, .45, .04), .2, 0, (1, .42, .03), 3.),
 'hair': mat('EW_Hair', (.03, .016, .009), .45),
 'hair2': mat('EW_HairLight', (.1, .05, .022), .4),
 'glow': mat('EW_Glow', (1, .4, .05), .4, 0, (1, .38, .04), 4.5),
 'rock': mat('EW_Rock', (.22, .14, .08), .9),
}

# ---------- weights ----------
tree = kdtree.KDTree(len(body.data.vertices))
for v in body.data.vertices:
    tree.insert(body.matrix_world @ v.co, v.index)
tree.balance()
gname = {g.index: g.name for g in body.vertex_groups}
bw = [[(gname[g.group], g.weight) for g in v.groups] for v in body.data.vertices]

def new_obj(name, bm, material, weights='near', bone=None):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces: f.smooth = True
    me = D.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = D.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    me.materials.append(material)
    names = {}
    if weights == 'bone':
        names[bone] = [(i, 1.) for i in range(len(me.vertices))]
    else:
        for v in me.vertices:
            _, idx, _ = tree.find(v.co)
            for n, w in bw[idx]:
                names.setdefault(n, []).append((v.index, w))
    for n, lst in names.items():
        vg = ob.vertex_groups.new(name=n)
        for i, w in lst: vg.add([i], w, 'REPLACE')
    ob.parent = arm
    mod = ob.modifiers.new('Armature', 'ARMATURE'); mod.object = arm
    return ob

# ---------- geometry helpers ----------
def basis(axis):
    u = Vector(axis).normalized()
    t = Vector((0, 0, 1)) if abs(u.z) < .9 else Vector((1, 0, 0))
    v = u.cross(t).normalized(); w = u.cross(v).normalized()
    return u, v, w

def loft(rings, axis=(0, 0, 1), seg=24, fold=0., foldn=5, cap=True, bm=None):
    """rings: (t, cx, cy, cz, r1, r2) positions given as world centre; r1 along v, r2 along w"""
    bm = bm or bmesh.new()
    u, v, w = basis(axis)
    grid = []
    for k, (t, c, r1, r2) in enumerate(rings):
        row = []
        for i in range(seg):
            a = 2 * math.pi * i / seg
            f = 1 + fold * math.sin(foldn * a + k * 1.7) * (1 if 0 < k < len(rings) - 1 else .3)
            p = Vector(c) + v * math.cos(a) * r1 * f + w * math.sin(a) * r2 * f
            row.append(bm.verts.new(p))
        grid.append(row)
    for k in range(len(grid) - 1):
        for i in range(seg):
            j = (i + 1) % seg
            bm.faces.new((grid[k][i], grid[k][j], grid[k + 1][j], grid[k + 1][i]))
    if cap:
        for row in (grid[0], grid[-1]):
            bm.faces.new(row)
    return bm

def ellipsoid(c, s, rot=None, bm=None, sub=1):
    bm = bm or bmesh.new()
    m = Matrix.Translation(c)
    if rot is not None: m = m @ rot.to_4x4()
    m = m @ Matrix.Diagonal((*s, 1))
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1., matrix=m)
    return bm

def box(c, s, bm=None, rot=None):
    bm = bm or bmesh.new()
    m = Matrix.Translation(c)
    if rot is not None: m = m @ rot.to_4x4()
    bmesh.ops.create_cube(bm, size=1., matrix=m @ Matrix.Diagonal((*s, 1)))
    return bm

def panel(cx, y, ztop, zbot, w, thick, bm):
    # kite-shaped hanging panel (pointed bottom)
    zs = [ztop, ztop - (ztop - zbot) * .72, zbot]
    ws = [w, w * .95, 0.004]
    for ysgn in (-1, 1):
        pass
    pts = []
    for z, ww in zip(zs, ws):
        pts.append((z, ww))
    vs = {}
    for side, yy in (('f', y - thick / 2), ('b', y + thick / 2)):
        vs[side] = [[bm.verts.new((cx - ww, yy, z)) for z, ww in pts], [bm.verts.new((cx + ww, yy, z)) for z, ww in pts]]
    for side in 'fb':
        L, R = vs[side]
        for k in range(2):
            bm.faces.new((L[k], R[k], R[k + 1], L[k + 1]) if side == 'b' else (L[k], L[k + 1], R[k + 1], R[k]))
    for k in range(2):
        for s in (0, 1):
            a, b = vs['f'][s][k], vs['f'][s][k + 1]; c, d = vs['b'][s][k + 1], vs['b'][s][k]
            bm.faces.new((a, b, c, d) if s == 0 else (a, d, c, b))
    bm.faces.new((vs['f'][0][0], vs['b'][0][0], vs['b'][1][0], vs['f'][1][0]))
    return bm

def diamond(c, sx, sy, sz, bm):
    return ellipsoid(c, (sx, sy, sz), bm=bm, sub=0) if False else _octa(c, sx, sy, sz, bm)

def _octa(c, sx, sy, sz, bm):
    cx, cy, cz = c
    top = bm.verts.new((cx, cy, cz + sz)); bot = bm.verts.new((cx, cy, cz - sz))
    ring = [bm.verts.new((cx + sx, cy, cz)), bm.verts.new((cx, cy - sy, cz)), bm.verts.new((cx - sx, cy, cz)), bm.verts.new((cx, cy + sy, cz))]
    for i in range(4):
        j = (i + 1) % 4
        bm.faces.new((top, ring[i], ring[j])); bm.faces.new((bot, ring[j], ring[i]))
    return bm

# ---------- PANTS (baggy cargo) ----------
for sx in (-1, 1):
    cx = sx * .105
    prof = [(1.13, .165, .15), (1.0, .17, .16), (.86, .165, .155), (.7, .16, .15), (.56, .15, .145), (.44, .135, .135), (.34, .12, .125), (.27, .108, .115)]
    rings = [(z, (cx + sx * .006, .045, z), rx, ry) for z, rx, ry in prof]
    bm = loft(rings, fold=.055, foldn=6)
    new_obj('EW_Pants_' + ('L' if sx > 0 else 'R'), bm, M['cloth'])
# crotch/hip filler
bm = ellipsoid((0, .045, 1.0), (.2, .16, .15))
new_obj('EW_PantsHip', bm, M['cloth'])
# cargo pockets + flaps
bm = bmesh.new(); bg = bmesh.new()
for sx in (-1, 1):
    box((sx * .262, .02, .78), (.034, .13, .15), bm)
    box((sx * .272, .02, .86), (.02, .14, .05), bg)
new_obj('EW_Pockets', bm, M['cloth2'])
new_obj('EW_PocketTrim', bg, M['gold'])

# ---------- SASH / waist ----------
bm = loft([(1.0, (0, .04, 1.0), .255, .175), (1.06, (0, .04, 1.06), .262, .18), (1.14, (0, .04, 1.14), .25, .17)], fold=.02, cap=False)
new_obj('EW_Sash', bm, M['leather'])
bg = loft([(1.145, (0, .04, 1.145), .255, .175), (1.157, (0, .04, 1.157), .255, .175)], cap=False)
loft([(.99, (0, .04, .99), .259, .179), (1.002, (0, .04, 1.002), .259, .179)], cap=False, bm=bg)
new_obj('EW_SashTrim', bg, M['gold'])
# front & back tabard (gold border + dark cloth), pelvis rigid
for nm, yy, sgn in (('Front', .04 - .182, -1), ('Back', .04 + .182, 1)):
    bg = panel(0, yy + sgn * .002, 1.04, .56, .105, .012, bmesh.new())
    new_obj('EW_Tabard' + nm + 'Gold', bg, M['gold'], 'bone', 'pelvis')
    bm = panel(0, yy + sgn * .009, 1.025, .6, .08, .012, bmesh.new())
    new_obj('EW_Tabard' + nm, bm, M['cloth'], 'bone', 'pelvis')
    bg = _octa((0, yy + sgn * .018, .83), .03, .006, .045, bmesh.new())
    new_obj('EW_TabardEmblem' + nm, bg, M['gold'], 'bone', 'pelvis')
# side tails
bm = bmesh.new()
for sx in (-1, 1):
    b = panel(sx * .27, .06, 1.0, .64, .05, .01, bm)
new_obj('EW_SideTails', bm, M['cloth'], 'bone', 'pelvis')
# gem
bm = _octa((0, .04 - .192, 1.075), .042, .016, .058, bmesh.new())
new_obj('EW_BeltGem', bm, M['gem'], 'bone', 'pelvis')
bm = _octa((0, .04 - .187, 1.075), .062, .012, .08, bmesh.new())
new_obj('EW_BeltGemFrame', bm, M['gold'], 'bone', 'pelvis')

# ---------- BOOTS ----------
for sx in (-1, 1):
    cx = sx * .11
    rings = [(.0, (cx, .06, .0), .1, .11), (.1, (cx, .06, .1), .098, .108), (.22, (cx, .06, .22), .1, .11), (.34, (cx, .06, .34), .108, .115), (.43, (cx, .06, .43), .116, .122)]
    bm = loft(rings, fold=.025, foldn=4)
    new_obj('EW_BootShaft_' + ('L' if sx > 0 else 'R'), bm, M['leather'])
    # foot + toe cap
    bm = ellipsoid((cx, -.045, .062), (.098, .17, .06))
    ellipsoid((cx, -.1, .05), (.1, .13, .055), bm=bm)
    new_obj('EW_BootToe_' + ('L' if sx > 0 else 'R'), bm, M['leather'])
    # sole
    bm = box((cx, -.035, .012), (.2, .42, .026))
    new_obj('EW_BootSole_' + ('L' if sx > 0 else 'R'), bm, M['cloth'])
    # gold cuff, straps and buckles
    bg = loft([(.42, (cx, .06, .42), .12, .126), (.45, (cx, .06, .45), .121, .127)], cap=False)
    for z in (.14, .24, .33):
        loft([(z - .018, (cx, .06, z - .018), .108, .118), (z + .018, (cx, .06, z + .018), .108, .118)], cap=False, bm=bg)
        box((cx, .06 - .118, z), (.03, .014, .03), bg)
    ellipsoid((cx, -.15, .055), (.075, .02, .045), bm=bg)
    new_obj('EW_BootTrim_' + ('L' if sx > 0 else 'R'), bg, M['gold'])

# ---------- BRACERS / ARMBAND / GLOVE ----------
for sx in (-1, 1):
    s = 'L' if sx > 0 else 'R'
    X = lambda t: sx * t
    bm = loft([(.5, (X(.5), .07, 1.46), .062, .066), (.56, (X(.56), .07, 1.46), .066, .07), (.64, (X(.64), .07, 1.46), .063, .067), (.7, (X(.7), .07, 1.46), .056, .06)], axis=(sx, 0, 0), fold=.015)
    new_obj('EW_Bracer_' + s, bm, M['leather'])
    bg = bmesh.new()
    for t in (.505, .6, .69):
        loft([(t - .012, (X(t - .012), .07, 1.46), .068, .072), (t + .012, (X(t + .012), .07, 1.46), .068, .072)], axis=(sx, 0, 0), cap=False, bm=bg)
    box((X(.58), .07 - .07, 1.46), (.09, .012, .035), bg)
    new_obj('EW_BracerTrim_' + s, bg, M['gold'])
    bm = loft([(.7, (X(.7), .07, 1.46), .05, .055), (.77, (X(.77), .07, 1.455), .054, .058), (.82, (X(.82), .07, 1.45), .05, .052)], axis=(sx, 0, 0))
    new_obj('EW_Glove_' + s, bm, M['leather'])
    bm = loft([(.31, (X(.31), .07, 1.46), .072, .075), (.37, (X(.37), .07, 1.46), .074, .077)], axis=(sx, 0, 0), cap=False)
    new_obj('EW_Armband_' + s, bm, M['leather'])
    bg = loft([(.318, (X(.318), .07, 1.46), .076, .079), (.328, (X(.328), .07, 1.46), .076, .079)], axis=(sx, 0, 0), cap=False)
    loft([(.352, (X(.352), .07, 1.46), .078, .081), (.362, (X(.362), .07, 1.46), .078, .081)], axis=(sx, 0, 0), cap=False, bm=bg)
    new_obj('EW_ArmbandTrim_' + s, bg, M['gold'])

# ---------- HAIR (dark curly, messy, swept back/up) ----------
C = Vector((0, .015, 1.715)); R = Vector((.092, .102, .108))
def clump(bm, pos, direction, length, width, mat_bm=None):
    d = direction.normalized()
    up = Vector((0, 0, 1)) if abs(d.z) < .9 else Vector((1, 0, 0))
    a = d.cross(up).normalized(); b = d.cross(a).normalized()
    rot = Matrix((a, b, d)).transposed()
    ellipsoid(pos + d * length * .25, (width, width * .85, length * .5), rot, bm)

bm = bmesh.new(); bm2 = bmesh.new()
n = 0
while n < 230:
    th = random.uniform(0, 2 * math.pi); ph = random.uniform(0, math.pi * .58)   # ph from top
    nx = math.sin(ph) * math.cos(th); ny = math.sin(ph) * math.sin(th); nz = math.cos(ph)
    front = ny < -.45 and ph > .75      # keep the forehead & face clear
    if front: continue
    low = nz < .12 and ny < -.1         # no hair over the ears/temples front
    if low and abs(nx) > .55: continue
    nrm = Vector((nx, ny, nz))
    pos = C + Vector((nx * R.x, ny * R.y, nz * R.z)) * .97
    sweep = Vector((random.uniform(-.25, .25), .45, .55)) if ny < 0 else Vector((random.uniform(-.2, .2), .5, -.15))
    d = (nrm * .6 + sweep * .55 + Vector((random.uniform(-.35, .35),) * 3) * .5)
    L = random.uniform(.055, .1) * (1.25 if nz > .6 else 1.)
    (bm2 if random.random() < .2 else bm)
    clump(bm2 if random.random() < .18 else bm, pos, d, L, random.uniform(.026, .04))
    n += 1
# fringe locks over the forehead, tossed up and back
for i in range(22):
    x = random.uniform(-.075, .075)
    pos = C + Vector((x, -R.y * .86, R.z * (.52 + random.uniform(0, .22))))
    clump(bm2 if i % 4 == 0 else bm, pos, Vector((x * 1.5, -.55, .85)), random.uniform(.06, .095), random.uniform(.022, .03))
# volume mass
ellipsoid(C + Vector((0, .018, .035)), (R.x * 1.02, R.y * 1.0, R.z * .86), bm=bm, sub=2)
new_obj('EW_Hair', bm, M['hair'], 'bone', 'Head')
new_obj('EW_HairStreaks', bm2, M['hair2'], 'bone', 'Head')

# ---------- GLOWING EARTH-VEINS (thin ribbons projected on the body) ----------
bw_world = body.matrix_world
def ray(x, z):
    ok, loc, nrm, _ = body.ray_cast(Vector((x, -1, z)), Vector((0, 1, 0)))
    return (loc, nrm) if ok else None
def ribbon(path, w, bm):
    pts = []
    for x, z in path:
        r = ray(x, z)
        if r: pts.append((r[0] + r[1] * .0035, r[1]))
    for i in range(len(pts) - 1):
        (p0, n0), (p1, n1) = pts[i], pts[i + 1]
        t = (p1 - p0).normalized()
        s0 = t.cross(n0).normalized() * w; s1 = t.cross(n1).normalized() * w
        v = [bm.verts.new(p0 + s0), bm.verts.new(p0 - s0), bm.verts.new(p1 - s1), bm.verts.new(p1 + s1)]
        bm.faces.new(v)
bm = bmesh.new()
ribbon([(.02, 1.43), (.05, 1.38), (.035, 1.35), (.08, 1.29), (.06, 1.26), (.1, 1.2)], .004, bm)
ribbon([(.05, 1.38), (.09, 1.39), (.12, 1.35)], .003, bm)
ribbon([(.08, 1.29), (.115, 1.285)], .003, bm)
ribbon([(.25, 1.5), (.28, 1.47), (.3, 1.48), (.33, 1.44)], .004, bm)   # shoulder (screen-right arm)
ribbon([(-.3, 1.47), (-.33, 1.44), (-.36, 1.45), (-.4, 1.41), (-.43, 1.43)], .004, bm)
ribbon([(.52, 1.5), (.56, 1.47)], .003, bm)
ribbon([(-.72, 1.47), (-.76, 1.44), (-.8, 1.455)], .003, bm)
new_obj('EW_GlowVeins', bm, M['glow'])

# ---------- eyes / brows: darker, richer brown ----------
for o, c in (('Eyebrows', (.025, .014, .008)), ):
    m = D.objects[o].data.materials[0]
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*c, 1)
    for n_ in m.node_tree.nodes:
        if n_.type == 'MIX': n_.inputs[0].default_value = 0.
bpy.context.view_layer.update()
# hide helper sphere from export
if 'Icosphere' in D.objects: D.objects.remove(D.objects['Icosphere'], do_unlink=True)

bpy.ops.export_scene.gltf(filepath='/tmp/claude-0/earth.glb', export_format='GLB', export_animations=True, export_skins=True, export_apply=False)
b = open('/tmp/claude-0/earth.glb', 'rb').read()
json.dump({'name': 'EarthWarrior', 'format': 'glb', 'data': base64.b64encode(b).decode()}, open('/tmp/claude-0/earth.json', 'w'))
print('OK', len(b), len(D.objects))
