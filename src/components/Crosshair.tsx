'use client';

import { useEffect, useState } from 'react';
import { GameState, ViewMode } from '@/lib/types';

interface CrosshairProps {
  stateRef: React.RefObject<GameState>;
}

export default function Crosshair({ stateRef }: CrosshairProps) {
  const [color, setColor] = useState('rgba(102, 102, 102, 1)');

  useEffect(() => {
    const interval = setInterval(() => {
      const state = stateRef.current;
      if (!state) return;
      const c = state.viewMode === ViewMode.BlackWallsWhitePaint ? 0.6 : 0.4;
      setColor(`rgba(${Math.round(c * 255)}, ${Math.round(c * 255)}, ${Math.round(c * 255)}, 1)`);
    }, 100);
    return () => clearInterval(interval);
  }, [stateRef]);

  const lineStyle: React.CSSProperties = {
    position: 'absolute',
    background: color,
  };

  return (
    <div style={{
      position: 'fixed',
      top: '50%',
      left: '50%',
      transform: 'translate(-50%, -50%)',
      pointerEvents: 'none',
      zIndex: 10,
    }}>
      {/* Horizontal line */}
      <div style={{
        ...lineStyle,
        width: '24px',
        height: '2px',
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)',
      }} />
      {/* Vertical line */}
      <div style={{
        ...lineStyle,
        width: '2px',
        height: '32px',
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)',
      }} />
    </div>
  );
}
