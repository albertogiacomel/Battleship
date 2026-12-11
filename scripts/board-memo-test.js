import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import esbuild from 'esbuild';
import React from 'react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

async function loadTestModules() {
  const cacheRoot = path.join(repoRoot, 'node_modules', '.cache');
  await fs.mkdir(cacheRoot, { recursive: true });
  const outDir = await fs.mkdtemp(path.join(cacheRoot, 'battleship-test-'));
  const outfile = path.join(outDir, 'bundle.mjs');

  await esbuild.build({
    stdin: {
      contents: `
        export * as gameLogic from './lib/gameLogic.ts';
        export * as constants from './constants.ts';
        export { default as Cell } from './components/Cell.tsx';
        export { default as Board } from './components/Board.tsx';
      `,
      resolveDir: repoRoot,
      loader: 'ts',
    },
    bundle: true,
    format: 'esm',
    platform: 'node',
    jsx: 'automatic',
    outfile,
    external: ['react', 'react-dom', 'lucide-react', 'clsx', 'tailwind-merge'],
  });

  try {
    return await import(pathToFileURL(outfile).href);
  } finally {
    await fs.rm(outDir, { recursive: true, force: true });
  }
}

function collectElements(node, predicate, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) collectElements(item, predicate, out);
    return out;
  }
  if (predicate(node)) {
    out.push(node);
  }
  if (node.props && node.props.children) {
    collectElements(node.props.children, predicate, out);
  }
  return out;
}

const { gameLogic, constants, Cell, Board } = await loadTestModules();

test('updateGridCells clones only the modified row and cell on miss or hit', () => {
  const grid = gameLogic.createEmptyGrid();
  const nextGrid = gameLogic.updateGridCells(grid, [{ x: 4, y: 3, status: 'miss' }]);

  assert.equal(Object.is(nextGrid, grid), false);
  assert.equal(nextGrid[3][4].status, 'miss');
  assert.equal(grid[3][4].status, 'empty');

  let unchangedRows = 0;
  let unchangedCells = 0;
  for (let y = 0; y < 10; y++) {
    if (y === 3) {
      assert.equal(Object.is(nextGrid[y], grid[y]), false);
    } else {
      assert.equal(Object.is(nextGrid[y], grid[y]), true);
      unchangedRows++;
    }
    for (let x = 0; x < 10; x++) {
      if (x === 4 && y === 3) {
        assert.equal(Object.is(nextGrid[y][x], grid[y][x]), false);
      } else {
        assert.equal(Object.is(nextGrid[y][x], grid[y][x]), true);
        unchangedCells++;
      }
    }
  }

  assert.equal(unchangedRows, 9);
  assert.equal(unchangedCells, 99);
});

test('updateGridCells returns original grid reference on empty or no-op updates', () => {
  const grid = gameLogic.createEmptyGrid();
  assert.equal(Object.is(gameLogic.updateGridCells(grid, []), grid), true);
  assert.equal(
    Object.is(gameLogic.updateGridCells(grid, [{ x: 2, y: 2, status: 'empty' }]), grid),
    true
  );
});

test('updateGridCells marks all coordinates of a sunk multi-cell ship and preserves all other cells', () => {
  const ship = {
    ...constants.SHIPS[1], // Battleship, size 4
    x: 2,
    y: 5,
    orientation: 'vertical',
    hits: 3,
  };
  let grid = gameLogic.placeShip(gameLogic.createEmptyGrid(), ship);
  grid = gameLogic.updateGridCells(grid, [
    { x: 2, y: 5, status: 'hit' },
    { x: 2, y: 6, status: 'hit' },
    { x: 2, y: 7, status: 'hit' },
  ]);

  const coords = gameLogic.getShipCoordinates(ship, ship.x, ship.y, ship.orientation);
  const sunkGrid = gameLogic.updateGridCells(
    grid,
    coords.map(c => ({ x: c.x, y: c.y, status: 'sunk' }))
  );

  const coordSet = new Set(coords.map(c => `${c.x},${c.y}`));
  const rowSet = new Set(coords.map(c => c.y));

  for (let y = 0; y < 10; y++) {
    assert.equal(Object.is(sunkGrid[y], grid[y]), !rowSet.has(y));
    for (let x = 0; x < 10; x++) {
      if (coordSet.has(`${x},${y}`)) {
        assert.equal(sunkGrid[y][x].status, 'sunk');
        assert.equal(Object.is(sunkGrid[y][x], grid[y][x]), false);
      } else {
        assert.equal(Object.is(sunkGrid[y][x], grid[y][x]), true);
      }
    }
  }
});

test('applyShipHit preserves ships array on miss and clones only the hit ship on hit', () => {
  const ships = [
    { ...constants.SHIPS[0], x: 0, y: 0, orientation: 'horizontal', hits: 0 },
    { ...constants.SHIPS[1], x: 0, y: 2, orientation: 'horizontal', hits: 1 },
  ];

  const missResult = gameLogic.applyShipHit(ships, undefined);
  assert.equal(Object.is(missResult.ships, ships), true);
  assert.equal(missResult.hitShip, null);

  const hitResult = gameLogic.applyShipHit(ships, ships[1].id);
  assert.equal(Object.is(hitResult.ships, ships), false);
  assert.equal(Object.is(hitResult.ships[0], ships[0]), true);
  assert.equal(Object.is(hitResult.ships[1], ships[1]), false);
  assert.equal(hitResult.ships[1].hits, 2);
  assert.equal(ships[1].hits, 1);
  assert.equal(Object.is(hitResult.hitShip, hitResult.ships[1]), true);
});

