import * as THREE from 'three';
import { RayHit } from './types';

/**
 * Generates a maze grid using recursive backtracking.
 * Returns number[][] (2D array) where 1=wall, 0=open.
 * Grid dimensions are (2*mazeW+1, 2*mazeH+1).
 */
export function generate(mazeW: number, mazeH: number, seed?: number): number[][] {
  const rng = seed !== undefined ? seededRandom(seed) : Math.random;
  const gw = 2 * mazeW + 1;
  const gh = 2 * mazeH + 1;

  // Fill everything as wall
  const grid: number[][] = [];
  for (let x = 0; x < gw; x++) {
    grid[x] = [];
    for (let z = 0; z < gh; z++) {
      grid[x][z] = 1;
    }
  }

  // Carve maze using recursive backtracking
  grid[1][1] = 0;
  const stack: [number, number][] = [[1, 1]];

  const dx = [0, 0, -2, 2];
  const dz = [-2, 2, 0, 0];

  while (stack.length > 0) {
    const [cx, cz] = stack[stack.length - 1];
    const neighbors: [number, number, number, number][] = [];

    for (let i = 0; i < 4; i++) {
      const nx = cx + dx[i];
      const nz = cz + dz[i];
      if (nx > 0 && nx < gw - 1 && nz > 0 && nz < gh - 1 && grid[nx][nz] === 1) {
        neighbors.push([nx, nz, cx + dx[i] / 2, cz + dz[i] / 2]);
      }
    }

    if (neighbors.length > 0) {
      const chosen = neighbors[Math.floor(rng() * neighbors.length)];
      grid[chosen[2]][chosen[3]] = 0;
      grid[chosen[0]][chosen[1]] = 0;
      stack.push([chosen[0], chosen[1]]);
    } else {
      stack.pop();
    }
  }

  return grid;
}

/**
 * Clears a rectangular room in the grid (avoids outer border).
 */
export function addRoom(grid: number[][], startX: number, startZ: number, w: number, h: number): void {
  const gw = grid.length;
  const gh = grid[0].length;
  for (let x = startX; x < startX + w && x < gw - 1; x++) {
    for (let z = startZ; z < startZ + h && z < gh - 1; z++) {
      if (x > 0 && z > 0) {
        grid[x][z] = 0;
      }
    }
  }
}

/**
 * Builds triangle mesh for all visible faces of the maze.
 * Returns Float32Array of xyz positions (3 floats per vertex, 6 verts per quad).
 */
export function buildMazeGeometry(grid: number[][], cellSize: number, wallHeight: number): Float32Array {
  const gw = grid.length;
  const gh = grid[0].length;
  const verts: number[] = [];

  for (let gx = 0; gx < gw; gx++) {
    for (let gz = 0; gz < gh; gz++) {
      if (grid[gx][gz] !== 0) continue;

      const x0 = gx * cellSize;
      const x1 = (gx + 1) * cellSize;
      const z0 = gz * cellSize;
      const z1 = (gz + 1) * cellSize;
      const y0 = 0;
      const y1 = wallHeight;

      // Floor (y=0)
      addQuad(verts, x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1);

      // Ceiling (y=wallHeight)
      addQuad(verts, x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0);

      // Wall on -X side
      if (gx === 0 || grid[gx - 1][gz] === 1)
        addQuad(verts, x0, y0, z1, x0, y0, z0, x0, y1, z0, x0, y1, z1);

      // Wall on +X side
      if (gx === gw - 1 || grid[gx + 1][gz] === 1)
        addQuad(verts, x1, y0, z0, x1, y0, z1, x1, y1, z1, x1, y1, z0);

      // Wall on -Z side
      if (gz === 0 || grid[gx][gz - 1] === 1)
        addQuad(verts, x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0);

      // Wall on +Z side
      if (gz === gh - 1 || grid[gx][gz + 1] === 1)
        addQuad(verts, x1, y0, z1, x0, y0, z1, x0, y1, z1, x1, y1, z1);
    }
  }

  return new Float32Array(verts);
}

function addQuad(
  verts: number[],
  x0: number, y0: number, z0: number,
  x1: number, y1: number, z1: number,
  x2: number, y2: number, z2: number,
  x3: number, y3: number, z3: number,
): void {
  // Triangle 1
  verts.push(x0, y0, z0, x1, y1, z1, x2, y2, z2);
  // Triangle 2
  verts.push(x0, y0, z0, x2, y2, z2, x3, y3, z3);
}

