'use client';

import { useRef, useMemo, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GameState, RayHit, SprayParticle } from '@/lib/types';
import {
  SPRAY_INTERVAL, SPRAY_RANGE, SPRAY_CONE_ANGLE, POINTS_PER_SPRAY,
  MAX_SPRAY_DOTS, DOT_HALF_SIZE, PARTICLE_SPEED, MAX_PARTICLES,
  CELL_SIZE, WALL_HEIGHT,
} from '@/lib/constants';
import { raycastMaze } from '@/lib/maze';
import { raycastTriangles } from '@/lib/sculpture-utils';

// Spray dot shader — circle-clipped quads
const sprayVertexShader = `
  attribute vec2 aUV;
  varying vec2 vUV;
  void main() {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    vUV = aUV;
  }
`;

const sprayFragmentShader = `
  varying vec2 vUV;
  uniform int uMode;
  void main() {
    if (dot(vUV, vUV) > 1.0) discard;
    float c = (uMode == 2) ? 1.0 : 0.0;
    gl_FragColor = vec4(c, c, c, 1.0);
  }
`;

// Particle shader
const particleVertexShader = `
  void main() {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = 4.0;
  }
`;

const particleFragmentShader = `
  uniform int uMode;
  void main() {
    float c = (uMode == 2) ? 1.0 : 0.0;
    gl_FragColor = vec4(c, c, c, 1.0);
  }
`;

interface SpraySystemProps {
  stateRef: React.RefObject<GameState>;
}

