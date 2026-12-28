const KEEP = 8;

export function addColour(history: string[], colour: string): string[] {
  const hex = colour.toUpperCase();
  return [hex, ...history.filter((c) => c !== hex)].slice(0, KEEP);
}

export async function readColours(): Promise<string[]> {
  return ((await chrome.storage.local.get({ colours: [] })) as { colours: string[] }).colours;
}

export async function rememberColour(colour: string): Promise<string[]> {
  const colours = addColour(await readColours(), colour);
  await chrome.storage.local.set({ colours });
  return colours;
}
