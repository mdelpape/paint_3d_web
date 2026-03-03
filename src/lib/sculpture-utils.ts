import * as THREE from 'three';
import { RayHit, SculptureData } from './types';
import { COLLISION_CELL_SIZE } from './constants';

/**
 * Computes a scale factor that makes the model's largest dimension equal to targetSize.
 */
export function computeNormalizedScale(verts: Float32Array, targetSize: number): number {
  if (verts.length < 3) return 1;

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  for (let i = 0; i < verts.length; i += 3) {
    const x = verts[i], y = verts[i + 1], z = verts[i + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }

  const extent = Math.max(maxX - minX, maxY - minY, maxZ - minZ);
  if (extent < 1e-6) return 1;
  return targetSize / extent;
}

/**
 * Transform local-space vertices to world space given position, scale, and Y rotation.
 * Returns the world vertices and AABB.
 */
export function transformVertices(
  localVerts: Float32Array,
  position: THREE.Vector3,
  scale: number,
  yRotation: number,
): { worldVerts: Float32Array; aabbMin: THREE.Vector3; aabbMax: THREE.Vector3 } {
  const cosR = Math.cos(yRotation);
  const sinR = Math.sin(yRotation);
  const vertCount = localVerts.length / 3;
  const worldVerts = new Float32Array(localVerts.length);

  const aabbMin = new THREE.Vector3(Infinity, Infinity, Infinity);
  const aabbMax = new THREE.Vector3(-Infinity, -Infinity, -Infinity);

  for (let i = 0; i < vertCount; i++) {
    const lx = localVerts[i * 3] * scale;
    const ly = localVerts[i * 3 + 1] * scale;
    const lz = localVerts[i * 3 + 2] * scale;

    // Rotate around Y axis then translate
    const wx = lx * cosR + lz * sinR + position.x;
    const wy = ly + position.y;
    const wz = -lx * sinR + lz * cosR + position.z;

    worldVerts[i * 3] = wx;
    worldVerts[i * 3 + 1] = wy;
    worldVerts[i * 3 + 2] = wz;

    aabbMin.x = Math.min(aabbMin.x, wx);
    aabbMin.y = Math.min(aabbMin.y, wy);
    aabbMin.z = Math.min(aabbMin.z, wz);
    aabbMax.x = Math.max(aabbMax.x, wx);
    aabbMax.y = Math.max(aabbMax.y, wy);
    aabbMax.z = Math.max(aabbMax.z, wz);
  }

  return { worldVerts, aabbMin, aabbMax };
}

/**
 * Build a 2D collision grid from world-space triangle XZ projections.
 */
export function buildCollisionGrid(
  worldVerts: Float32Array,
  aabbMin: THREE.Vector3,
  aabbMax: THREE.Vector3,
): { grid: boolean[][]; originX: number; originZ: number; w: number; h: number } {
  const originX = aabbMin.x;
  const originZ = aabbMin.z;
  const w = Math.ceil((aabbMax.x - aabbMin.x) / COLLISION_CELL_SIZE) + 1;
  const h = Math.ceil((aabbMax.z - aabbMin.z) / COLLISION_CELL_SIZE) + 1;

  const grid: boolean[][] = [];
  for (let gx = 0; gx < w; gx++) {
    grid[gx] = new Array(h).fill(false);
  }

  // Rasterize each triangle's XZ footprint into the grid
  for (let i = 0; i < worldVerts.length; i += 9) {
    const triMinX = Math.min(worldVerts[i], worldVerts[i + 3], worldVerts[i + 6]);
    const triMaxX = Math.max(worldVerts[i], worldVerts[i + 3], worldVerts[i + 6]);
    const triMinZ = Math.min(worldVerts[i + 2], worldVerts[i + 5], worldVerts[i + 8]);
    const triMaxZ = Math.max(worldVerts[i + 2], worldVerts[i + 5], worldVerts[i + 8]);

    const cellMinX = Math.max(0, Math.floor((triMinX - originX) / COLLISION_CELL_SIZE));
    const cellMaxX = Math.min(w - 1, Math.floor((triMaxX - originX) / COLLISION_CELL_SIZE));
    const cellMinZ = Math.max(0, Math.floor((triMinZ - originZ) / COLLISION_CELL_SIZE));
    const cellMaxZ = Math.min(h - 1, Math.floor((triMaxZ - originZ) / COLLISION_CELL_SIZE));

    for (let gx = cellMinX; gx <= cellMaxX; gx++) {
      for (let gz = cellMinZ; gz <= cellMaxZ; gz++) {
        grid[gx][gz] = true;
      }
    }
  }

  return { grid, originX, originZ, w, h };
}

/**
 * Check if a circle (player) collides with a sculpture's collision grid.
 */
export function collidesWithCircle(sculpture: SculptureData, posX: number, posZ: number, radius: number): boolean {
  // Quick AABB rejection in XZ
  if (posX + radius < sculpture.aabbMin.x || posX - radius > sculpture.aabbMax.x ||
      posZ + radius < sculpture.aabbMin.z || posZ - radius > sculpture.aabbMax.z) {
    return false;
  }

  const cellMinX = Math.max(0, Math.floor((posX - radius - sculpture.gridOriginX) / COLLISION_CELL_SIZE));
  const cellMaxX = Math.min(sculpture.gridW - 1, Math.floor((posX + radius - sculpture.gridOriginX) / COLLISION_CELL_SIZE));
  const cellMinZ = Math.max(0, Math.floor((posZ - radius - sculpture.gridOriginZ) / COLLISION_CELL_SIZE));
  const cellMaxZ = Math.min(sculpture.gridH - 1, Math.floor((posZ + radius - sculpture.gridOriginZ) / COLLISION_CELL_SIZE));

  for (let gx = cellMinX; gx <= cellMaxX; gx++) {
    for (let gz = cellMinZ; gz <= cellMaxZ; gz++) {
      if (!sculpture.collisionGrid[gx][gz]) continue;

      // Circle-vs-cell overlap
      const cellX0 = sculpture.gridOriginX + gx * COLLISION_CELL_SIZE;
      const cellZ0 = sculpture.gridOriginZ + gz * COLLISION_CELL_SIZE;
      const cellX1 = cellX0 + COLLISION_CELL_SIZE;
      const cellZ1 = cellZ0 + COLLISION_CELL_SIZE;

      const closestX = Math.max(cellX0, Math.min(posX, cellX1));
      const closestZ = Math.max(cellZ0, Math.min(posZ, cellZ1));
      const dx = posX - closestX;
      const dz = posZ - closestZ;
      if (dx * dx + dz * dz < radius * radius) return true;
    }
  }

  return false;
}

/**
 * Moller-Trumbore ray-triangle intersection with AABB early-out.
 */
export function raycastTriangles(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  sculpture: SculptureData,
  maxDist: number,
): RayHit | null {
  // AABB rejection
  if (!rayHitsAABB(origin, dir, sculpture.aabbMin, sculpture.aabbMax, maxDist)) {
    return null;
  }

  const worldVerts = sculpture.worldVerts;
  let bestT = maxDist;
  const bestNormal = new THREE.Vector3();
  let found = false;

  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const h = new THREE.Vector3();
  const s = new THREE.Vector3();
  const q = new THREE.Vector3();

  for (let i = 0; i < worldVerts.length; i += 9) {
    const v0x = worldVerts[i], v0y = worldVerts[i + 1], v0z = worldVerts[i + 2];
    const v1x = worldVerts[i + 3], v1y = worldVerts[i + 4], v1z = worldVerts[i + 5];
    const v2x = worldVerts[i + 6], v2y = worldVerts[i + 7], v2z = worldVerts[i + 8];

    e1.set(v1x - v0x, v1y - v0y, v1z - v0z);
    e2.set(v2x - v0x, v2y - v0y, v2z - v0z);
    h.crossVectors(dir, e2);
    const a = e1.dot(h);

    if (a > -1e-6 && a < 1e-6) continue;

    const f = 1.0 / a;
    s.set(origin.x - v0x, origin.y - v0y, origin.z - v0z);
    const u = f * s.dot(h);
    if (u < 0 || u > 1) continue;

    q.crossVectors(s, e1);
    const v = f * dir.dot(q);
    if (v < 0 || u + v > 1) continue;

    const t = f * e2.dot(q);
    if (t > 0.001 && t < bestT) {
      bestT = t;
      bestNormal.crossVectors(e1, e2).normalize();
      if (bestNormal.dot(dir) > 0) bestNormal.negate();
      found = true;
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

function rayHitsAABB(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  bmin: THREE.Vector3,
  bmax: THREE.Vector3,
  maxDist: number,
): boolean {
  let tmin = 0;
  let tmax = maxDist;

  const axes: ['x', 'y', 'z'] = ['x', 'y', 'z'];
  for (const axis of axes) {
    const o = origin[axis];
    const d = dir[axis];
    const mn = bmin[axis];
    const mx = bmax[axis];

    if (Math.abs(d) < 1e-8) {
      if (o < mn || o > mx) return false;
    } else {
      const inv = 1.0 / d;
      let t1 = (mn - o) * inv;
      let t2 = (mx - o) * inv;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return false;
    }
  }

  return true;
}

/**
 * Create a SculptureData from local vertices with given transform.
 */
export function createSculptureData(
  localVerts: Float32Array,
  position: THREE.Vector3,
  scale: number,
  yRotation: number,
): SculptureData {
  const { worldVerts, aabbMin, aabbMax } = transformVertices(localVerts, position, scale, yRotation);
  const collision = buildCollisionGrid(worldVerts, aabbMin, aabbMax);

  return {
    worldVerts,
    localVerts,
    position: position.clone(),
    scale,
    yRotation,
    aabbMin,
    aabbMax,
    collisionGrid: collision.grid,
    gridOriginX: collision.originX,
    gridOriginZ: collision.originZ,
    gridW: collision.w,
    gridH: collision.h,
  };
}