/**
 * DDA raycaster against the maze grid.
 * Checks walls (grid cells), floor (y=0), and ceiling (y=wallHeight).
 */
export function raycastMaze(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  grid: number[][],
  cellSize: number,
  wallHeight: number,
  maxDist: number,
): RayHit | null {
  const gw = grid.length;
  const gh = grid[0].length;

  let bestT = maxDist;
  const bestNormal = new THREE.Vector3();
  let found = false;

  // Floor hit (y=0 plane)
  if (Math.abs(dir.y) > 1e-6) {
    const tFloor = -origin.y / dir.y;
    if (tFloor > 0.001 && tFloor < bestT) {
      const px = origin.x + dir.x * tFloor;
      const pz = origin.z + dir.z * tFloor;
      const gx = Math.floor(px / cellSize);
      const gz = Math.floor(pz / cellSize);
      if (gx >= 0 && gz >= 0 && gx < gw && gz < gh && grid[gx][gz] === 0) {
        bestT = tFloor;
        bestNormal.set(0, 1, 0);
        found = true;
      }
    }

    // Ceiling hit (y=wallHeight plane)
    const tCeil = (wallHeight - origin.y) / dir.y;
    if (tCeil > 0.001 && tCeil < bestT) {
      const px = origin.x + dir.x * tCeil;
      const pz = origin.z + dir.z * tCeil;
      const gx = Math.floor(px / cellSize);
      const gz = Math.floor(pz / cellSize);
      if (gx >= 0 && gz >= 0 && gx < gw && gz < gh && grid[gx][gz] === 0) {
        bestT = tCeil;
        bestNormal.set(0, -1, 0);
        found = true;
      }
    }
  }

  // Wall DDA in XZ plane
  if (Math.abs(dir.x) > 1e-8 || Math.abs(dir.z) > 1e-8) {
    const stepX = dir.x >= 0 ? 1 : -1;
    const stepZ = dir.z >= 0 ? 1 : -1;

    let gridX = Math.floor(origin.x / cellSize);
    let gridZ = Math.floor(origin.z / cellSize);
    gridX = Math.max(0, Math.min(gridX, gw - 1));
    gridZ = Math.max(0, Math.min(gridZ, gh - 1));

    let tMaxX: number, tMaxZ: number, tDeltaX: number, tDeltaZ: number;

    if (Math.abs(dir.x) > 1e-8) {
      const invDirX = 1.0 / dir.x;
      tDeltaX = Math.abs(cellSize * invDirX);
      tMaxX = dir.x >= 0
        ? ((gridX + 1) * cellSize - origin.x) * invDirX
        : (gridX * cellSize - origin.x) * invDirX;
    } else {
      tMaxX = Infinity;
      tDeltaX = Infinity;
    }

    if (Math.abs(dir.z) > 1e-8) {
      const invDirZ = 1.0 / dir.z;
      tDeltaZ = Math.abs(cellSize * invDirZ);
      tMaxZ = dir.z >= 0
        ? ((gridZ + 1) * cellSize - origin.z) * invDirZ
        : (gridZ * cellSize - origin.z) * invDirZ;
    } else {
      tMaxZ = Infinity;
      tDeltaZ = Infinity;
    }

    for (let i = 0; i < 200; i++) {
      let face: number;
      let t: number;

      if (tMaxX < tMaxZ) {
        t = tMaxX;
        gridX += stepX;
        tMaxX += tDeltaX;
        face = 0; // hit X-face
      } else {
        t = tMaxZ;
        gridZ += stepZ;
        tMaxZ += tDeltaZ;
        face = 1; // hit Z-face
      }

      if (t > bestT) break;
      if (gridX < 0 || gridZ < 0 || gridX >= gw || gridZ >= gh) break;

      if (grid[gridX][gridZ] === 1) {
        const y = origin.y + dir.y * t;
        if (y >= 0 && y <= wallHeight) {
          bestT = t;
          if (face === 0) {
            bestNormal.set(-stepX, 0, 0);
          } else {
            bestNormal.set(0, 0, -stepZ);
          }
          found = true;
          break;
        }
      }
    }
  }

  if (!found) return null;

  return {
    position: new THREE.Vector3(
      origin.x + dir.x * bestT,
      origin.y + dir.y * bestT,
      origin.z + dir.z * bestT,
    ),
    normal: bestNormal.clone(),
    distance: bestT,
  };
}

function seededRandom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) & 0xffffffff;
    return (s >>> 0) / 0xffffffff;
  };
}
