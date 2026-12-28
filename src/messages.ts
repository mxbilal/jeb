import type { ElementInfo } from "./tools/inspect/describe.ts";
import type { Box } from "./tools/screenshot/plan.ts";

type Page = { title: string; url: string };

export type Tool = "visible" | "area" | "element" | "full" | "text" | "details" | "measure";

export type Request =
  | { type: "tool"; tool: Tool; tabId: number }
  | { type: "area-picked"; box: Box; innerWidth: number; page: Page; readText: boolean }
  | { type: "element-picked"; page: Page; info?: ElementInfo }
  | { type: "ad-settings-changed" }
  | { type: "hide" }
  | { type: "recording"; on: boolean }
  | { type: "stop-recording" };

export type Reply = { ok: true } | { ok: false; error: string };

/** Sent to the popup while a long picture is being taken. */
export type Progress = { type: "progress"; done: number; total: number };

declare global {
  /** In Chrome since version 95, but still missing from TypeScript. */
  class EyeDropper {
    open(options?: { signal?: AbortSignal }): Promise<{ sRGBHex: string }>;
  }
}
