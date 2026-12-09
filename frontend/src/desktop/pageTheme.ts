// Each computer page's accent, aurora background and bar colour. Original abstract
// gradients (never a real product's wallpaper) over near-black, tinted by the building.
import type { BuildingId } from "../api";
import { tintOf } from "../belt/tints.ts";

// Mission Control's station tint is almost white, which washes out on a screen.
const OVERRIDES: Partial<Record<BuildingId, string>> = { planner: "#9db8ff" };

export type PageTheme = { accent: string; aurora: string; bar: "blue" | "gold" };

export function pageTheme(id: BuildingId): PageTheme {
  const accent = OVERRIDES[id] ?? tintOf(id);
  const aurora = [
    `radial-gradient(55% 70% at 12% 8%, ${accent}59 0%, transparent 60%)`,
    "radial-gradient(45% 60% at 92% 92%, #4a1f8a 0%, transparent 60%)",
    "radial-gradient(35% 40% at 72% 18%, #0d6a7a 0%, transparent 60%)",
    "#050816",
  ].join(", ");
  return { accent, aurora, bar: id === "finance" ? "gold" : "blue" };
}