export default function SpraySystem({ stateRef }: SpraySystemProps) {
  // Pre-allocated spray dot buffer: MaxSprayDots * 6 verts * 5 floats (xyz + uv)
  const sprayPositions = useRef(new Float32Array(MAX_SPRAY_DOTS * 6 * 3));
  const sprayUVs = useRef(new Float32Array(MAX_SPRAY_DOTS * 6 * 2));
  const sprayDrawCount = useRef(0);
  const sprayGeoRef = useRef<THREE.BufferGeometry>(null);
  const sprayMatRef = useRef<THREE.ShaderMaterial>(null);

  // Particle buffers
  const particlePositions = useRef(new Float32Array(MAX_PARTICLES * 3));
  const particleGeoRef = useRef<THREE.BufferGeometry>(null);
  const particleMatRef = useRef<THREE.ShaderMaterial>(null);
  const particleDrawCount = useRef(0);

  const sprayUniforms = useMemo(() => ({
    uMode: { value: 0 },
  }), []);

  const particleUniforms = useMemo(() => ({
    uMode: { value: 0 },
  }), []);

  // Track right-click single-shot (consumed per frame)
  const rightClickPending = useRef(false);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 2) rightClickPending.current = true;
    };
    window.addEventListener('mousedown', onMouseDown);
    return () => window.removeEventListener('mousedown', onMouseDown);
  }, []);

  useFrame((_, delta) => {
    const state = stateRef.current;
    if (!state || !state.mazeGrid.length) return;

    const dt = Math.min(delta, 0.05);

    // Detect maze regeneration — reset spray buffers
    if (state.sprayDotCount === 0 && sprayDrawCount.current > 0) {
      sprayDrawCount.current = 0;
      if (sprayGeoRef.current) {
        sprayGeoRef.current.setDrawRange(0, 0);
      }
    }

    // Update uniforms
    if (sprayMatRef.current) sprayMatRef.current.uniforms.uMode.value = state.viewMode;
    if (particleMatRef.current) particleMatRef.current.uniforms.uMode.value = state.viewMode;

    // Spray logic
    if (state.mouseCaptured) {
      const spraying = state.mouseButtons.has(0); // left click
      const singleShot = rightClickPending.current;
      rightClickPending.current = false;

      if (spraying) {
        state.sprayTimer += dt;
        while (state.sprayTimer >= SPRAY_INTERVAL) {
          state.sprayTimer -= SPRAY_INTERVAL;
          doSpray(state, POINTS_PER_SPRAY, SPRAY_CONE_ANGLE);
        }
      } else {
        state.sprayTimer = 0;
      }

      if (singleShot) {
        doSpray(state, 1, 0);
      }
    }

    // Update particles
    updateParticles(state, dt);

    // Upload spray dots to buffer
    uploadSprayDots(state);

    // Upload particle positions
    uploadParticles(state);
  });

  function getForward(state: GameState): THREE.Vector3 {
    return new THREE.Vector3(
      Math.sin(state.yaw) * Math.cos(state.pitch),
      Math.sin(state.pitch),
      -Math.cos(state.yaw) * Math.cos(state.pitch),
    );
  }

  function getSprayOrigin(state: GameState): THREE.Vector3 {
    const fwd = getForward(state);
    return new THREE.Vector3(
      state.playerPos.x + fwd.x * 0.5 - 0,
      state.playerPos.y + fwd.y * 0.5 - 0.12,
      state.playerPos.z + fwd.z * 0.5 - 0,
    );
  }

  function doSpray(state: GameState, count: number, coneAngle: number): void {
    if (state.sprayDotCount >= MAX_SPRAY_DOTS) return;

    const sprayOrigin = getSprayOrigin(state);
    const fwd = getForward(state);

    // Find crosshair hit (camera center ray)
    let crosshairHit = raycastMaze(state.playerPos, fwd, state.mazeGrid, CELL_SIZE, WALL_HEIGHT, SPRAY_RANGE);
    for (const sc of state.sculptures) {
      const scHit = raycastTriangles(state.playerPos, fwd, sc, crosshairHit?.distance ?? SPRAY_RANGE);
      if (scHit) crosshairHit = scHit;
    }

    // Aim point
    const aimPoint = crosshairHit
      ? crosshairHit.position.clone()
      : new THREE.Vector3().addVectors(state.playerPos, fwd.clone().multiplyScalar(SPRAY_RANGE));

    for (let i = 0; i < count && state.sprayDotCount < MAX_SPRAY_DOTS && state.particles.length < MAX_PARTICLES; i++) {
      const aimDir = new THREE.Vector3().subVectors(aimPoint, sprayOrigin).normalize();
      const aimRight = new THREE.Vector3().crossVectors(aimDir, new THREE.Vector3(0, 1, 0)).normalize();
      const aimUp = new THREE.Vector3().crossVectors(aimRight, aimDir);

      let dir: THREE.Vector3;
      if (coneAngle > 0) {
        const angle = Math.random() * Math.PI * 2;
        const radius = Math.random() * coneAngle;
        dir = new THREE.Vector3()
          .copy(aimDir)
          .addScaledVector(aimRight, Math.cos(angle) * radius)
          .addScaledVector(aimUp, Math.sin(angle) * radius)
          .normalize();
      } else {
        dir = aimDir;
      }

      let hit = raycastMaze(sprayOrigin, dir, state.mazeGrid, CELL_SIZE, WALL_HEIGHT, SPRAY_RANGE);
      for (const sc of state.sculptures) {
        const scHit = raycastTriangles(sprayOrigin, dir, sc, hit?.distance ?? SPRAY_RANGE);
        if (scHit) hit = scHit;
      }

      if (hit) {
        state.particles.push({
          position: sprayOrigin.clone(),
          direction: dir.clone(),
          distTraveled: 0,
          targetDist: hit.distance,
          hit,
        });
        state.sprayDotCount++;
      }
    }
  }

  function updateParticles(state: GameState, dt: number): void {
    const step = PARTICLE_SPEED * dt;
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.distTraveled += step;
      p.position.addScaledVector(p.direction, step);

      if (p.distTraveled >= p.targetDist) {
        // Arrived — place the spray dot
        const center = p.hit.position.clone().addScaledVector(p.hit.normal, 0.001);
        addSprayQuad(state, center, p.hit.normal);
        state.particles.splice(i, 1);
      }
    }
  }

  function addSprayQuad(state: GameState, center: THREE.Vector3, normal: THREE.Vector3): void {
    // Build tangent basis
    let tangent: THREE.Vector3;
    if (Math.abs(normal.y) > 0.9) {
      tangent = new THREE.Vector3().crossVectors(normal, new THREE.Vector3(0, 0, 1)).normalize();
    } else {
      tangent = new THREE.Vector3().crossVectors(normal, new THREE.Vector3(0, 1, 0)).normalize();
    }
    const bitangent = new THREE.Vector3().crossVectors(normal, tangent);

    // Random rotation
    const rot = Math.random() * Math.PI * 2;
    const c = Math.cos(rot), s = Math.sin(rot);
    const t = new THREE.Vector3().copy(tangent).multiplyScalar(c).addScaledVector(bitangent, s);
    const b = new THREE.Vector3().copy(tangent).multiplyScalar(-s).addScaledVector(bitangent, c);

    // Size variation
    const size = DOT_HALF_SIZE * (0.7 + 0.6 * Math.random());

    const v0 = new THREE.Vector3().copy(center).addScaledVector(t, -size).addScaledVector(b, -size);
    const v1 = new THREE.Vector3().copy(center).addScaledVector(t, size).addScaledVector(b, -size);
    const v2 = new THREE.Vector3().copy(center).addScaledVector(t, size).addScaledVector(b, size);
    const v3 = new THREE.Vector3().copy(center).addScaledVector(t, -size).addScaledVector(b, size);

    const idx = sprayDrawCount.current * 6;
    const posArr = sprayPositions.current;
    const uvArr = sprayUVs.current;

    // Triangle 1: v0, v1, v2
    let pi = idx * 3;
    posArr[pi++] = v0.x; posArr[pi++] = v0.y; posArr[pi++] = v0.z;
    posArr[pi++] = v1.x; posArr[pi++] = v1.y; posArr[pi++] = v1.z;
    posArr[pi++] = v2.x; posArr[pi++] = v2.y; posArr[pi++] = v2.z;
    // Triangle 2: v0, v2, v3
    posArr[pi++] = v0.x; posArr[pi++] = v0.y; posArr[pi++] = v0.z;
    posArr[pi++] = v2.x; posArr[pi++] = v2.y; posArr[pi++] = v2.z;
    posArr[pi++] = v3.x; posArr[pi++] = v3.y; posArr[pi++] = v3.z;

    let ui = idx * 2;
    uvArr[ui++] = -1; uvArr[ui++] = -1;
    uvArr[ui++] = 1;  uvArr[ui++] = -1;
    uvArr[ui++] = 1;  uvArr[ui++] = 1;
    uvArr[ui++] = -1; uvArr[ui++] = -1;
    uvArr[ui++] = 1;  uvArr[ui++] = 1;
    uvArr[ui++] = -1; uvArr[ui++] = 1;

    sprayDrawCount.current++;
  }

  function uploadSprayDots(state: GameState): void {
    if (!sprayGeoRef.current) return;
    const geo = sprayGeoRef.current;

    const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
    const uvAttr = geo.getAttribute('aUV') as THREE.BufferAttribute;

    if (posAttr && sprayDrawCount.current > 0) {
      posAttr.needsUpdate = true;
      uvAttr.needsUpdate = true;
      geo.setDrawRange(0, sprayDrawCount.current * 6);
    }
  }

  function uploadParticles(state: GameState): void {
    if (!particleGeoRef.current) return;

    const arr = particlePositions.current;
    for (let i = 0; i < state.particles.length; i++) {
      arr[i * 3] = state.particles[i].position.x;
      arr[i * 3 + 1] = state.particles[i].position.y;
      arr[i * 3 + 2] = state.particles[i].position.z;
    }

    const posAttr = particleGeoRef.current.getAttribute('position') as THREE.BufferAttribute;
    if (posAttr) posAttr.needsUpdate = true;
    particleGeoRef.current.setDrawRange(0, state.particles.length);
    particleDrawCount.current = state.particles.length;
  }

  return (
    <>
      {/* Spray dots mesh — frustumCulled=false because the buffer is pre-allocated
           and bounding sphere would be wrong */}
      <mesh frustumCulled={false}>
        <bufferGeometry ref={sprayGeoRef}>
          <bufferAttribute
            attach="attributes-position"
            args={[sprayPositions.current, 3]}
            usage={THREE.DynamicDrawUsage}
          />
          <bufferAttribute
            attach="attributes-aUV"
            args={[sprayUVs.current, 2]}
            usage={THREE.DynamicDrawUsage}
          />
        </bufferGeometry>
        <shaderMaterial
          ref={sprayMatRef}
          vertexShader={sprayVertexShader}
          fragmentShader={sprayFragmentShader}
          uniforms={sprayUniforms}
          side={THREE.DoubleSide}
          depthWrite={true}
        />
      </mesh>

      {/* In-flight particles */}
      <points frustumCulled={false}>
        <bufferGeometry ref={particleGeoRef}>
          <bufferAttribute
            attach="attributes-position"
            args={[particlePositions.current, 3]}
            usage={THREE.DynamicDrawUsage}
          />
        </bufferGeometry>
        <shaderMaterial
          ref={particleMatRef}
          vertexShader={particleVertexShader}
          fragmentShader={particleFragmentShader}
          uniforms={particleUniforms}
        />
      </points>
    </>
  );
}
