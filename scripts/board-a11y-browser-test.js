import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { openBrowser, delay } from './game-kit-cdp.js';

const root = resolve(import.meta.dirname, '..');
const captureDir = process.env.A11Y_SCREENSHOT_DIR || '';

const page = await openBrowser(join(root, 'dist'), {
  entry: '/index.html',
  artifactsPath: join(root, 'artifacts', 'board-a11y'),
  blockRemoteAI: true,
});

const { evaluate, command } = page;

const wait = async (expression, timeoutMs = 10000) => {
  const attempts = Math.ceil(timeoutMs / 25);
  for (let i = 0; i < attempts; i++) {
    if (await evaluate(expression)) return;
    await delay(25);
  }
  throw new Error('Condition timed out: ' + expression);
};

const pressKey = async (key, code, vk, modifiers = 0) => {
  await command('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key,
    code,
    windowsVirtualKeyCode: vk,
    modifiers,
  });
  await command('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key,
    code,
    windowsVirtualKeyCode: vk,
    modifiers,
  });
  await delay(40);
};

try {
  await command('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });

  await wait('Boolean(window.__gameKit) && Boolean(document.querySelector("[role=grid]"))');
  await evaluate('localStorage.removeItem("battleship_save_v1"); window.__gameKit.settings.update({ language: "en", theme: "dark", muted: true })');
  await wait('document.documentElement.lang === "en"');

  // 1. ARIA grid semantics, no z-40 overlay, no overflow-hidden on grid
  const setupSemantics = await evaluate(`(() => {
    const grid = document.querySelector('[role="grid"]');
    const rows = grid ? grid.querySelectorAll(':scope > [role="row"]') : [];
    const cells = grid ? grid.querySelectorAll('[role="gridcell"]') : [];
    const buttonCells = grid ? grid.querySelectorAll('[role="button"]') : [];
    const overlays = grid ? grid.querySelectorAll('.z-40') : [];
    const tabZero = [...cells].filter(c => c.tabIndex === 0);
    return {
      hasGrid: Boolean(grid),
      ariaLabel: grid?.getAttribute('aria-label') || '',
      rowCount: rows.length,
      cellCount: cells.length,
      buttonCellCount: buttonCells.length,
      overlayCount: overlays.length,
      tabZeroCount: tabZero.length,
      tabZeroLabel: tabZero[0]?.getAttribute('aria-label') || '',
      gridOverflow: grid ? getComputedStyle(grid).overflow : '',
    };
  })()`);

  assert.equal(setupSemantics.hasGrid, true, 'Setup board renders role="grid"');
  assert.equal(setupSemantics.ariaLabel, 'FLEET DEPLOYMENT', 'Grid has accessible name from title');
  assert.equal(setupSemantics.rowCount, 10, 'Grid has 10 role="row" wrappers');
  assert.equal(setupSemantics.cellCount, 100, 'Grid has 100 role="gridcell" elements');
  assert.equal(setupSemantics.buttonCellCount, 0, 'Cells no longer use role="button"');
  assert.equal(setupSemantics.overlayCount, 0, 'Duplicate z-40 hover overlay is removed');
  assert.equal(setupSemantics.tabZeroCount, 1, 'Exactly one cell has tabIndex=0 via roving tabindex');
  assert.equal(setupSemantics.tabZeroLabel, 'A1, Empty', 'Initial focusable cell is A1 with English label');
  assert.notEqual(setupSemantics.gridOverflow, 'hidden', 'Grid container does not clip focus rings with overflow:hidden');

  // 2. Keyboard focus placement preview & inset focus ring on edge cell
  // Focus the cell via keyboard navigation (focus a prior control then Tab, or focus + Arrow key so :focus-visible activates)
  await evaluate(`document.querySelector('[role="grid"] [role="gridcell"][tabindex="0"]').focus()`);
  await delay(50);
  // Trigger keyboard interaction so Chromium applies :focus-visible
  await pressKey('ArrowRight', 'ArrowRight', 39);
  await pressKey('ArrowLeft', 'ArrowLeft', 37);

  const previewAtA1 = await evaluate(`(() => {
    const grid = document.querySelector('[role="grid"]');
    const active = document.activeElement;
    const previewCells = [...grid.querySelectorAll('[role="gridcell"]')].filter(c => c.className.includes('after:bg-green-500/10') || c.className.includes('after:bg-red-500/10'));
    return {
      activeLabel: active?.getAttribute('aria-label') || '',
      previewLabels: previewCells.map(c => c.getAttribute('aria-label')),
      boxShadow: active ? getComputedStyle(active).boxShadow : '',
    };
  })()`);

  assert.equal(previewAtA1.activeLabel, 'A1, Empty', 'Focus returned to A1');
  assert.deepEqual(
    previewAtA1.previewLabels,
    ['A1, Empty', 'B1, Empty', 'C1, Empty', 'D1, Empty', 'E1, Empty'],
    'Keyboard focus renders 5-cell horizontal Carrier preview at A1..E1'
  );
  assert.ok(previewAtA1.boxShadow.includes('inset'), 'Edge cell focus ring uses inset box-shadow: ' + previewAtA1.boxShadow);

  // 3. Arrow, Home, End navigation & preview continuity across internal focus moves
  await pressKey('ArrowDown', 'ArrowDown', 40);
  const atA2 = await evaluate(`({
    activeLabel: document.activeElement?.getAttribute('aria-label'),
    tabZeroCount: document.querySelectorAll('[role="grid"] [role="gridcell"][tabindex="0"]').length,
    previewLabels: [...document.querySelectorAll('[role="grid"] [role="gridcell"]')]
      .filter(c => c.className.includes('after:bg-green-500/10'))
      .map(c => c.getAttribute('aria-label'))
  })`);
  assert.equal(atA2.activeLabel, 'A2, Empty', 'ArrowDown moves focus to A2');
  assert.equal(atA2.tabZeroCount, 1, 'Roving tabindex keeps exactly one tabIndex=0 cell');
  assert.deepEqual(
    atA2.previewLabels,
    ['A2, Empty', 'B2, Empty', 'C2, Empty', 'D2, Empty', 'E2, Empty'],
    'Moving focus within grid preserves and updates placement preview'
  );

  await pressKey('End', 'End', 35);
  assert.equal(await evaluate(`document.activeElement?.getAttribute('aria-label')`), 'J2, Empty', 'End moves to end of row (J2)');
  await pressKey('Home', 'Home', 36);
  assert.equal(await evaluate(`document.activeElement?.getAttribute('aria-label')`), 'A2, Empty', 'Home moves to start of row (A2)');
  await pressKey('ArrowUp', 'ArrowUp', 38);
  assert.equal(await evaluate(`document.activeElement?.getAttribute('aria-label')`), 'A1, Empty', 'ArrowUp moves back to A1');

  // 4. Focus-scoped R rotation shortcut (and modifier guard)
  // Pressing Ctrl+R (modifiers=2) or Alt+R (modifiers=1) must NOT rotate
  await pressKey('r', 'KeyR', 82, 1); // Alt+R
  const afterAltR = await evaluate(`[...document.querySelectorAll('[role="grid"] [role="gridcell"]')].filter(c => c.className.includes('after:bg-green-500/10')).map(c => c.getAttribute('aria-label'))`);
  assert.deepEqual(afterAltR, ['A1, Empty', 'B1, Empty', 'C1, Empty', 'D1, Empty', 'E1, Empty'], 'Alt+R does not rotate ship');

  // Pressing r while grid has focus rotates to vertical
  await pressKey('r', 'KeyR', 82);
  const afterR = await evaluate(`[...document.querySelectorAll('[role="grid"] [role="gridcell"]')].filter(c => c.className.includes('after:bg-green-500/10')).map(c => c.getAttribute('aria-label'))`);
  assert.deepEqual(
    afterR,
    ['A1, Empty', 'A2, Empty', 'A3, Empty', 'A4, Empty', 'A5, Empty'],
    'Pressing R on focused setup board rotates preview to vertical A1..A5'
  );

  if (captureDir) {
    const shot = await command('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(captureDir, 'battleship-setup-keyboard-preview.png'), Buffer.from(shot.data, 'base64'));
  }

  // Blur outside grid clears preview and prevents R from rotating
  await evaluate(`(() => {
    const btn = [...document.querySelectorAll('button')].find(b => /Rotate/i.test(b.textContent || ''));
    btn?.focus();
  })()`);
  await delay(50);
  const previewAfterBlur = await evaluate(`[...document.querySelectorAll('[role="grid"] [role="gridcell"]')].filter(c => c.className.includes('after:bg-green-500/10') || c.className.includes('after:bg-red-500/10')).length`);
  assert.equal(previewAfterBlur, 0, 'Blurring out of grid clears placement preview');

  await pressKey('r', 'KeyR', 82);
  // Re-focus A1 and verify orientation is STILL vertical (i.e. R outside grid did not rotate)
  await evaluate(`document.querySelector('[role="grid"] [role="gridcell"][tabindex="0"]').focus()`);
  await delay(50);
  const afterOutsideR = await evaluate(`[...document.querySelectorAll('[role="grid"] [role="gridcell"]')].filter(c => c.className.includes('after:bg-green-500/10')).map(c => c.getAttribute('aria-label'))`);
  assert.deepEqual(
    afterOutsideR,
    ['A1, Empty', 'A2, Empty', 'A3, Empty', 'A4, Empty', 'A5, Empty'],
    'Pressing R outside the setup board does not rotate orientation'
  );

  // Place Carrier at A1..A5 via Enter key
  await pressKey('Enter', 'Enter', 13);
  await wait(`document.querySelector('[role="grid"] [role="gridcell"][aria-label="A1, Ship"]') !== null`);

  // 5. Localization (en <-> it) and document.documentElement.lang sync
  await evaluate(`window.__gameKit.settings.update({ language: "it" })`);
  await wait('document.documentElement.lang === "it"');
  const itLabels = await evaluate(`({
    ship: document.querySelector('[role="grid"] [role="gridcell"][aria-label^="A1,"]')?.getAttribute('aria-label'),
    empty: document.querySelector('[role="grid"] [role="gridcell"][aria-label^="F1,"]')?.getAttribute('aria-label'),
  })`);
  assert.equal(itLabels.ship, 'A1, Nave', 'Italian ship cell label');
  assert.equal(itLabels.empty, 'F1, Vuota', 'Italian empty cell label');

  await evaluate(`window.__gameKit.settings.update({ language: "en" })`);
  await wait('document.documentElement.lang === "en"');

  // 6. Combat phase: fired enemy cells aria-disabled="true", arrow nav onto fired cells, non-interactive player board
  await evaluate(`(() => {
    const btn = [...document.querySelectorAll('button')].find(b => !b.disabled && /^Random$/i.test(b.textContent.trim()));
    if (!btn) throw new Error('Missing Random button');
    btn.click();
  })()`);
  await wait(`[...document.querySelectorAll('button')].some(b => !b.disabled && /START BATTLE/i.test(b.textContent.trim()))`);
  await evaluate(`(() => {
    const btn = [...document.querySelectorAll('button')].find(b => !b.disabled && /START BATTLE/i.test(b.textContent.trim()));
    if (!btn) throw new Error('Missing START BATTLE button');
    btn.click();
  })()`);
  await wait(`document.querySelectorAll('[role="grid"]').length === 2`);

  const combatBoards = await evaluate(`(() => {
    const grids = [...document.querySelectorAll('[role="grid"]')];
    return grids.map(g => ({
      label: g.getAttribute('aria-label'),
      tabZeroCount: g.querySelectorAll('[role="gridcell"][tabindex="0"]').length,
      firstCellLabel: g.querySelector('[role="gridcell"]')?.getAttribute('aria-label') || '',
    }));
  })()`);
  assert.equal(combatBoards[0].label, 'ENEMY WATERS', 'First combat grid is ENEMY WATERS');
  assert.equal(combatBoards[0].tabZeroCount, 1, 'Enemy board has 1 roving tabIndex=0 cell');
  assert.equal(combatBoards[0].firstCellLabel, 'A1, Unknown', 'Unfired enemy cell has English Unknown label');
  assert.equal(combatBoards[1].label, 'HOME FLEET', 'Second combat grid is HOME FLEET');
  assert.equal(combatBoards[1].tabZeroCount, 0, 'Non-interactive player board during combat has 0 tabIndex=0 cells');

  // Focus A1 on Enemy Waters and fire with Enter
  await evaluate(`document.querySelectorAll('[role="grid"]')[0].querySelector('[role="gridcell"][tabindex="0"]').focus()`);
  await delay(50);
  await pressKey('Enter', 'Enter', 13);
  await wait(`document.querySelectorAll('[role="grid"]')[0].querySelector('[role="gridcell"][aria-label^="A1,"]').getAttribute('aria-disabled') === 'true'`);

  const firedState = await evaluate(`(() => {
    const cell = document.querySelectorAll('[role="grid"]')[0].querySelector('[role="gridcell"][aria-label^="A1,"]');
    const logsCount = JSON.parse(localStorage.getItem('battleship_save_v1')).gameState.logs.length;
    return {
      ariaLabel: cell.getAttribute('aria-label'),
      ariaDisabled: cell.getAttribute('aria-disabled'),
      logsCount,
    };
  })()`);
  assert.equal(firedState.ariaDisabled, 'true', 'Fired enemy cell has aria-disabled="true"');
  assert.match(firedState.ariaLabel, /^A1, (Hit|Miss|Sunk)$/, 'Fired enemy cell announces localized Hit/Miss/Sunk');

  // Arrow right to B1, then arrow left back onto aria-disabled="true" A1
  await pressKey('ArrowRight', 'ArrowRight', 39);
  assert.equal(await evaluate(`document.activeElement?.getAttribute('aria-label')`), 'B1, Unknown', 'ArrowRight moves to B1');
  await pressKey('ArrowLeft', 'ArrowLeft', 37);
  assert.equal(
    await evaluate(`document.activeElement?.getAttribute('aria-label')`),
    firedState.ariaLabel,
    'ArrowLeft can land on aria-disabled="true" fired cell A1 for inspection'
  );

  // Verify inset focus ring is visible even on aria-disabled="true" fired cell
  const firedFocusShadow = await evaluate(`getComputedStyle(document.activeElement).boxShadow`);
  assert.ok(firedFocusShadow.includes('inset'), 'Fired cell still displays inset focus ring when focused via keyboard');

  if (captureDir) {
    const shot = await command('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(captureDir, 'battleship-combat-grid-focus.png'), Buffer.from(shot.data, 'base64'));
  }

  // Wait for human turn again and verify pressing Enter on fired A1 does not fire again
  await wait(`!document.body.textContent.includes('ENEMY TARGETING')`, 8000);
  const logsBeforeRefire = await evaluate(`JSON.parse(localStorage.getItem('battleship_save_v1')).gameState.logs.length`);
  await pressKey('Enter', 'Enter', 13);
  await delay(150);
  const logsAfterRefire = await evaluate(`JSON.parse(localStorage.getItem('battleship_save_v1')).gameState.logs.length`);
  assert.equal(logsAfterRefire, logsBeforeRefire, 'Pressing Enter on aria-disabled fired cell does not refire');

  // Verify Italian label on combat enemy board
  await evaluate(`window.__gameKit.settings.update({ language: "it" })`);
  await wait('document.documentElement.lang === "it"');
  const itEnemyCell = await evaluate(`document.querySelectorAll('[role="grid"]')[0].querySelector('[role="gridcell"][aria-label^="B1,"]')?.getAttribute('aria-label')`);
  assert.equal(itEnemyCell, 'B1, Sconosciuta', 'Italian unfired enemy cell label');

  // Verify any rendered fire images are decorative (alt="" and aria-hidden="true")
  const fireImagesOk = await evaluate(`(() => {
    const imgs = [...document.querySelectorAll('img[src*="fire"]')];
    return imgs.every(img => img.getAttribute('alt') === '' && img.getAttribute('aria-hidden') === 'true');
  })()`);
  assert.equal(fireImagesOk, true, 'All rendered fire images are marked alt="" and aria-hidden="true"');

  assert.deepEqual(page.errors, [], 'No uncaught runtime errors');
  console.log('PASS board accessibility: grid semantics, roving tabindex, keyboard preview, inset focus, i18n labels, disabled fired cells, scoped R shortcut');
} finally {
  await page.close();
}
