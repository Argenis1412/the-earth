import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { getLang, t } from '../i18n/index.js';
import { BODY_BY_ID, ORBITING_IDS, bodyVisualRadius, poleDirection } from './bodies.js';
import {
  MOON_MEAN_DISTANCE_KM,
  centuriesSinceJ2000,
  eclipticToScene,
  heliocentricPosition,
  moonGeocentricPosition,
  moonOrbitPoints,
  orbitPoints,
} from './kepler.js';
import { createPlanetMaterial, setPlanetTexture } from './planetMaterial.js';
import { greenwichMeanSiderealAngle, spinRate } from './rotation.js';
import { MOON_VISUAL_ORBIT, compressVector } from './scale.js';
import { paintBodyTexture, paintGlowTexture, paintRingTexture } from './textures.js';
import {
  SPEED_PRESET_BY_ID,
  moonVisibilityFactor,
  trailDurationMs,
} from './simulation.js';

/** Distance from the Earth (scene units) beyond which the camera frames the whole system. */
export const OVERVIEW_DISTANCE = 700;
/** The Earth's own orbit line is cut open this far around the Earth so it doesn't skewer the globe. */
const EARTH_ORBIT_GAP = 3;
const ORBIT_COLOR = {
  mercury: '#a39c94',
  venus: '#e6c27a',
  earth: '#6fa8ff',
  mars: '#e0774c',
  jupiter: '#e3bd90',
  saturn: '#eedaa0',
  uranus: '#8fd6dc',
  neptune: '#5f85f0',
  pluto: '#c7a98a',
};
/** Texture build order: the most visible bodies first. */
const TEXTURE_ORDER = ['sun', 'moon', 'mars', 'jupiter', 'saturn', 'mercury', 'venus', 'uranus', 'neptune', 'pluto'];

/** Orbit lines are invisible up close (so the default Earth view stays clean) and fade in over this range. */
const LINES_FADE_FROM = 8;
const LINES_FADE_TO = 18;
/** A label is hidden once the camera is farther than this many times the body's distance from the Sun. */
const LABEL_FAR_FACTOR = 20;
const UP = new THREE.Vector3(0, 1, 0);
const toV3 = ({ x, y, z }) => new THREE.Vector3(x, y, z);
const clamp01 = (x) => Math.min(Math.max(x, 0), 1);
const smoothstep = (a, b, x) => {
  const k = clamp01((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};

function drawLabel(canvas, text) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = '600 34px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgba(3, 5, 10, 0.92)';
  ctx.strokeText(text, canvas.width / 2, canvas.height / 2 + 2);
  ctx.fillStyle = '#e8edf5';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2);
}

/**
 * Builds the Sun, the eight planets, Pluto and the Moon around the existing Earth.
 * Supports realistic orbital Keplerian movement, trails, and Earth sidereal rotation.
 *
 * @param {{
 *   globe: ReturnType<import('../globe/createGlobe.js').createGlobe>,
 *   date?: Date,
 *   reduceMotion?: boolean,
 * }} options
 */
