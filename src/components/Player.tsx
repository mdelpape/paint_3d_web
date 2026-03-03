'use client';

import { useRef, useEffect } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { GameState } from '@/lib/types';
import { MOVE_SPEED, MOUSE_SENS, PLAYER_RADIUS, CELL_SIZE } from '@/lib/constants';
import { collidesWithCircle } from '@/lib/sculpture-utils';

interface PlayerProps {
  stateRef: React.RefObject<GameState>;
}

export default function Player({ stateRef }: PlayerProps) {
  const { camera } = useThree();
  const rightClickedRef = useRef(false);

  // Mouse look via pointer lock
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      const state = stateRef.current;
      if (!state || !state.mouseCaptured) return;

      if (state.firstFrame) {
        state.firstFrame = false;
        return;
      }

      state.yaw += e.movementX * MOUSE_SENS;
      state.pitch -= e.movementY * MOUSE_SENS;
      state.pitch = Math.max(-1.5, Math.min(1.5, state.pitch));
    };

    const onPointerLockChange = () => {
      const state = stateRef.current;
      if (!state) return;
      if (!document.pointerLockElement) {
        state.mouseCaptured = false;
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 2) {
        rightClickedRef.current = true;
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('pointerlockchange', onPointerLockChange);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('contextmenu', onContextMenu);

    return () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('contextmenu', onContextMenu);
    };
  }, [stateRef]);

  useFrame((_, delta) => {
    const state = stateRef.current;
    if (!state) return;

    const dt = Math.min(delta, 0.05); // cap delta to prevent tunneling

    // Camera direction
    const forward = new THREE.Vector3(
      Math.sin(state.yaw) * Math.cos(state.pitch),
      Math.sin(state.pitch),
      -Math.cos(state.yaw) * Math.cos(state.pitch),
    );

    const forwardFlat = new THREE.Vector3(
      Math.sin(state.yaw), 0, -Math.cos(state.yaw),
    ).normalize();

    const right = new THREE.Vector3(
      Math.cos(state.yaw), 0, Math.sin(state.yaw),
    );

    // Movement
    const move = new THREE.Vector3(0, 0, 0);
    if (state.keys.has('KeyW')) move.add(forwardFlat);
    if (state.keys.has('KeyS')) move.sub(forwardFlat);
    if (state.keys.has('KeyA')) move.sub(right);
    if (state.keys.has('KeyD')) move.add(right);

    if (move.lengthSq() > 0.0001) {
      move.normalize().multiplyScalar(MOVE_SPEED * dt);
      tryMove(state, move);
    }

    // Update camera
    camera.position.copy(state.playerPos);
    const target = new THREE.Vector3().addVectors(state.playerPos, forward);
    camera.lookAt(target);

    // Handle right-click single shot
    if (rightClickedRef.current) {
      rightClickedRef.current = false;
      // Signal to SpraySystem - set a flag
      (state as GameState & { rightClickShot?: boolean }).rightClickShot = true;
    }
  });

  return null;
}

function isBlocked(state: GameState, pos: THREE.Vector3): boolean {
  const r = PLAYER_RADIUS;
  const minX = Math.floor((pos.x - r) / CELL_SIZE);
  const maxX = Math.floor((pos.x + r) / CELL_SIZE);
  const minZ = Math.floor((pos.z - r) / CELL_SIZE);
  const maxZ = Math.floor((pos.z + r) / CELL_SIZE);

  for (let gx = minX; gx <= maxX; gx++) {
    for (let gz = minZ; gz <= maxZ; gz++) {
      if (gx < 0 || gz < 0 || gx >= state.gridW || gz >= state.gridH || state.mazeGrid[gx][gz] === 1) {
        return true;
      }
    }
  }

  for (const sc of state.sculptures) {
    if (collidesWithCircle(sc, pos.x, pos.z, r)) {
      return true;
    }
  }

  return false;
}

function tryMove(state: GameState, delta: THREE.Vector3): void {
  // X slide
  const newPosX = state.playerPos.clone();
  newPosX.x += delta.x;
  if (!isBlocked(state, newPosX)) {
    state.playerPos.x = newPosX.x;
  }

  // Z slide
  const newPosZ = state.playerPos.clone();
  newPosZ.z += delta.z;
  if (!isBlocked(state, newPosZ)) {
    state.playerPos.z = newPosZ.z;
  }
}
