'use client';

import { useRef, useEffect, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GameState, SculptureData } from '@/lib/types';
import { CELL_SIZE, SCULPTURE_TARGET_SIZE } from '@/lib/constants';
import { computeNormalizedScale, createSculptureData } from '@/lib/sculpture-utils';

const sculptureVertexShader = `
  varying vec3 vWorldPos;
  void main() {
    vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const sculptureFragmentShader = `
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
    vec3 dx = dFdx(vWorldPos);
    vec3 dy = dFdy(vWorldPos);
    vec3 n = normalize(cross(dx, dy));
    vec3 lightDir = normalize(vec3(0.3, 1.0, 0.2));
    float diff = 0.4 + 0.4 * max(dot(abs(n), lightDir), 0.0);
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

interface SculpturesProps {
  stateRef: React.RefObject<GameState>;
  regenerationCounter: React.RefObject<number>;
}

interface SculptureMeshData {
  localVerts: Float32Array;
  position: THREE.Vector3;
  scale: number;
  yRotation: number;
}

export default function Sculptures({ stateRef, regenerationCounter }: SculpturesProps) {
  const [meshes, setMeshes] = useState<SculptureMeshData[]>([]);
  const loadedObjMeshes = useRef<Float32Array[]>([]);
  const lastRegenRef = useRef(-1);
  const matRefs = useRef<THREE.ShaderMaterial[]>([]);
  const modelsLoaded = useRef(false);
  const placedForRegen = useRef(-1);

  // Load OBJ files once
  useEffect(() => {
    const loader = new OBJLoader();

    // Discover all .obj files via the API route
    fetch('/api/models')
      .then(r => r.json())
      .then((modelFiles: string[]) => {
        if (modelFiles.length === 0) {
          modelsLoaded.current = true;
          return;
        }

        const promises = modelFiles.map(file =>
          new Promise<Float32Array | null>((resolve) => {
            loader.load(
              `/models/${file}`,
              (group) => {
                const verts: number[] = [];
                group.traverse((child) => {
                  if ((child as THREE.Mesh).isMesh) {
                    const mesh = child as THREE.Mesh;
                    const geo = mesh.geometry;
                    const posAttr = geo.getAttribute('position');
                    if (posAttr) {
                      const index = geo.getIndex();
                      if (index) {
                        for (let i = 0; i < index.count; i++) {
                          const idx = index.getX(i);
                          verts.push(posAttr.getX(idx), posAttr.getY(idx), posAttr.getZ(idx));
                        }
                      } else {
                        for (let i = 0; i < posAttr.count; i++) {
                          verts.push(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
                        }
                      }
                    }
                  }
                });
                resolve(verts.length > 0 ? new Float32Array(verts) : null);
              },
              undefined,
              () => resolve(null),
            );
          })
        );

        Promise.all(promises).then(results => {
          loadedObjMeshes.current = results.filter((r): r is Float32Array => r !== null);
          modelsLoaded.current = true;
          console.log(`[Sculptures] Loaded ${loadedObjMeshes.current.length} models, verts: ${loadedObjMeshes.current.map(v => v.length / 3)}`);
        });
      })
      .catch(() => {
        modelsLoaded.current = true;
      });
  }, []);

  // Place sculptures when maze regenerates OR when models finish loading
  useFrame(() => {
    const state = stateRef.current;
    if (!state || !state.mazeGrid.length) return;

    // Need to place if: regeneration happened, or models just loaded and we haven't placed yet
    const needsPlace =
      lastRegenRef.current !== regenerationCounter.current ||
      (modelsLoaded.current && placedForRegen.current !== regenerationCounter.current && loadedObjMeshes.current.length > 0 && state.sculptures.length === 0);

    if (needsPlace) {
      lastRegenRef.current = regenerationCounter.current!;
      placeSculptures(state);
    }

    // Update shader uniforms
    for (const mat of matRefs.current) {
      if (mat) mat.uniforms.uMode.value = state.viewMode;
    }
  });

  function isOpenArea(grid: number[][], cx: number, cz: number): boolean {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (cx + dx < 0 || cz + dz < 0 || cx + dx >= grid.length || cz + dz >= grid[0].length) return false;
        if (grid[cx + dx][cz + dz] !== 0) return false;
      }
    }
    return true;
  }

  function placeSculptures(state: GameState): void {
    state.sculptures = [];
    const newMeshes: SculptureMeshData[] = [];

    if (loadedObjMeshes.current.length === 0) {
      setMeshes([]);
      return;
    }

    // Only mark as placed once we actually have models to place
    placedForRegen.current = regenerationCounter.current!;

    const spawnGx = Math.floor(state.playerPos.x / CELL_SIZE);
    const spawnGz = Math.floor(state.playerPos.z / CELL_SIZE);

    const openCells: [number, number][] = [];
    for (let gx = 3; gx <= 5; gx++) {
      for (let gz = 3; gz <= 5; gz++) {
        if (gx === spawnGx && gz === spawnGz) continue;
        if (!isOpenArea(state.mazeGrid, gx, gz)) continue;
        openCells.push([gx, gz]);
      }
    }

    for (let i = 0; i < loadedObjMeshes.current.length && openCells.length > 0; i++) {
      const idx = Math.floor(Math.random() * openCells.length);
      const [cx, cz] = openCells[idx];
      openCells.splice(idx, 1);

      const worldX = (cx + 0.5) * CELL_SIZE;
      const worldZ = (cz + 0.5) * CELL_SIZE;
      const rotation = Math.random() * Math.PI * 2;

      const normalizedScale = computeNormalizedScale(loadedObjMeshes.current[i], SCULPTURE_TARGET_SIZE);
      const sculptureData = createSculptureData(
        loadedObjMeshes.current[i],
        new THREE.Vector3(worldX, 0, worldZ),
        normalizedScale,
        rotation,
      );

      state.sculptures.push(sculptureData);
      newMeshes.push({
        localVerts: loadedObjMeshes.current[i],
        position: new THREE.Vector3(worldX, 0, worldZ),
        scale: normalizedScale,
        yRotation: rotation,
      });
    }

    matRefs.current = [];
    console.log(`[Sculptures] Placed ${newMeshes.length} sculptures. Positions:`, newMeshes.map(m => `(${m.position.x.toFixed(1)}, ${m.position.z.toFixed(1)}) scale=${m.scale.toFixed(4)}`));
    setMeshes(newMeshes);
  }

  return (
    <>
      {meshes.map((meshData, i) => (
        <mesh
          key={`sculpture-${i}-${meshData.position.x}-${meshData.position.z}`}
          position={meshData.position}
          rotation={[0, meshData.yRotation, 0]}
          scale={[meshData.scale, meshData.scale, meshData.scale]}
        >
          <bufferGeometry>
            <bufferAttribute
              attach="attributes-position"
              args={[meshData.localVerts, 3]}
            />
          </bufferGeometry>
          <shaderMaterial
            ref={(ref) => {
              if (ref) matRefs.current[i] = ref;
            }}
            vertexShader={sculptureVertexShader}
            fragmentShader={sculptureFragmentShader}
            uniforms={{
              uMode: { value: stateRef.current?.viewMode ?? 0 },
            }}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}
    </>
  );
}
