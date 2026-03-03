'use client';

import { useRef, useEffect, useCallback } from 'react';
import { Canvas } from '@react-three/fiber';
import { GameState, ViewMode } from '@/lib/types';
import { CELL_SIZE, WALL_HEIGHT, EYE_HEIGHT, MAZE_W, MAZE_H } from '@/lib/constants';
import { generate, addRoom, buildMazeGeometry } from '@/lib/maze';
import { useFrame, useThree } from '@react-three/fiber';
import Player from './Player';
import MazeRenderer from './MazeRenderer';
import SpraySystem from './SpraySystem';
import Sculptures from './Sculptures';
import Crosshair from './Crosshair';
import * as THREE from 'three';

function SceneBackground({ stateRef }: { stateRef: React.RefObject<GameState> }) {
  const { scene } = useThree();
  useFrame(() => {
    const state = stateRef.current;
    if (!state) return;
    if (state.viewMode === ViewMode.BlackWallsWhitePaint) {
      scene.background = new THREE.Color(0, 0, 0);
    } else {
      scene.background = new THREE.Color(1, 1, 1);
    }
  });
  return null;
}

function createInitialState(): GameState {
  return {
    playerPos: new THREE.Vector3(0, EYE_HEIGHT, 0),
    yaw: 0,
    pitch: 0,
    mazeGrid: [],
    gridW: 0,
    gridH: 0,
    sculptures: [],
    sprayVerts: [],
    sprayDotCount: 0,
    sprayTimer: 0,
    sprayFloatsUploaded: 0,
    particles: [],
    viewMode: ViewMode.WhiteWallsBlackPaint,
    mouseCaptured: false,
    firstFrame: true,
    keys: new Set(),
    mouseButtons: new Set(),
    mazeGeometry: null,
    needsRegeneration: false,
  };
}

export default function Game() {
  const stateRef = useRef<GameState>(createInitialState());
  const viewModeRef = useRef(0); // separate ref for React re-render on view mode change
  const mazeGeoRef = useRef<Float32Array | null>(null);
  const regenerationCounter = useRef(0);
  const forceUpdateRef = useRef(0);

  const generateMaze = useCallback(() => {
    const state = stateRef.current;

    const grid = generate(MAZE_W, MAZE_H);
    const gw = grid.length;
    const gh = grid[0].length;

    // Carve rooms
    addRoom(grid, 2, 2, 5, 5);
    addRoom(grid, gw - 7, gh - 7, 5, 5);
    addRoom(grid, Math.floor(gw / 2) - 2, Math.floor(gh / 2) - 2, 5, 5);

    state.mazeGrid = grid;
    state.gridW = gw;
    state.gridH = gh;

    // Build geometry
    const geo = buildMazeGeometry(grid, CELL_SIZE, WALL_HEIGHT);
    state.mazeGeometry = geo;
    mazeGeoRef.current = geo;

    // Place player
    state.playerPos.set(3.5 * CELL_SIZE, EYE_HEIGHT, 3.5 * CELL_SIZE);
    state.yaw = 0;
    state.pitch = 0;

    // Reset spray
    state.sprayVerts = [];
    state.sprayDotCount = 0;
    state.sprayTimer = 0;
    state.sprayFloatsUploaded = 0;
    state.particles = [];

    // Reset sculptures (will be filled by Sculptures component)
    state.sculptures = [];

    regenerationCounter.current++;
  }, []);

  // Generate initial maze
  useEffect(() => {
    generateMaze();
  }, [generateMaze]);

  // Keyboard listeners
  useEffect(() => {
    const state = stateRef.current;

    const onKeyDown = (e: KeyboardEvent) => {
      state.keys.add(e.code);

      if (e.code === 'KeyV') {
        state.viewMode = ((state.viewMode + 1) % 3) as ViewMode;
        viewModeRef.current = state.viewMode;
      }
      if (e.code === 'KeyC') {
        state.viewMode = ((state.viewMode + 2) % 3) as ViewMode;
        viewModeRef.current = state.viewMode;
      }
      if (e.code === 'KeyR') {
        generateMaze();
      }
      if (e.code === 'Tab') {
        e.preventDefault();
        if (state.mouseCaptured) {
          document.exitPointerLock();
          state.mouseCaptured = false;
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      state.keys.delete(e.code);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [generateMaze]);

  // Mouse button listeners
  useEffect(() => {
    const state = stateRef.current;

    const onMouseDown = (e: MouseEvent) => {
      state.mouseButtons.add(e.button);
    };
    const onMouseUp = (e: MouseEvent) => {
      state.mouseButtons.delete(e.button);
    };

    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);

    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  return (
    <div style={{ width: '100vw', height: '100vh', position: 'relative' }}>
      <Canvas
        gl={{ antialias: false }}
        camera={{ fov: 60, near: 0.05, far: 200 }}
        style={{ width: '100%', height: '100%' }}
        onPointerDown={(e) => {
          const state = stateRef.current;
          if (!state.mouseCaptured) {
            (e.target as HTMLCanvasElement).requestPointerLock();
            state.mouseCaptured = true;
            state.firstFrame = true;
          }
        }}
      >
        <SceneBackground stateRef={stateRef} />
        <Player stateRef={stateRef} />
        <MazeRenderer stateRef={stateRef} regenerationCounter={regenerationCounter} />
        <SpraySystem stateRef={stateRef} />
        <Sculptures stateRef={stateRef} regenerationCounter={regenerationCounter} />
      </Canvas>
      <Crosshair stateRef={stateRef} />
    </div>
  );
}
