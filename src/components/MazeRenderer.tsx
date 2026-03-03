'use client';

import { useRef, useMemo, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GameState } from '@/lib/types';

const mazeVertexShader = `
  varying vec3 vWorldPos;
  void main() {
    vWorldPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const mazeFragmentShader = `
  varying vec3 vWorldPos;
  uniform int uMode;

  void main() {
    if (uMode == 0) {
      gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0);
      return;
    }
    if (uMode == 2) {
      gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
      return;
    }
    // Derive surface normal from screen-space derivatives
    vec3 dx = dFdx(vWorldPos);
    vec3 dy = dFdy(vWorldPos);
    vec3 n = normalize(cross(dx, dy));

    // Simple directional lighting
    vec3 lightDir = normalize(vec3(0.3, 1.0, 0.2));
    float diff = 0.4 + 0.4 * max(dot(abs(n), lightDir), 0.0);

    // Grid lines at cell boundaries
    float cs = 2.0;
    vec3 f = fract(vWorldPos / cs);
    float edge = 1.0;
    float lineW = 0.03;
    if (f.x < lineW || f.x > 1.0 - lineW) edge = 0.7;
    if (f.y < lineW || f.y > 1.0 - lineW) edge = 0.7;
    if (f.z < lineW || f.z > 1.0 - lineW) edge = 0.7;

    float c = diff * edge;
    gl_FragColor = vec4(c * 0.85, c * 0.88, c * 0.92, 1.0);
  }
`;

interface MazeRendererProps {
  stateRef: React.RefObject<GameState>;
  regenerationCounter: React.RefObject<number>;
}

export default function MazeRenderer({ stateRef, regenerationCounter }: MazeRendererProps) {
  const meshRef = useRef<THREE.Mesh>(null);
  const geoRef = useRef<THREE.BufferGeometry>(null);
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const lastRegenRef = useRef(-1);

  const uniforms = useMemo(() => ({
    uMode: { value: 0 },
  }), []);

  useFrame(() => {
    const state = stateRef.current;
    if (!state) return;

    // Update uniform
    if (matRef.current) {
      matRef.current.uniforms.uMode.value = state.viewMode;
    }

    // Check if we need to rebuild geometry
    if (lastRegenRef.current !== regenerationCounter.current && state.mazeGeometry) {
      lastRegenRef.current = regenerationCounter.current!;

      if (geoRef.current) {
        geoRef.current.dispose();
      }

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(state.mazeGeometry, 3));
      geometry.computeBoundingSphere();

      if (meshRef.current) {
        meshRef.current.geometry = geometry;
      }
      geoRef.current = geometry;
    }
  });

  return (
    <mesh ref={meshRef}>
      <bufferGeometry ref={geoRef} />
      <shaderMaterial
        ref={matRef}
        vertexShader={mazeVertexShader}
        fragmentShader={mazeFragmentShader}
        uniforms={uniforms}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}
