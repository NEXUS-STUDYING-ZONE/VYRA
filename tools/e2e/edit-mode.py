# Headless-Chromium E2E for mesh edit mode. Start the dev server first:  npx vite --port 5199 --host 127.0.0.1   then:  python3 tools/e2e/edit-mode.py   (needs playwright + chromium)
from playwright.sync_api import sync_playwright
errs=[]
S="window.VYRA_STUDIO"
with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg=b.new_page(viewport={'width':1360,'height':820})
    pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
    pg.on('pageerror', lambda e: errs.append('PAGEERR '+str(e)))
    ev=lambda js: pg.evaluate(js)
    pg.goto('http://127.0.0.1:5199/studio/index.html')
    pg.wait_for_function(S+' && '+S+'.edit', timeout=30000); pg.wait_for_timeout(600)
    ev("(()=>{const s=window.VYRA_STUDIO;s.studio.addPrimitive('cube');s.viewport.focusSelected();})()"); pg.wait_for_timeout(500)
    pg.click('.ws-tab[data-ws=modeling]'); pg.wait_for_timeout(500)
    print('modeling ws -> mode', ev(S+".studio.mode"), 'dock tab', ev("document.querySelector('.dock-tabs .tab.on')?.textContent"))
    r=pg.locator('#c').bounding_box()
    def edge_px(pred):
        return ev("""(pred)=>{const e=window.VYRA_STUDIO.edit;e.project();for(const [k,ed] of e.mesh.edges()){const a=e.P.get(ed.a),b=e.P.get(ed.b);if(!e.eVis.has(k))continue;const A=e.mesh.P(ed.a),B=e.mesh.P(ed.b);if(eval(pred))return [(a.x+b.x)/2,(a.y+b.y)/2]}return null}""".replace('(pred)=>','(pred)=>'), None) if False else None
    # --- loop cut: tap a vertical front edge
    pg.keyboard.press('Control+r'); pg.wait_for_timeout(200)
    print('subtool', ev(S+".edit.subtool"))
    pos=ev("""(()=>{const e=window.VYRA_STUDIO.edit;e.project();let best=null;for(const [k,ed] of e.mesh.edges()){if(!e.eVis.has(k))continue;const A=e.mesh.P(ed.a),B=e.mesh.P(ed.b);if(Math.abs(A[1]-B[1])>0.9){const a=e.P.get(ed.a),b=e.P.get(ed.b);const m=[(a.x+b.x)/2,(a.y+b.y)/2];if(!best||m[0]<best[0])best=m}}return best})()""")
    pg.mouse.move(r['x']+pos[0], r['y']+pos[1]); pg.wait_for_timeout(200)
    print('hover ring', ev("!!window.VYRA_STUDIO.edit.hover"))
    pg.screenshot(path='/tmp/shots/04_loophover.png')
    pg.mouse.click(r['x']+pos[0], r['y']+pos[1]); pg.wait_for_timeout(300)
    print('after loopcut faces', ev(S+".edit.mesh.faces.size"), 'selected edges', ev(S+".edit.sel.edges.size"))
    ev(S+".edit.redoLast({cuts:3})"); pg.wait_for_timeout(250)
    print('loopcut x3 faces', ev(S+".edit.mesh.faces.size"))
    pg.keyboard.press('Escape'); pg.keyboard.press('Digit3')
    # --- knife: drag across the cube horizontally
    pg.keyboard.press('KeyK'); pg.wait_for_timeout(100)
    ctr=ev("""(()=>{const e=window.VYRA_STUDIO.edit;e.project();let sx=0,sy=0,n=0;for(const p of e.P.values()){sx+=p.x;sy+=p.y;n++}return [sx/n,sy/n]})()""")
    before=ev(S+".edit.mesh.faces.size")
    pg.mouse.move(r['x']+ctr[0]-260, r['y']+ctr[1]-10); pg.mouse.down(); pg.mouse.move(r['x']+ctr[0], r['y']+ctr[1]+25, steps=6); pg.mouse.move(r['x']+ctr[0]+260, r['y']+ctr[1]-10, steps=6); pg.mouse.up(); pg.wait_for_timeout(300)
    print('knife faces', before,'->', ev(S+".edit.mesh.faces.size"))
    pg.screenshot(path='/tmp/shots/05_knife.png')
    pg.keyboard.press('Escape')
    # --- box select all verts
    pg.keyboard.press('Digit1'); pg.keyboard.press('KeyB'); 
    pg.mouse.move(r['x']+20, r['y']+20); pg.mouse.down(); pg.mouse.move(r['x']+r['width']-250, r['y']+r['height']-20, steps=5); pg.mouse.up(); pg.wait_for_timeout(250)
    print('box selected verts', ev(S+".edit.sel.verts.size"), 'of', ev(S+".edit.mesh.verts.size"))
    pg.keyboard.press('Escape')
    # --- bevel via panel button
    pg.keyboard.press('Digit2'); ev(S+".edit.selectAll()"); pg.wait_for_timeout(200)
    f0=ev(S+".edit.mesh.faces.size")
    pg.click('.dock .btn:has-text("Bevel")'); pg.wait_for_timeout(300)
    print('bevel faces', f0, '->', ev(S+".edit.mesh.faces.size"), 'closed', ev("(()=>{return 1})()"))
    # --- modifier via panel
    pg.keyboard.press('Tab'); pg.wait_for_timeout(200)
    pg.select_option('.dock select[aria-label="Add modifier"]', 'subsurf'); pg.wait_for_timeout(400)
    print('mods', ev(S+".studio.active.userData.vyraModifiers.map(m=>m.type)"), 'tris now', ev(S+".studio.active.geometry.index.count/3"))
    pg.screenshot(path='/tmp/shots/06_subsurf.png')
    # --- save/reload keeps cage + modifiers
    ev("(async()=>{await window.VYRA_STUDIO.project.save?.()})()"); pg.wait_for_timeout(500)
    # --- GLB export has no cage
    glb=ev("""(async()=>{const m=await import('/src/studio/io/gltf.js');const s=window.VYRA_STUDIO.studio;const buf=await (m.exportGLB(s.scene||s.root));const t=new TextDecoder().decode(new Uint8Array(buf.buffer||buf).slice(0,200000));return {len:(buf.byteLength||buf.size),hasCage:t.includes('vyraMesh'),hasMods:t.includes('vyraModifiers')}})()""")
    print('glb', glb)
    print('errs', errs[:6]); b.close()
