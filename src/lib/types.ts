import * as THREE from 'three';

export interface RayHit {
  position: THREE.Vector3;
  normal: THREE.Vector3;
  distance: number;
}

export interface SprayParticle {
  position: THREE.Vector3;
  direction: THREE.Vector3;
  distTraveled: number;
  targetDist: number;
  hit: RayHit;
}

export interface SprayDot {
  center: THREE.Vector3;
  normal: THREE.Vector3;
}

export interface SculptureData {
  worldVerts: Float32Array;
  localVerts: Float32Array;
  position: THREE.Vector3;
  scale: number;
  yRotation: number;
  aabbMin: THREE.Vector3;
  aabbMax: THREE.Vector3;
  collisionGrid: boolean[][];
  gridOriginX: number;
  gridOriginZ: number;
  gridW: number;
  gridH: number;
}

export enum ViewMode {
  WhiteWallsBlackPaint = 0,
  DebugGrid = 1,
  BlackWallsWhitePaint = 2,
}

export interface GameState {
  // Player
  playerPos: THREE.Vector3;
  yaw: number;
  pitch: number;

  // Maze
  mazeGrid: number[][];
  gridW: number;
  gridH: number;

  // Sculptures
  sculptures: SculptureData[];

  // Spray
  sprayVerts: number[];
  sprayDotCount: number;
  sprayTimer: number;
  sprayFloatsUploaded: number;

  // Particles
  particles: SprayParticle[];

  // View
  viewMode: ViewMode;

  // Input
  mouseCaptured: boolean;
  firstFrame: boolean;

  // Keys currently pressed
  keys: Set<string>;
  mouseButtons: Set<number>;

  // Maze geometry (for renderer)
  mazeGeometry: Float32Array | null;

  // Regeneration flag
  needsRegeneration: boolean;
}
