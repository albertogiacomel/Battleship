import React from 'react';
import { CellData, Language } from '../types';
import { cn } from '../lib/utils';
import { GAME_ASSETS } from '../constants';
import { DICTIONARY } from '../lib/translations';

interface CellProps {
  cell: CellData;
  onClick?: (x: number, y: number) => void;
  showShip?: boolean;
  disabled?: boolean;
  isPreview?: boolean;
  previewValid?: boolean;
  className?: string;
  isPlayer?: boolean; // Added to determine fog visibility
  lang?: Language;
  tabIndex?: number;
  onFocus?: (x: number, y: number) => void;
  onMouseEnter?: (x: number, y: number) => void;
  onKeyDown?: (x: number, y: number, e: React.KeyboardEvent<HTMLDivElement>) => void;
}

const Cell = React.forwardRef<HTMLDivElement, CellProps>(({ 
  cell, 
  onClick, 
  showShip, 
  disabled, 
  isPreview, 
  previewValid,
  className,
  isPlayer = false,
  lang = 'en',
  tabIndex,
  onFocus,
  onMouseEnter,
  onKeyDown,
}, ref) => {
  const isShip = cell.status === 'ship' || cell.status === 'sunk';
  const isHit = cell.status === 'hit' || cell.status === 'sunk';
  const isMiss = cell.status === 'miss';
  const isSunk = cell.status === 'sunk';
  
  const isFoggy = !isPlayer && (cell.status === 'empty' || cell.status === 'ship');
  
  const hasVisibleShip = (isPlayer && isShip) || isSunk || (isHit && !isPlayer && cell.shipId);
  const showWater = !isFoggy && !hasVisibleShip;

  const handleClick = () => {
    if (!disabled && onClick) {
      onClick(cell.x, cell.y);
    }
  };

  const handleFocus = () => {
    onFocus?.(cell.x, cell.y);
  };

  const handleMouseEnter = () => {
    onMouseEnter?.(cell.x, cell.y);
  };

  // Accessibility helpers
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!disabled && onClick && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      onClick(cell.x, cell.y);
      return;
    }
    onKeyDown?.(cell.x, cell.y, e);
  };

  const colLabel = String.fromCharCode(65 + cell.x); // A, B, C...
  const rowLabel = cell.y + 1; // 1, 2, 3...
  const statusLabels = DICTIONARY[lang].cellStatus;
  const statusLabel = isPlayer 
    ? (isShip ? (isHit ? (isSunk ? statusLabels.sunk : statusLabels.hit) : statusLabels.ship) : (isMiss ? statusLabels.miss : statusLabels.empty))
    : (isHit ? (isSunk ? statusLabels.sunk : statusLabels.hit) : (isMiss ? statusLabels.miss : statusLabels.unknown));

  return (
    <div
      ref={ref}
      role="gridcell"
      tabIndex={tabIndex ?? (!disabled ? 0 : -1)}
      aria-label={`${colLabel}${rowLabel}, ${statusLabel}`}
      aria-disabled={disabled}
      onClick={!disabled ? handleClick : undefined}
      onFocus={onFocus ? handleFocus : undefined}
      onMouseEnter={onMouseEnter ? handleMouseEnter : undefined}
      onKeyDown={handleKeyDown}
      className={cn(
        "board-cell relative w-full h-full aspect-square border border-white/5 flex items-center justify-center transition-all duration-200 overflow-hidden outline-none",
        "bg-ocean-950",
        !disabled && !isHit && !isMiss && "cursor-crosshair hover:bg-white/10",
        "focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-400",
        // Subtle Preview Borders/Tint behind the SVG
        isPreview && previewValid && "after:absolute after:inset-0 after:bg-green-500/10 after:border after:border-green-400/50 after:z-20",
        isPreview && !previewValid && "after:absolute after:inset-0 after:bg-red-500/10 after:border after:border-red-400/50 after:z-20",
        className
      )}
    >
      {/* 1. Base Layer: Fog or Water */}
      {isFoggy && (
        <img 
          src={GAME_ASSETS.fog} 
          alt="" 
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover z-10 opacity-90 animate-in fade-in duration-700"
        />
      )}

      {showWater && (
        <img 
          src={GAME_ASSETS.water} 
          alt="" 
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover z-0 opacity-60"
        />
      )}

      {/* 2. Ship Visibility handled by ShipGraphic in Board.tsx */}

      {/* 3. Status Overlays (Fire, Miss) */}
      
      {isHit && !isSunk && (
        <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
           <img 
             src={GAME_ASSETS.fire} 
             alt="" 
             aria-hidden="true"
             className="w-full h-full object-contain animate-pulse-fast drop-shadow-lg scale-125"
           />
        </div>
      )}

      {/* MISS Marker */}
      {isMiss && (
        <div className="absolute inset-0 z-20 flex items-center justify-center animate-in fade-in zoom-in duration-300 pointer-events-none">
           <div className="w-3 h-3 bg-white/40 rounded-full shadow-[0_0_15px_rgba(255,255,255,0.6)]" />
        </div>
      )}
      
      {/* Grid line effect (subtle) */}
      <div className="absolute inset-0 pointer-events-none border border-white/5 z-30"></div>
    </div>
  );
});

Cell.displayName = 'Cell';

export default React.memo(Cell);