test('Cell and Board are wrapped in React.memo and Cell passes coordinates to callbacks', () => {
  const memoSymbol = Symbol.for('react.memo');
  const forwardRefSymbol = Symbol.for('react.forward_ref');
  assert.equal(Cell.$$typeof, memoSymbol);
  assert.equal(Cell.type.$$typeof, forwardRefSymbol);
  assert.equal(Board.$$typeof, memoSymbol);

  const calls = [];
  const onClick = (x, y) => calls.push(['click', x, y]);
  const onFocus = (x, y) => calls.push(['focus', x, y]);
  const onMouseEnter = (x, y) => calls.push(['enter', x, y]);
  const onKeyDown = (x, y, e) => calls.push(['key', x, y, e.key]);
  const cellData = { x: 7, y: 4, status: 'empty' };

  const enabledTree = Cell.type.render(
    { cell: cellData, onClick, onFocus, onMouseEnter, onKeyDown, disabled: false },
    null
  );
  enabledTree.props.onClick();
  enabledTree.props.onFocus();
  enabledTree.props.onMouseEnter();
  assert.deepEqual(calls, [
    ['click', 7, 4],
    ['focus', 7, 4],
    ['enter', 7, 4],
  ]);

  let prevented = false;
  enabledTree.props.onKeyDown({
    key: 'Enter',
    preventDefault: () => {
      prevented = true;
    },
  });
  assert.equal(prevented, true);
  enabledTree.props.onKeyDown({
    key: 'ArrowRight',
    preventDefault: () => {},
  });
  assert.deepEqual(calls, [
    ['click', 7, 4],
    ['focus', 7, 4],
    ['enter', 7, 4],
    ['click', 7, 4],
    ['key', 7, 4, 'ArrowRight'],
  ]);

  const disabledTree = Cell.type.render({ cell: cellData, onClick, onKeyDown, disabled: true }, null);
  assert.equal(disabledTree.props.onClick, undefined);
  disabledTree.props.onKeyDown({
    key: ' ',
    preventDefault: () => {},
  });
  assert.deepEqual(calls, [
    ['click', 7, 4],
    ['focus', 7, 4],
    ['enter', 7, 4],
    ['click', 7, 4],
    ['key', 7, 4, 'ArrowRight'],
    ['key', 7, 4, ' '],
  ]);
});

test('Board gates hover handlers to active placement and shares stable callbacks across all 100 cells', () => {
  const grid = gameLogic.createEmptyGrid();
  const noop = () => {};

  // Render Board.type with a minimal React dispatcher stub for hooks used by Board
  const prevDispatcher = React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher.current;
  React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher.current = {
    useState: init => [typeof init === 'function' ? init() : init, () => {}],
    useCallback: fn => fn,
    useEffect: () => {},
    useRef: init => ({ current: init }),
    useMemo: fn => fn(),
  };

  try {
    // 1. Combat mode: no duplicate hover overlays, no onMouseEnter, shared callbacks across all 100 cells
    const combatTree = Board.type({
      grid,
      ships: [],
      isPlayer: false,
      onCellClick: noop,
      title: 'Enemy Waters',
      lang: 'en',
    });

    const combatHoverOverlays = collectElements(
      combatTree,
      el => typeof el.key === 'string' && el.key.startsWith('hover-')
    );
    assert.equal(combatHoverOverlays.length, 0);

    const combatCells = collectElements(combatTree, el => el.type === Cell);
    assert.equal(combatCells.length, 100);
    const sharedClick = combatCells[0].props.onClick;
    const sharedFocus = combatCells[0].props.onFocus;
    const sharedKeyDown = combatCells[0].props.onKeyDown;
    assert.equal(typeof sharedClick, 'function');
    assert.equal(typeof sharedFocus, 'function');
    assert.equal(typeof sharedKeyDown, 'function');
    for (const cellEl of combatCells) {
      assert.equal(Object.is(cellEl.props.onClick, sharedClick), true);
      assert.equal(Object.is(cellEl.props.onFocus, sharedFocus), true);
      assert.equal(Object.is(cellEl.props.onKeyDown, sharedKeyDown), true);
      assert.equal(cellEl.props.onMouseEnter, undefined);
      assert.equal(cellEl.props.previewValid, false);
    }

    // 2. Placement mode with ship to place: shared onMouseEnter attached directly to cells, no duplicate overlays
    const placementTree = Board.type({
      grid,
      ships: [],
      isPlayer: true,
      isPlacementPhase: true,
      currentShipToPlace: constants.SHIPS[0],
      onPlaceShip: noop,
      title: 'Setup',
      lang: 'en',
    });

    const placementHoverOverlays = collectElements(
      placementTree,
      el => typeof el.key === 'string' && el.key.startsWith('hover-')
    );
    assert.equal(placementHoverOverlays.length, 0);

    const placementCells = collectElements(placementTree, el => el.type === Cell);
    assert.equal(placementCells.length, 100);
    const sharedMouseEnter = placementCells[0].props.onMouseEnter;
    assert.equal(typeof sharedMouseEnter, 'function');
    for (const cellEl of placementCells) {
      assert.equal(Object.is(cellEl.props.onMouseEnter, sharedMouseEnter), true);
    }

    // 3. Placement mode after final ship is placed (currentShipToPlace undefined): onMouseEnter omitted
    const placementDoneTree = Board.type({
      grid,
      ships: [],
      isPlayer: true,
      isPlacementPhase: true,
      currentShipToPlace: undefined,
      onPlaceShip: noop,
      title: 'Setup',
      lang: 'en',
    });

    const doneCells = collectElements(placementDoneTree, el => el.type === Cell);
    assert.equal(doneCells.length, 100);
    for (const cellEl of doneCells) {
      assert.equal(cellEl.props.onMouseEnter, undefined);
    }
  } finally {
    React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher.current = prevDispatcher;
  }
});
