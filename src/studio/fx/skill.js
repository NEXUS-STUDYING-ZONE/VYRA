/* Skill timeline: a game ability (spell, attack, buff) as tracks of timed clips that fire VFX, SFX, camera shake, light flashes,
   animation clips and gameplay events. Pure data + a headless SkillPlayer; the Studio and the game both drive the same player.
   Skill : { format:'vyra-skill', version:1, id, name, duration, tracks:[{id,type,name,mute,clips:[{id,t,dur,ref,params}]}] }
   type  : 'vfx' (ref = effect id) | 'sfx' (ref = sound id) | 'shake' | 'flash' | 'anim' (ref = clip name) | 'event' (ref = event name) */
import { uid } from './fxdoc.js';
import { clamp } from './curves.js';

export const SKILL_FORMAT = 'vyra-skill';
export const TRACK_TYPES = ['vfx', 'sfx', 'anim', 'shake', 'flash', 'event'];
export const TRACK_COLORS = { vfx: '#ff8a3d', sfx: '#4cc9a6', anim: '#5aa2ff', shake: '#c78bff', flash: '#ffd84d', event: '#ff5d73' };
const DEFAULT_PARAMS = { shake: { amount: 0.15, freq: 24 }, flash: { color: '#ffffff', intensity: 3, range: 6 }, vfx: { offset: [0, 0, 0], follow: 'caster', scale: 1, intensity: 1, speed: 1, rate: 1 }, sfx: { volume: 1, pitch: 1 }, anim: { speed: 1 }, event: {} };

export const defaultClip = (type, o = {}) => ({ id: uid('c'), t: 0, dur: type === 'event' ? 0 : 0.5, ref: '', params: { ...DEFAULT_PARAMS[type] }, ...o });
export const defaultTrack = (type, o = {}) => ({ id: uid('t'), type, name: type.toUpperCase(), mute: false, clips: [], ...o });
export const defaultSkill = (o = {}) => ({ format: SKILL_FORMAT, version: 1, id: uid('sk'), name: 'New Skill', duration: 2, tracks: TRACK_TYPES.slice(0, 3).map(t => defaultTrack(t)), ...o });

export function validateSkill(s) {
  const e = [];
  if (!s || s.format !== SKILL_FORMAT) return ['not a vyra-skill document'];
  if (!(s.duration > 0)) e.push('duration must be > 0');
  (s.tracks || []).forEach((tr, i) => {
    if (!TRACK_TYPES.includes(tr.type)) e.push(`track ${i}: unknown type ${tr.type}`);
    for (const c of tr.clips || []) {
      if (!(c.t >= 0)) e.push(`track ${i}: clip start < 0`);
      if (c.t + c.dur > s.duration + 1e-6) e.push(`track ${i}: clip "${c.ref || c.id}" ends after skill duration`);
      if (['vfx', 'sfx', 'anim', 'event'].includes(tr.type) && !c.ref) e.push(`track ${i}: ${tr.type} clip has no reference`);
    }
  });
  return e;
}

/** which clips overlap a time range, ordered by start. used by the UI and the player */
export const clipsAt = (skill, t) => skill.tracks.flatMap(tr => tr.mute ? [] : tr.clips.filter(c => t >= c.t && t <= c.t + c.dur).map(c => ({ track: tr, clip: c })));

/** camera shake offset in world units at time t (0 when no shake clip is active). deterministic noise, linear fade-out */
export function shakeAt(skill, t) {
  let x = 0, y = 0;
  for (const { track, clip } of clipsAt(skill, t)) if (track.type === 'shake') {
    const k = clip.dur ? clamp((t - clip.t) / clip.dur) : 0, a = clip.params.amount * (1 - k), f = clip.params.freq;
    x += Math.sin(t * f * 6.283 + 1.7) * a; y += Math.sin(t * f * 4.1 + 0.3) * a * 0.8;
  }
  return [x, y];
}

/** Fires callbacks when the playhead crosses clip boundaries. Supports scrubbing/seeking (no event storm: seek resets silently). */
export class SkillPlayer {
  constructor(skill, hooks = {}) { this.skill = skill; this.hooks = hooks; this.time = 0; this.playing = false; this.loop = false; this.speed = 1; this.active = new Set(); this.fired = new Set(); }
  play() { this.playing = true; } pause() { this.playing = false; }
  stop() { this.playing = false; this.seek(0); for (const k of [...this.active]) this._end(k); }
  seek(t) { this.time = clamp(t, 0, this.skill.duration); this.active.clear(); this.fired.clear(); for (const tr of this.skill.tracks) for (const c of tr.clips) if (c.t < this.time) this.fired.add(c.id); }
  _end(id) { this.active.delete(id); this.hooks.onEnd?.(this._find(id)); }
  _find(id) { for (const tr of this.skill.tracks) for (const c of tr.clips) if (c.id === id) return { track: tr, clip: c }; }
  update(dt) {
    if (!this.playing) return;
    const prev = this.time; this.time += dt * this.speed;
    const end = this.skill.duration, wrapped = this.time >= end;
    const hi = wrapped ? end : this.time;
    for (const tr of this.skill.tracks) {
      if (tr.mute) continue;
      for (const c of tr.clips) {
        if (!this.fired.has(c.id) && c.t >= prev - 1e-9 && c.t <= hi) { this.fired.add(c.id); this.hooks.onStart?.({ track: tr, clip: c }); if (c.dur > 0) this.active.add(c.id); }
        else if (this.active.has(c.id) && hi >= c.t + c.dur) this._end(c.id);
        if (this.active.has(c.id)) this.hooks.onUpdate?.({ track: tr, clip: c }, clamp((hi - c.t) / (c.dur || 1)));
      }
    }
    if (wrapped) { for (const k of [...this.active]) this._end(k); this.playing = this.loop; this.time = this.loop ? this.time - end : end; this.fired.clear(); this.active.clear(); this.hooks.onFinish?.(); if (this.loop) this.seek(this.time); }
  }
}

export const SKILL_PRESETS = {
  Fireball: () => { const s = defaultSkill({ name: 'Fireball', duration: 1.6, tracks: [defaultTrack('anim', { name: 'ANIM' }), defaultTrack('vfx', { name: 'VFX' }), defaultTrack('sfx', { name: 'SFX' }), defaultTrack('flash', { name: 'LIGHT' }), defaultTrack('shake', { name: 'CAMERA' }), defaultTrack('event', { name: 'GAMEPLAY' })] });
    const T = s.tracks; T[0].clips.push(defaultClip('anim', { t: 0, dur: 0.6, ref: 'Cast' })); T[1].clips.push(defaultClip('vfx', { t: 0.1, dur: 0.5, ref: 'Magic Burst' }), defaultClip('vfx', { t: 0.7, dur: 0.8, ref: 'Fire' }));
    T[2].clips.push(defaultClip('sfx', { t: 0.05, dur: 0.6, ref: 'Magic Charge' }), defaultClip('sfx', { t: 0.7, dur: 0.9, ref: 'Fireball Cast' })); T[3].clips.push(defaultClip('flash', { t: 0.7, dur: 0.25, params: { color: '#ff9a3d', intensity: 5, range: 8 } }));
    T[4].clips.push(defaultClip('shake', { t: 0.7, dur: 0.3, params: { amount: 0.12, freq: 28 } })); T[5].clips.push(defaultClip('event', { t: 0.7, dur: 0, ref: 'spawn_projectile' })); return s; },
};
