import type { ElementInfo } from "../inspect/describe.ts";

/** Keeps the last few pictures on this computer so the result page can show them. */

export interface Shot {
  id: string;
  picture: Blob;
  width: number;
  height: number;
  title: string;
  url: string;
  time: number;
  /** Shown above the picture, for example when a page was too long. */
  note?: string;
  info?: ElementInfo;
  readText?: boolean;
}

const KEEP = 5;
const DAY = 24 * 60 * 60 * 1000;

const asPromise = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function shots(mode: IDBTransactionMode) {
  const open = indexedDB.open("jeb", 1);
  open.onupgradeneeded = () => open.result.createObjectStore("shots", { keyPath: "id" });
  return (await asPromise(open)).transaction("shots", mode).objectStore("shots");
}

export async function saveShot(shot: Omit<Shot, "id" | "time">): Promise<string> {
  const store = await shots("readwrite");
  const id = crypto.randomUUID();
  await asPromise(store.put({ ...shot, id, time: Date.now() }));
  const all = (await asPromise(store.getAll())) as Shot[];
  all.sort((a, b) => b.time - a.time);
  for (const old of all.filter((s, i) => i >= KEEP || s.time < Date.now() - DAY)) store.delete(old.id);
  return id;
}

export const loadShot = async (id: string) => (await asPromise((await shots("readonly")).get(id))) as Shot | undefined;

/** Pictures may hold private work, so they do not outlive the browser session. */
export const forgetShots = async () => void (await asPromise((await shots("readwrite")).clear()));
