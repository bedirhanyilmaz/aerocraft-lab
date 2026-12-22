import { GameSaveState } from '../types/game';
import { createInitialSaveState, GAME_VERSION } from '../sim/aircraftCatalog';

const STORAGE_KEY = 'aerocraft_lab_save_v1';

export function loadGameSave(): GameSaveState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialSaveState();
    const parsed = JSON.parse(raw) as Partial<GameSaveState>;
    const base = createInitialSaveState();
    return {
      ...base,
      ...parsed,
      version: GAME_VERSION,
      levelRecords: {
        ...base.levelRecords,
        ...(parsed.levelRecords ?? {}),
      },
      customMissions: Array.isArray(parsed.customMissions)
        ? parsed.customMissions
        : base.customMissions,
      designsByClass: {
        ...base.designsByClass,
        ...(parsed.designsByClass ?? {}),
      },
      paramUnlocks: {
        ...base.paramUnlocks,
        ...(parsed.paramUnlocks ?? {}),
      },
      adminOverrides: {
        ...base.adminOverrides,
        ...(parsed.adminOverrides ?? {}),
      },
    };
  } catch {
    return createInitialSaveState();
  }
}

export function saveGameState(state: GameSaveState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

export function resetGameSave(): GameSaveState {
  const fresh = createInitialSaveState();
  saveGameState(fresh);
  return fresh;
}
