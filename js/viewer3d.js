// Three.js viewer for brick sculptures.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { mergeGeometries } from 'three/addons/BufferGeometryUtils.js';
import { PALETTE } from './colors.js';
import { BRICK_H, PLATE_H } from './model3d.js';

export class BrickViewer {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#eef1f5');
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 2000);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.addEventListener('change', () => this.requestRender());

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.8);
    sun.position.set(0.6, 1, 0.8);
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight(0xffffff, 0.5);
    fill.position.set(-1, 0.3, -0.6);
    this.scene.add(fill);

    this.geoCache = new Map();
    this.matCache = new Map();
    this.group = null;
    this.stepGroups = [];

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    const loop = () => {
      requestAnimationFrame(loop);
      if (this.controls.update() || this.dirty) { this.dirty = false; this.renderer.render(this.scene, this.camera); }
    };
    loop();
  }

  requestRender() { this.dirty = true; }

  resize() {
    const w = this.container.clientWidth || 300, h = this.container.clientHeight || 300;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  geometry(dx, dz, h) {
    const key = `${dx}x${dz}x${h}`;
    if (this.geoCache.has(key)) return this.geoCache.get(key);
    const parts = [];
    const box = new THREE.BoxGeometry(dx - 0.04, h - 0.02, dz - 0.04);
    box.translate(dx / 2, h / 2, dz / 2);
    parts.push(box);
    for (let i = 0; i < dx; i++) for (let j = 0; j < dz; j++) {
      const stud = new THREE.CylinderGeometry(0.3, 0.3, 0.18, 16);
      stud.translate(i + 0.5, h + 0.09, j + 0.5);
      parts.push(stud);
    }
    const g = mergeGeometries(parts);
    parts.forEach(p => p.dispose());
    this.geoCache.set(key, g);
    return g;
  }

  material(color, highlight) {
    const key = `${color}|${highlight ? 1 : 0}`;
    if (this.matCache.has(key)) return this.matCache.get(key);
    const m = new THREE.MeshStandardMaterial({
      color: new THREE.Color(PALETTE[color].hex),
      roughness: 0.38, metalness: 0,
      emissive: highlight ? new THREE.Color(0x2a2a2a) : new THREE.Color(0),
    });
    this.matCache.set(key, m);
    return m;
  }

  setModel(model) {
    if (this.group) this.scene.remove(this.group);
    this.model = model;
    this.group = new THREE.Group();
    this.stepGroups = model.steps.map(() => new THREE.Group());
    this.stepGroups.forEach(g => this.group.add(g));
    const hasBase = model.steps[0] && model.steps[0].layer === -1;
    const LH = model.layerH || BRICK_H;
    const yOf = layer => (layer < 0 ? 0 : (hasBase ? PLATE_H : 0) + layer * LH);
    for (const b of model.bricks) {
      const h = b.layer < 0 ? PLATE_H : LH;
      const mesh = new THREE.Mesh(this.geometry(b.dx, b.dz, h), this.material(b.color, false));
      mesh.position.set(b.x, yOf(b.layer), b.z);
      mesh.userData.color = b.color;
      this.stepGroups[b.step].add(mesh);
    }
    // centre the model
    const height = yOf(model.L);
    this.group.position.set(-model.W / 2, 0, -model.D / 2);
    this.scene.add(this.group);
    const r = Math.max(model.W, height, model.D);
    this.target = new THREE.Vector3(0, height / 2, 0);
    this.controls.target.copy(this.target);
    this.camera.position.set(r * 0.9, height / 2 + r * 0.55, r * 1.9);
    this.camera.near = r / 100; this.camera.far = r * 20;
    this.camera.updateProjectionMatrix();
    this.showStep(null);
  }

  // Show steps 0..step (null = everything); highlight the current step.
  showStep(step) {
    this.stepGroups.forEach((g, i) => {
      g.visible = step === null || i <= step;
      const hl = step !== null && i === step;
      g.children.forEach(m => (m.material = this.material(m.userData.color, hl)));
    });
    this.requestRender();
  }

  snapshot() {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }
}
