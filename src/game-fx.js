/* Plays Studio-authored skills (vyra-skill) and effects (vyra-fx) in the game, with the same SkillPlayer / FxInstance the Studio uses.
   Library file: public/assets/vyra-fx-library.json (Studio > export library). Keys 1-6 or the menu list cast a skill.
   Supported tracks: vfx, flash, shake, event (-> window 'vyra:skillevent'). Not played yet: sfx (the library has no sounds), anim. */
import * as THREE from 'three/webgpu';
import { FxInstance } from './studio/fx/render.js';
import { SkillPlayer, shakeAt } from './studio/fx/skill.js';

const V = window.VYRA;
if (V) init().catch(e => console.warn('[fx] unavailable', e));

async function init() {
  const r = await fetch('assets/vyra-fx-library.json'); if (!r.ok) throw new Error('library HTTP ' + r.status);
  const lib = await r.json(), fx = new Map((lib.effects || []).map(e => [e.name, e])), skills = lib.skills || [];
  const root = new THREE.Group(); root.name = 'fx-root'; V.scene.add(root);
  const shots = new Set(), players = new Set(), lights = new Set(); let cd = 0;
  const shake = { x: 0, y: 0 };
  const lookAt = V.camera.lookAt.bind(V.camera);                 /* the game sets position then lookAt every frame: add the shake in between */
  V.camera.lookAt = (...a) => { V.camera.position.x += shake.x; V.camera.position.y += shake.y; return lookAt(...a) };

  function cast(i) {
    const s = skills[i]; if (!s || cd > 0 || V.stats.dead) return false;
    const st = V.stats, cost = 25; if (st.st < cost) return false;
    st.st -= cost; st.stDelay = 1; cd = 0.8;
    const at = { x: V.player.x, z: V.player.z, yaw: V.player.yaw };
    const p = new SkillPlayer(s, {
      onStart: ({ track, clip }) => {
        if (track.type === 'vfx') { const d = fx.get(clip.ref); if (!d) return; const inst = new FxInstance({ ...d, loop: false });
          inst.group.position.set(at.x, .15, at.z); inst.group.rotation.y = at.yaw; root.add(inst.group); shots.add(inst) }
        else if (track.type === 'flash') { const l = new THREE.PointLight(clip.params.color, clip.params.intensity * 6, clip.params.range, 2);
          l.position.set(at.x, 1.4, at.z); root.add(l); lights.add(l); setTimeout(() => { l.removeFromParent(); lights.delete(l) }, Math.max(100, clip.dur * 1000)) }
        else if (track.type === 'event') window.dispatchEvent(new CustomEvent('vyra:skillevent', { detail: { name: clip.ref, skill: s.name, ...at } }));
      }, onFinish: () => players.delete(p) });
    p.play(); players.add(p); return true;
  }

  let last = performance.now();
  (function tick(now) {
    const dt = Math.min(.05, (now - last) / 1000); last = now; cd = Math.max(0, cd - dt);
    let sx = 0, sy = 0;
    for (const p of players) { p.update(dt); const [x, y] = shakeAt(p.skill, p.time); sx += x; sy += y }
    shake.x = sx; shake.y = sy;
    for (const s of [...shots]) { s.step(dt, V.camera); if (s.done) { s.dispose(); shots.delete(s) } }
    requestAnimationFrame(tick);
  })(last);

  addEventListener('keydown', e => { const n = +e.key; if (n >= 1 && n <= skills.length && !e.repeat && !e.ctrlKey && !e.metaKey) cast(n - 1) });
  const menu = document.getElementById('menu');
  if (menu && skills.length) {
    const box = document.createElement('div'); box.className = 'skillist'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'القدرات');
    skills.forEach((s, i) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'mitem'; b.textContent = `${i + 1} · ${s.name}`; b.onclick = () => cast(i); box.appendChild(b) });
    menu.insertBefore(box, document.getElementById('fs'));
  }
  V.castSkill = cast; V.skills = skills.map(s => s.name);
}
