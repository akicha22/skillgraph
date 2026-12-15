import type { WorkPeriodPack } from "./types";
import { juniorSiteEngineerPack } from "./juniorSiteEngineer";

export type { WorkPeriodPack, PackTask, PackCriterion } from "./types";

const PACKS: WorkPeriodPack[] = [juniorSiteEngineerPack];

export function listWorkPeriodPacks(): WorkPeriodPack[] {
  return PACKS;
}

export function getWorkPeriodPack(id: string): WorkPeriodPack | null {
  return PACKS.find((pack) => pack.id === id) ?? null;
}
