/** Lets the popup and the toolbar icon know that a recording is running. */

export async function recordingSince(): Promise<number | null> {
  return ((await chrome.storage.session.get({ recordingSince: null })) as { recordingSince: number | null }).recordingSince;
}

export async function showRecordingIcon(on: boolean) {
  await chrome.storage.session.set({ recordingSince: on ? Date.now() : null });
  const name = on ? "recording-" : "";
  await chrome.action.setIcon({ path: { 16: `icons/${name}16.png`, 32: `icons/${name}32.png` } });
}
