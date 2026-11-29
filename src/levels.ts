import data from './levels.json';
import { WORLD_CONF, compile, type Compiled, type LevelDef } from './logic.ts';

export interface WorldDef {
  id: string;
  name: string;
  teach: string;
  levels: LevelDef[];
}
export const WORLDS: WorldDef[] = (data as unknown as { name: string; levels: LevelDef[] }[]).map((w, i) => ({
  id: `W${i + 1}`,
  name: w.name,
  teach: WORLD_CONF[i]!.teach,
  levels: w.levels,
}));
export const ALL_LEVELS: LevelDef[] = WORLDS.flatMap((w) => w.levels);
export const getLevel = (id: string): LevelDef | undefined => ALL_LEVELS.find((l) => l.id === id);
export const nextLevelId = (id: string): string | null => {
  const i = ALL_LEVELS.findIndex((l) => l.id === id);
  return i >= 0 && i + 1 < ALL_LEVELS.length ? ALL_LEVELS[i + 1]!.id : null;
};
export const worldIndexOf = (id: string): number => Number(id.split('-')[0]) - 1;
export const compiled = (l: LevelDef): Compiled => compile(l);
