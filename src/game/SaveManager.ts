import { DEFAULT_SAVE, type SaveData } from '../data/config';

const KEY = 'volt-city-save-v1';

export class SaveManager {
  data: SaveData;

  constructor() {
    try {
      const stored = localStorage.getItem(KEY);
      this.data = stored ? this.merge(JSON.parse(stored)) : structuredClone(DEFAULT_SAVE);
    } catch {
      this.data = structuredClone(DEFAULT_SAVE);
    }
  }

  private merge(value: Partial<SaveData>): SaveData {
    const defaults = structuredClone(DEFAULT_SAVE);
    return {
      ...defaults,
      ...value,
      settings: { ...defaults.settings, ...(value.settings ?? {}) },
      owned: Array.isArray(value.owned) ? value.owned : defaults.owned
    };
  }

  save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* Private mode can disable storage. */ }
  }

  reset() {
    this.data = structuredClone(DEFAULT_SAVE);
    this.save();
  }
}
