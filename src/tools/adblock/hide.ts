// Runs on every page only while "Hide empty ad boxes" is on. It sends no page content, just asks for CSS.
chrome.runtime.sendMessage({ type: "hide" }).catch(() => {});