export function createSolarSystem({ globe, date = new Date(), reduceMotion = false }) {
  const { scene, camera, renderer, addUpdater } = globe;
  const anisotropy = renderer.capabilities.getMaxAnisotropy();

  // --- Simulation State ---------------------------------------------------
  let simTime = date.getTime();
  let playing = false;
  let speedPresetId = 'day';
  let direction = 1;
  let trailsEnabled = true;
  let cameraFocus = 'earth'; // 'earth' | 'sun'

  const changeListeners = new Set();
  const notifyChange = () => {
    const curDate = new Date(simTime);
    changeListeners.forEach((cb) => cb(curDate, playing, speedPresetId, direction));
  };

  // Align initial Earth rotation with Greenwich Mean Sidereal Time
  if (globe.setEarthRotationAngle) {
    globe.setEarthRotationAngle(greenwichMeanSiderealAngle(date));
    globe.releaseEarthRotation();
  }

  // --- Positions (scene frame, compressed) ---------------------------------
  let T = centuriesSinceJ2000(new Date(simTime));
  const helio = {};
  for (const id of ORBITING_IDS) {
    helio[id] = toV3(compressVector(eclipticToScene(heliocentricPosition(id, T))));
  }
  const earthPos = helio.earth.clone();

  const system = new THREE.Group();
  system.name = 'solar-system';
  system.position.copy(earthPos).negate();
  scene.add(system);

  /** Unit vector from the Earth towards the Sun. */
  const sunDirection = system.position.clone().normalize();

  // Register dynamic target tracker with globe OrbitControls
  globe.setTargetTracker?.(() => {
    if (cameraFocus === 'sun') {
      return system.position;
    }
    return null;
  });

  // --- Helpers ------------------------------------------------------------
  const disposables = [];
  const lineMaterials = [];
  const lines = [];
  const bodies = new Map();
  const labels = [];

  function addLine(points, color, opacity, parent, width = 1.4) {
    const flat = [];
    for (const p of points) flat.push(p.x, p.y, p.z);
    const geometry = new LineGeometry();
    geometry.setPositions(flat);
    const base = new THREE.Color(color).multiplyScalar(opacity);
    const material = new LineMaterial({ color: base.clone(), linewidth: width });
    material.resolution.set(innerWidth, innerHeight);
    const line = new Line2(geometry, material);
    line.visible = false;
    parent.add(line);
    lineMaterials.push(material);
    lines.push({ line, material, base });
    disposables.push(geometry, material);
    return { line, geometry, material };
  }

  function addLabel(id, parent, radius, position, farLimit = Infinity) {
    const canvas = Object.assign(document.createElement('canvas'), { width: 256, height: 64 });
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      sizeAttenuation: false,
      opacity: 0,
    });
    const sprite = new THREE.Sprite(material);
    sprite.center.set(0.5, 0);
    sprite.scale.set(0.08, 0.02, 1);
    sprite.position.copy(position ?? new THREE.Vector3(0, radius * 1.25, 0));
    sprite.renderOrder = 10;
    sprite.visible = false;
    parent.add(sprite);
    disposables.push(texture, material);
    const label = { id, sprite, canvas, texture, radius, farLimit };
    labels.push(label);
    drawLabel(canvas, t(`solar.${id}`));
    texture.needsUpdate = true;
    return label;
  }

  /** Group → tilt (pole direction) → spinning mesh. */
  function addBody(id, parent, position) {
    const def = BODY_BY_ID[id];
    const radius = bodyVisualRadius(id);
    const group = new THREE.Group();
    group.position.copy(position);
    parent.add(group);

    const tilt = new THREE.Group();
    tilt.quaternion.setFromUnitVectors(UP, toV3(poleDirection(id)));
    group.add(tilt);

    const material =
      id === 'sun' ? new THREE.MeshBasicMaterial({ color: def.color }) : createPlanetMaterial(def.color);
    const geometry = new THREE.SphereGeometry(radius, 64, 48);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = id;
    mesh.userData.bodyId = id;
    tilt.add(mesh);
    disposables.push(geometry, material);

    const body = {
      id,
      group,
      tilt,
      mesh,
      material,
      radius,
      spin: reduceMotion || def.rotationHours == null ? 0 : spinRate(def.rotationHours),
    };
    bodies.set(id, body);
    addLabel(id, group, radius, undefined, id === 'sun' ? Infinity : LABEL_FAR_FACTOR * position.length());
    return body;
  }

  // --- Sun ----------------------------------------------------------------
  const sun = addBody('sun', system, new THREE.Vector3(0, 0, 0));
  const glowTexture = new THREE.CanvasTexture(paintGlowTexture());
  glowTexture.colorSpace = THREE.SRGBColorSpace;
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  glow.scale.setScalar(sun.radius * 2 * 3.4);
  sun.group.add(glow);
  disposables.push(glowTexture, glow.material);

  // --- Planets (the Earth is the existing globe) --------------------------
  for (const id of ORBITING_IDS) {
    if (id === 'earth') continue;
    addBody(id, system, helio[id]);
  }

  // Saturn's rings live in the equatorial plane of its tilt group.
  {
    const saturn = bodies.get('saturn');
    const inner = saturn.radius * 1.24;
    const outer = saturn.radius * 2.27;
    const geometry = new THREE.RingGeometry(inner, outer, 160, 1);
    const pos = geometry.attributes.position;
    const uv = geometry.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const r = Math.hypot(pos.getX(i), pos.getY(i));
      uv.setXY(i, (r - inner) / (outer - inner), 0.5);
    }
    const texture = new THREE.CanvasTexture(paintRingTexture());
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = anisotropy;
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const rings = new THREE.Mesh(geometry, material);
    rings.rotation.x = -Math.PI / 2;
    saturn.tilt.add(rings);
    disposables.push(geometry, texture, material);
  }

  // --- Orbit lines --------------------------------------------------------
  let earthOrbitLineObj = null;
  function computeEarthOrbitPoints(currentEarthPos, currentT) {
    let points = orbitPoints('earth', currentT, 256).map((p) => toV3(compressVector(eclipticToScene(p))));
    points = points.slice(0, -1);
    let nearest = 0;
    points.forEach((p, i) => {
      if (p.distanceTo(currentEarthPos) < points[nearest].distanceTo(currentEarthPos)) nearest = i;
    });
    points = points.slice(nearest).concat(points.slice(0, nearest));
    let start = 0;
    while (start < points.length && points[start].distanceTo(currentEarthPos) < EARTH_ORBIT_GAP) start++;
    let end = points.length - 1;
    while (end > start && points[end].distanceTo(currentEarthPos) < EARTH_ORBIT_GAP) end--;
    return points.slice(start, end + 1);
  }

  for (const id of ORBITING_IDS) {
    if (id === 'earth') {
      const pts = computeEarthOrbitPoints(earthPos, T);
      earthOrbitLineObj = addLine(pts, ORBIT_COLOR.earth, 0.6, system);
    } else {
      const points = orbitPoints(id, T, 256).map((p) => toV3(compressVector(eclipticToScene(p))));
      addLine(points, ORBIT_COLOR[id], 0.5, system);
    }
  }

  // --- Earth label (the globe itself is not ours to modify) ----------------
  addLabel('earth', scene, 1, new THREE.Vector3(0, 1.3, 0));

  // --- Moon (geocentric, so it hangs off the scene, not the system) --------
  const moonRadius = bodyVisualRadius('moon');
  const moonGroup = new THREE.Group();
  scene.add(moonGroup);
  const moonMaterial = createPlanetMaterial(BODY_BY_ID.moon.color);
  const moonGeometry = new THREE.SphereGeometry(moonRadius, 48, 32);
  const moonMesh = new THREE.Mesh(moonGeometry, moonMaterial);
  moonMesh.name = 'moon';
  moonMesh.userData.bodyId = 'moon';
  moonGroup.add(moonMesh);
  disposables.push(moonGeometry, moonMaterial);
  addLabel('moon', moonGroup, moonRadius, undefined, 150);

  const km2scene = MOON_VISUAL_ORBIT / MOON_MEAN_DISTANCE_KM;
  moonGroup.position.copy(toV3(eclipticToScene(moonGeocentricPosition(T)))).multiplyScalar(km2scene);
  const moonOrbitLine = addLine(
    moonOrbitPoints(T, 128).map((p) => toV3(eclipticToScene(p)).multiplyScalar(km2scene)),
    '#9aa3b5',
    0.35,
    scene,
    1.1,
  );
  bodies.set('moon', { id: 'moon', group: moonGroup, mesh: moonMesh, material: moonMaterial, radius: moonRadius, spin: 0 });

  /** Tidal lock: the near-side meridian (+Z of the mesh) always faces the Earth. */
  const moonPole = toV3(poleDirection('moon'));
  const basisX = new THREE.Vector3();
  const basisZ = new THREE.Vector3();
  const basisMatrix = new THREE.Matrix4();
  function orientMoon() {
    basisZ.copy(moonGroup.position).negate().normalize();
    basisZ.addScaledVector(moonPole, -basisZ.dot(moonPole)).normalize();
    basisX.crossVectors(moonPole, basisZ).normalize();
    basisMatrix.makeBasis(basisX, moonPole, basisZ);
    moonMesh.quaternion.setFromRotationMatrix(basisMatrix);
  }
  orientMoon();

  // --- Trails (Line2 with fading vertex colors) ----------------------------
  const trails = new Map();
  function createTrail(id, parent, baseHex) {
    const maxPoints = 80;
    const geometry = new LineGeometry();
    const material = new LineMaterial({
      linewidth: 2.2,
      vertexColors: true,
      transparent: false,
    });
    material.resolution.set(innerWidth, innerHeight);
    const line = new Line2(geometry, material);
    line.visible = false;
    parent.add(line);
    lineMaterials.push(material);
    disposables.push(geometry, material);

    const baseColor = new THREE.Color(baseHex);
    return {
      id,
      line,
      geometry,
      material,
      baseColor,
      points: [], // { pos: THREE.Vector3, t: number }
      maxPoints,
    };
  }

  for (const id of ORBITING_IDS) {
    trails.set(id, createTrail(id, system, ORBIT_COLOR[id]));
  }
  trails.set('moon', createTrail('moon', scene, '#b9b9bd'));

  function clearAllTrails() {
    for (const trail of trails.values()) {
      trail.points.length = 0;
      trail.line.visible = false;
    }
  }

  function updateTrail(trail, currentPos, curSimTime, durationMs) {
    if (!trailsEnabled) {
      trail.line.visible = false;
      return;
    }

    // Add current point
    const pts = trail.points;
    const last = pts[pts.length - 1];
    if (!last || last.pos.distanceTo(currentPos) > 0.08 || Math.abs(curSimTime - last.t) > durationMs * 0.05) {
      pts.push({ pos: currentPos.clone(), t: curSimTime });
    }

    // Prune expired points
    while (pts.length > 2 && Math.abs(curSimTime - pts[0].t) > durationMs) {
      pts.shift();
    }
    if (pts.length > trail.maxPoints) {
      pts.splice(0, pts.length - trail.maxPoints);
    }

    if (pts.length < 3) {
      trail.line.visible = false;
      return;
    }

    const flatPos = [];
    const flatColors = [];
    const count = pts.length;
    const tmpColor = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const p = pts[i].pos;
      flatPos.push(p.x, p.y, p.z);
      const alpha = (i + 1) / count;
      const eased = Math.pow(alpha, 1.8);
      tmpColor.copy(trail.baseColor).multiplyScalar(0.08 + 0.92 * eased);
      flatColors.push(tmpColor.r, tmpColor.g, tmpColor.b);
    }

    trail.geometry.setPositions(flatPos);
    trail.geometry.setColors(flatColors);
    trail.line.visible = true;
  }

  // --- Lighting direction per body ----------------------------------------
  function updateSunDirections() {
    for (const body of bodies.values()) {
      if (!body.material.uniforms) continue;
      const dir = body.material.uniforms.uSunDir.value;
      if (body.id === 'moon') dir.copy(system.position).sub(moonGroup.position);
      else dir.copy(body.group.position).negate();
      dir.normalize();
    }
  }
  updateSunDirections();

  // --- Update all orbital positions for a specific date -------------------
  let lastMoonOrbitT = T;
  function updatePositionsAt(currentDate) {
    T = centuriesSinceJ2000(currentDate);

    // Compute heliocentric positions
    for (const id of ORBITING_IDS) {
      helio[id] = toV3(compressVector(eclipticToScene(heliocentricPosition(id, T))));
    }
    earthPos.copy(helio.earth);

    // Move system so Earth is at origin (0,0,0)
    system.position.copy(earthPos).negate();
    sunDirection.copy(system.position).normalize();
    globe.setSunWorldDirection(sunDirection);

    // Update planetary bodies
    for (const id of ORBITING_IDS) {
      if (id === 'earth') continue;
      const body = bodies.get(id);
      if (body) body.group.position.copy(helio[id]);
    }

    // Refresh cut in Earth orbit line so it stays synchronized
    if (earthOrbitLineObj) {
      const pts = computeEarthOrbitPoints(earthPos, T);
      const flat = [];
      for (const p of pts) flat.push(p.x, p.y, p.z);
      earthOrbitLineObj.geometry.setPositions(flat);
    }

    // Update Moon position and orientation
    moonGroup.position.copy(toV3(eclipticToScene(moonGeocentricPosition(T)))).multiplyScalar(km2scene);
    orientMoon();

    // Periodically update Moon orbit line geometry (nodal precession)
    if (Math.abs(T - lastMoonOrbitT) > 0.0005) {
      lastMoonOrbitT = T;
      const moonPts = moonOrbitPoints(T, 128).map((p) => toV3(eclipticToScene(p)).multiplyScalar(km2scene));
      const flat = [];
      for (const p of moonPts) flat.push(p.x, p.y, p.z);
      moonOrbitLine.geometry.setPositions(flat);
    }

    // Update lighting direction
    updateSunDirections();

    // Update trails
    const curMs = currentDate.getTime();
    for (const id of ORBITING_IDS) {
      const pos = helio[id];
      const trail = trails.get(id);
      if (trail) {
        updateTrail(trail, pos, curMs, trailDurationMs(id));
      }
    }
    const moonTrail = trails.get('moon');
    if (moonTrail) {
      updateTrail(moonTrail, moonGroup.position, curMs, trailDurationMs('moon'));
    }
  }

  // --- Interplanetary Route & Markers -------------------------------------
  let activeRoute = null; // { idA: string, idB: string }
  const routeGeom = new LineGeometry();
  const routeMat = new LineMaterial({
    linewidth: 2.8,
    vertexColors: true,
    transparent: true,
    opacity: 0.88,
  });
  routeMat.resolution.set(innerWidth, innerHeight);
  lineMaterials.push(routeMat);
  const routeLine = new Line2(routeGeom, routeMat);
  routeLine.visible = false;
  routeLine.renderOrder = 20;
  scene.add(routeLine);
  disposables.push(routeGeom, routeMat);

  function createMarkerSprite(letter, colorHex) {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.beginPath();
    ctx.arc(64, 64, 46, 0, Math.PI * 2);
    ctx.fillStyle = colorHex;
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    ctx.font = 'bold 56px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(letter, 64, 67);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(5, 5, 1);
    sprite.visible = false;
    sprite.renderOrder = 25;
    scene.add(sprite);
    disposables.push(texture, material);
    return sprite;
  }

  const markerA = createMarkerSprite('A', '#ff7a59');
  const markerB = createMarkerSprite('B', '#4cc9f0');

  function getBodyWorldPosition(id, out = new THREE.Vector3()) {
    if (id === 'earth') {
      return out.set(0, 0, 0);
    }
    if (id === 'sun') {
      return sun.group.getWorldPosition(out);
    }
    if (id === 'moon') {
      return moonGroup.getWorldPosition(out);
    }
    const b = bodies.get(id);
    if (b) {
      return b.group.getWorldPosition(out);
    }
    return out.set(0, 0, 0);
  }

  const posA = new THREE.Vector3();
  const posB = new THREE.Vector3();
  function updateInterplanetaryRoute() {
    if (!activeRoute) {
      routeLine.visible = false;
      markerA.visible = false;
      markerB.visible = false;
      return;
    }
    getBodyWorldPosition(activeRoute.idA, posA);
    getBodyWorldPosition(activeRoute.idB, posB);

    routeGeom.setPositions([posA.x, posA.y, posA.z, posB.x, posB.y, posB.z]);
    // Coral (#ff7a59) -> RGB(1.0, 0.478, 0.349), Cyan (#4cc9f0) -> RGB(0.298, 0.788, 0.941)
    routeGeom.setColors([1.0, 0.478, 0.349, 0.298, 0.788, 0.941]);
    routeLine.computeLineDistances();
    routeLine.visible = true;

    const radA = activeRoute.idA === 'earth' ? 1.0 : (bodies.get(activeRoute.idA)?.radius || 1.0);
    const radB = activeRoute.idB === 'earth' ? 1.0 : (bodies.get(activeRoute.idB)?.radius || 1.0);
    markerA.position.copy(posA).addScaledVector(UP, radA * 1.5 + 1.2);
    markerB.position.copy(posB).addScaledVector(UP, radB * 1.5 + 1.2);

    const distCamA = camera.position.distanceTo(posA);
    const distCamB = camera.position.distanceTo(posB);
    markerA.scale.setScalar(Math.max(2.5, Math.min(20, distCamA * 0.035)));
    markerB.scale.setScalar(Math.max(2.5, Math.min(20, distCamB * 0.035)));
    markerA.visible = true;
    markerB.visible = true;
  }

  // --- Per-frame update ---------------------------------------------------
  const worldPos = new THREE.Vector3();
  const rayDir = new THREE.Vector3();
  const toCenter = new THREE.Vector3();
  const bodyWorldPos = new THREE.Vector3();
  const earthCenter = new THREE.Vector3(0, 0, 0);

  function sphereOcclusion(labelId, distSq) {
    let minVis = 1;
    const testSphere = (center, radius) => {
      toCenter.subVectors(center, camera.position);
      const t = toCenter.dot(rayDir) / distSq;
      if (t <= 0 || t >= 1) return;
      const perp = Math.sqrt(Math.max(0, toCenter.lengthSq() - t * t * distSq));
      minVis = Math.min(minVis, smoothstep(radius * 0.95, radius * 1.15, perp));
    };
    if (labelId !== 'earth') testSphere(earthCenter, 1);
    for (const [id, body] of bodies) {
      if (id === labelId) continue;
      if (id === 'moon' && !body.mesh.visible) continue;
      body.group.getWorldPosition(bodyWorldPos);
      testSphere(bodyWorldPos, body.radius);
      if (minVis <= 0.01) return 0;
    }
    return minVis;
  }
  addUpdater((dt) => {
    // 1. Advance simulation clock if playing
    if (playing) {
      const preset = SPEED_PRESET_BY_ID[speedPresetId] || SPEED_PRESET_BY_ID.day;
      const deltaSimSeconds = dt * preset.secondsPerSec * direction;
      simTime += deltaSimSeconds * 1000;
      const simDate = new Date(simTime);

      updatePositionsAt(simDate);

      // Earth sidereal rotation synchronization
      const absSpeed = preset.secondsPerSec;
      if (absSpeed <= 86400) {
        // Precise Greenwich Mean Sidereal Time alignment
        globe.setEarthRotationAngle(greenwichMeanSiderealAngle(simDate));
      } else {
        // High simulation speed: release to smooth real-time spin
        globe.releaseEarthRotation();
      }

      notifyChange();
    }

    // 2. Body axial rotation (planets)
    for (const body of bodies.values()) {
      if (body.spin) body.mesh.rotation.y += body.spin * dt;
    }

    // 3. Moon visibility factor at high speeds (fade out to avoid strobe aliasing)
    const preset = SPEED_PRESET_BY_ID[speedPresetId] || SPEED_PRESET_BY_ID.day;
    const moonVis = playing ? moonVisibilityFactor(preset.secondsPerSec) : 1.0;
    bodies.get('moon').mesh.visible = moonVis > 0.02;
    moonOrbitLine.line.visible = moonVis > 0.02 && camera.position.length() >= LINES_FADE_FROM;

    // 4. Orbit lines fade with distance
    const distToCenter = cameraFocus === 'sun'
      ? camera.position.distanceTo(system.position)
      : camera.position.length();
    const fade = smoothstep(LINES_FADE_FROM, LINES_FADE_TO, distToCenter);
    for (const { line, material, base } of lines) {
      if (line === moonOrbitLine.line && moonVis <= 0.02) continue;
      line.visible = fade > 0.01;
      if (line.visible) material.color.copy(base).multiplyScalar(fade);
    }

    // 5. Labels visibility
    for (const label of labels) {
      if (label.id === 'moon' && moonVis <= 0.02) {
        label.sprite.visible = false;
        continue;
      }
      label.sprite.getWorldPosition(worldPos);
      rayDir.subVectors(worldPos, camera.position);
      const dist = rayDir.length();
      const near = clamp01((dist - 8 * label.radius) / (4 * label.radius));
      const far = Number.isFinite(label.farLimit)
        ? clamp01((label.farLimit * 1.25 - dist) / (label.farLimit * 0.25))
        : 1;
      const occlusion = dist > 0 ? sphereOcclusion(label.id, dist * dist) : 1;
      const opacity = near * far * occlusion;
      label.sprite.material.opacity = opacity;
      label.sprite.visible = opacity > 0.01;
    }

    // 6. Interplanetary route line & markers
    if (activeRoute) {
      updateInterplanetaryRoute();
    }
  });

  // --- Progressive texture generation -------------------------------------
  let disposed = false;
  let queue = 0;
  function buildNextTexture() {
    if (disposed || queue >= TEXTURE_ORDER.length) return;
    const id = TEXTURE_ORDER[queue++];
    try {
      const canvas = paintBodyTexture(id);
      const body = bodies.get(id);
      if (canvas && body) {
        if (id === 'sun') {
          const tex = new THREE.CanvasTexture(canvas);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = anisotropy;
          tex.wrapS = THREE.RepeatWrapping;
          body.material.map = tex;
          body.material.color.set(0xffffff);
          body.material.needsUpdate = true;
        } else {
          setPlanetTexture(body.material, canvas, anisotropy);
        }
      }
    } catch (error) {
      console.error(`Texture for ${id} failed`, error);
    }
    setTimeout(buildNextTexture, 40);
  }
  setTimeout(buildNextTexture, 300);

  // --- Language & resize --------------------------------------------------
  function setLanguage(lang = getLang()) {
    for (const label of labels) {
      drawLabel(label.canvas, t(`solar.${label.id}`, {}, lang));
      label.texture.needsUpdate = true;
    }
  }
  const onResize = () => lineMaterials.forEach((m) => m.resolution.set(innerWidth, innerHeight));
  addEventListener('resize', onResize);

  // --- Camera framing for the "Solar system" button -----------------------
  const eclipticNormal = toV3(eclipticToScene({ x: 0, y: 0, z: 1 }));
  const side = new THREE.Vector3().crossVectors(eclipticNormal, sunDirection).normalize();
  const elevation = (35 * Math.PI) / 180;
  const overviewDirection = eclipticNormal
    .clone()
    .multiplyScalar(Math.sin(elevation))
    .addScaledVector(side, Math.cos(elevation))
    .normalize();

  function focusSun() {
    cameraFocus = 'sun';
    globe.flyTo(overviewDirection, OVERVIEW_DISTANCE, 2.4, system.position);
  }

  function focusEarth() {
    cameraFocus = 'earth';
    globe.resetView?.();
  }

  function focusBody(bodyId) {
    if (bodyId === 'earth') {
      focusEarth();
      return;
    }
    if (bodyId === 'sun') {
      focusSun();
      return;
    }
    cameraFocus = 'body';
    const targetPos = new THREE.Vector3();
    getBodyWorldPosition(bodyId, targetPos);
    const body = bodies.get(bodyId);
    const radius = body?.radius || 2;
    const viewDist = Math.max(radius * 10, 16);
    globe.flyTo(overviewDirection, viewDist, 1.8, targetPos);
  }

  function getBodyMeshList() {
    const list = [];
    for (const b of bodies.values()) {
      if (b.mesh) list.push(b.mesh);
    }
    return list;
  }

  function dispose() {
    disposed = true;
    removeEventListener('resize', onResize);
    scene.remove(system, moonGroup, routeLine, markerA, markerB);
    for (const label of labels) label.sprite.parent?.remove(label.sprite);
    for (const item of disposables) item.dispose?.();
    bodies.forEach((b) => b.material.uniforms?.uMap.value.dispose?.());
  }

  return {
    system,
    bodies,
    get date() {
      return new Date(simTime);
    },
    sunDirection,
    overviewDirection,
    overviewDistance: OVERVIEW_DISTANCE,
    focusSun,
    focusEarth,
    focusBody,
    resetFocus() {
      cameraFocus = 'earth';
    },
    getBodyMeshList,
    getBodyWorldPosition,
    setInterplanetaryRoute: (idA, idB) => {
      activeRoute = { idA, idB };
      updateInterplanetaryRoute();
    },
    clearInterplanetaryRoute: () => {
      activeRoute = null;
      updateInterplanetaryRoute();
    },
    hasInterplanetaryRoute: () => Boolean(activeRoute),
    setLanguage,
    // Simulation API
    getSimTime: () => new Date(simTime),
    setSimTime: (newDate) => {
      simTime = newDate.getTime();
      clearAllTrails();
      updatePositionsAt(newDate);
      notifyChange();
    },
    isPlaying: () => playing,
    setPlaying: (play) => {
      playing = play;
      if (!playing) globe.releaseEarthRotation();
      notifyChange();
    },
    getSpeedPresetId: () => speedPresetId,
    setSpeedPresetId: (id) => {
      if (SPEED_PRESET_BY_ID[id]) {
        speedPresetId = id;
        clearAllTrails();
        notifyChange();
      }
    },
    getDirection: () => direction,
    setDirection: (dir) => {
      if (dir === 1 || dir === -1) {
        direction = dir;
        clearAllTrails();
        notifyChange();
      }
    },
    resetToToday: () => {
      simTime = Date.now();
      clearAllTrails();
      updatePositionsAt(new Date(simTime));
      notifyChange();
    },
    setTrailsEnabled: (enabled) => {
      trailsEnabled = enabled;
      if (!enabled) clearAllTrails();
    },
    onSimulationChange: (cb) => {
      changeListeners.add(cb);
      return () => changeListeners.delete(cb);
    },
    dispose,
  };
}
