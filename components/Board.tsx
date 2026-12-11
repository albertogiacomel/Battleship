import React, { useState, useCallback, useEffect, useRef, useMemo } from 'react';
import { Grid, PlacedShip, ShipConfig, Coordinate, Language } from '../types';
import Cell from './Cell';
import ShipGraphic from './ShipGraphic';
import { getShipCoordinates } from '../lib/gameLogic';
import { cn } from '../lib/utils';
import { DICTIONARY } from '../lib/translations';

interface BoardProps {
  grid: Grid;
  ships?: PlacedShip[]; 
  isPlayer?: boolean;
  onCellClick?: (x: number, y: number) => void;
  isPlacementPhase?: boolean;
  currentShipToPlace?: ShipConfig | null;
  orientation?: 'horizontal' | 'vertical';
  onPlaceShip?: (x: number, y: number) => void;
  onRotateShip?: () => void;
  className?: string;
  title: string;
  lang?: Language;
}

const COLS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
const ROWS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

const Board: React.FC<BoardProps> = ({
  grid,
  ships,
  isPlayer,
  onCellClick,
  isPlacementPhase,
  currentShipToPlace,
  orientation = 'horizontal',
  onPlaceShip,
  onRotateShip,
  className,
  title,
  lang = 'en'
}) => {
  const [activeCoord, setActiveCoord] = useState<Coordinate | null>(null);
  const [focusedCoord, setFocusedCoord] = useState<Coordinate>({ x: 0, y: 0 });
  const cellRefs = useRef<(HTMLDivElement | null)[]>([]);
  const cellRefCallbacks = useMemo(
    () =>
      Array.from({ length: 100 }, (_, index) => (el: HTMLDivElement | null) => {
        cellRefs.current[index] = el;
      }),
    []
  );
  const t = DICTIONARY[lang];
  const showPlacementHover = Boolean(isPlacementPhase && currentShipToPlace);

  useEffect(() => {
    if (!showPlacementHover && activeCoord !== null) {
      setActiveCoord(null);
    }
  }, [showPlacementHover, activeCoord]);

  const handleCellClick = useCallback((x: number, y: number) => {
    if (isPlacementPhase && onPlaceShip) {
      onPlaceShip(x, y);
    } else if (onCellClick) {
      onCellClick(x, y);
    }
  }, [isPlacementPhase, onPlaceShip, onCellClick]);

  const handleCellMouseEnter = useCallback((x: number, y: number) => {
    setActiveCoord(prev => (prev && prev.x === x && prev.y === y ? prev : { x, y }));
  }, []);

  const handleCellFocus = useCallback((x: number, y: number) => {
    setFocusedCoord(prev => (prev.x === x && prev.y === y ? prev : { x, y }));
    if (showPlacementHover) {
      setActiveCoord(prev => (prev && prev.x === x && prev.y === y ? prev : { x, y }));
    }
  }, [showPlacementHover]);

  const handleMouseLeave = useCallback(() => {
    if (showPlacementHover) {
      setActiveCoord(prev => (prev !== null ? null : prev));
    }
  }, [showPlacementHover]);

  const handleBlur = useCallback((e: React.FocusEvent<HTMLDivElement>) => {
    if (showPlacementHover && !e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setActiveCoord(prev => (prev !== null ? null : prev));
    }
  }, [showPlacementHover]);

  const isInteractive = Boolean((isPlacementPhase && onPlaceShip) || (!isPlacementPhase && onCellClick));

  const moveFocus = useCallback((nextX: number, nextY: number) => {
    const clampedX = Math.max(0, Math.min(9, nextX));
    const clampedY = Math.max(0, Math.min(9, nextY));
    setFocusedCoord(prev => (prev.x === clampedX && prev.y === clampedY ? prev : { x: clampedX, y: clampedY }));
    cellRefs.current[clampedY * 10 + clampedX]?.focus();
  }, []);

  const handleCellKeyDown = useCallback((x: number, y: number, e: React.KeyboardEvent<HTMLDivElement>) => {
    switch (e.key) {
      case 'ArrowUp':
        e.preventDefault();
        moveFocus(x, y - 1);
        return;
      case 'ArrowDown':
        e.preventDefault();
        moveFocus(x, y + 1);
        return;
      case 'ArrowLeft':
        e.preventDefault();
        moveFocus(x - 1, y);
        return;
      case 'ArrowRight':
        e.preventDefault();
        moveFocus(x + 1, y);
        return;
      case 'Home':
        e.preventDefault();
        moveFocus(0, e.ctrlKey ? 0 : y);
        return;
      case 'End':
        e.preventDefault();
        moveFocus(9, e.ctrlKey ? 9 : y);
        return;
      case 'r':
      case 'R':
        if (isPlacementPhase && onRotateShip && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          onRotateShip();
        }
        return;
      default:
        return;
    }
  }, [moveFocus, isPlacementPhase, onRotateShip]);

  let previewCoords: Coordinate[] = [];
  let isPreviewValid = false;
  let previewShip: PlacedShip | null = null;

  if (isPlacementPhase && currentShipToPlace && activeCoord) {
    const isValidBoundary = orientation === 'horizontal' 
      ? activeCoord.x + currentShipToPlace.size <= 10
      : activeCoord.y + currentShipToPlace.size <= 10;
      
    if (isValidBoundary) {
       previewCoords = getShipCoordinates(currentShipToPlace, activeCoord.x, activeCoord.y, orientation as 'horizontal' | 'vertical');
       const hasCollision = previewCoords.some(c => grid[c.y][c.x].status !== 'empty');
       isPreviewValid = !hasCollision;

       previewShip = {
         ...currentShipToPlace,
         x: activeCoord.x,
         y: activeCoord.y,
         orientation: orientation as 'horizontal' | 'vertical',
         hits: 0
       };
    }
  }

  // --- STYLE FIX FOR ROW 10 ---
  // To ensure rows align perfectly with the grid, the numbers container must simulate 
  // the EXACT same borders and padding as the grid container, even if transparent.
  const commonContainerStyles = "border-[2px] sm:border-[3px] p-[2px] sm:p-1 rounded-lg";

  return (
    <div className={cn("flex flex-col gap-1 sm:gap-2", className)}>
      <div className="h-6 sm:h-8 flex items-center">
        <h3 className="text-base sm:text-xl font-black tracking-wider flex items-center gap-2 drop-shadow-sm text-slate-800 dark:text-ocean-100 whitespace-nowrap overflow-hidden">
          <span className="truncate">{title}</span>
          {isPlayer && <span className="text-[9px] sm:text-[10px] bg-blue-600 dark:bg-ocean-600 text-white px-2 py-0.5 rounded-full shadow-sm align-middle shrink-0">{t.you}</span>}
          {!isPlayer && <span className="text-[9px] sm:text-[10px] bg-red-600 text-white px-2 py-0.5 rounded-full shadow-sm align-middle shrink-0">{t.enemy}</span>}
        </h3>
      </div>
      
      <div className="flex">
        {/* Row Numbers (Left Side) */}
        {/* FIX: Using grid-rows-10 and applying transparent borders/padding to match the Game Grid exactly */}
        <div
          aria-hidden="true"
          className={cn(
            "grid grid-rows-10 gap-px pr-1 sm:pr-2 text-[8px] sm:text-[10px] font-bold text-slate-600 dark:text-ocean-300 select-none",
            commonContainerStyles,
            "border-transparent" // Invisible border just for spacing
          )}
        >
          {ROWS.map(r => (
            <div key={r} className="flex items-center justify-end w-3 sm:w-4">
              {r}
            </div>
          ))}
        </div>

        <div className="flex-1">
          {/* Column Letters (Top Side) */}
          <div aria-hidden="true" className="grid grid-cols-10 mb-0.5 text-[8px] sm:text-[10px] font-bold text-slate-600 dark:text-ocean-300 text-center select-none px-[2px] sm:px-1">
             {COLS.map(c => <div key={c}>{c}</div>)}
          </div>

          {/* The Game Grid */}
          <div 
            role="grid"
            aria-label={title}
            className={cn(
                "grid grid-rows-10 gap-px relative select-none transition-colors shadow-2xl",
                commonContainerStyles, // Shared sizing logic
                // Light Mode
                "bg-slate-200 border-white shadow-blue-200", 
                // Dark Mode
                "dark:bg-ocean-900 dark:border-ocean-700 dark:shadow-black/50" 
            )}
            onMouseLeave={showPlacementHover ? handleMouseLeave : undefined}
            onBlur={showPlacementHover ? handleBlur : undefined}
          >
            {/* Decorative Ship Overlays (pointer-events-none, hidden from ARIA grid tree) */}
            <div className="pointer-events-none absolute inset-0" aria-hidden="true">
              {/* Render Placed Ships (Player or Sunk Enemy) */}
              {ships && ships.map(ship => (
                (isPlayer || ship.hits === ship.size) && (
                  <ShipGraphic key={ship.id} ship={ship} className={ship.hits === ship.size ? "opacity-50 grayscale" : ""} />
                )
              ))}

              {/* Render Preview Ship (Real look, Instant Snap) */}
              {previewShip && (
                <ShipGraphic 
                  ship={previewShip}
                  isPreview={true} 
                  className={cn(
                    "pointer-events-none",
                    isPreviewValid 
                      ? "opacity-90" // Real look, slightly transparent
                      : "opacity-60 grayscale sepia hue-rotate-[320deg] saturate-[5] contrast-125" // Red tint for error
                  )} 
                />
              )}
            </div>

            {/* Grid Rows & Cells */}
            {grid.map((row, y) => (
              <div key={y} role="row" className="grid grid-cols-10 gap-px">
                {row.map((cell, x) => {
                  const isPreview = previewCoords.some(c => c.x === x && c.y === y);
                  const isFiredEnemyCell = !isPlacementPhase && !isPlayer && (cell.status === 'hit' || cell.status === 'miss' || cell.status === 'sunk');
                  const isCellDisabled = (!isPlacementPhase && isPlayer) || (!isPlacementPhase && !onCellClick) || isFiredEnemyCell;
                  const cellTabIndex = isInteractive && focusedCoord.x === x && focusedCoord.y === y ? 0 : -1;

                  return (
                    <Cell
                      key={`${x}-${y}`}
                      ref={cellRefCallbacks[y * 10 + x]}
                      cell={cell}
                      isPlayer={isPlayer}
                      lang={lang}
                      showShip={false}
                      isPreview={isPreview}
                      previewValid={isPreview ? isPreviewValid : false}
                      tabIndex={cellTabIndex}
                      onMouseEnter={showPlacementHover ? handleCellMouseEnter : undefined}
                      onFocus={handleCellFocus}
                      onKeyDown={handleCellKeyDown}
                      onClick={handleCellClick}
                      disabled={isCellDisabled}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default React.memo(Board);