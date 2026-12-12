import { z } from "zod";

export const MASCOT_BODY_IDS = ["cursor", "blob", "circle", "squircle", "capsule", "drop", "shield", "hexagon", "diamond", "star"] as const;
export type MascotBodyId = (typeof MASCOT_BODY_IDS)[number];
export const mascotBodySchema = z.enum(MASCOT_BODY_IDS);
export const DEFAULT_MASCOT_BODY: MascotBodyId = "cursor";
