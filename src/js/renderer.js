'use strict';
/* ============ 2. RENDERER / SCENE ============ */
const canvas = document.getElementById('c');
/* the renderer itself is created by src/gfx (WebGPU -> WebGL2 -> classic WebGL) and injected as `renderer` / `maxAniso` */

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2('#201f22', .0098);
const camera = new THREE.PerspectiveCamera(55, 1, .1, 300);

