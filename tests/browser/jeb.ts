import { cpSync, mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { type BrowserContext, chromium, type Page } from "playwright";

/** JEB_CHROME=1 runs the same tests in the installed Google Chrome, still with a throwaway profile. */
const realChrome = Boolean(process.env.JEB_CHROME);

/** Starts a throwaway browser with the extension in it, and presses Jeb's real toolbar button through DevTools. */

export const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

export async function until<T>(check: () => Promise<T | false | undefined | null> | T | false | undefined | null, what: string, ms = 15_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await pause(50);
  }
}

export interface Popup {
  run<T>(js: string): Promise<T>;
  click(selector: string): Promise<void>;
  text(): Promise<string>;
  picture(): Promise<Buffer>;
}

export async function startJeb({ dir = "dist", scale = 1, args = [] as string[] } = {}) {
  const profile = mkdtempSync(`${tmpdir()}/jeb-test-`);
  // Chrome writes its own files into the folder it loads, so browsers must not share one.
  const path = `${profile}-extension`;
  cpSync(`${process.env.JEB_ROOT ?? "."}/${dir}`, path, { recursive: true, filter: (from) => !from.includes("_metadata") });
  const context: BrowserContext = await chromium.launchPersistentContext(profile, {
    channel: realChrome ? "chrome" : "chromium",
    headless: true,
    viewport: null,
    acceptDownloads: true,
    ignoreDefaultArgs: ["--disable-extensions"],
    args: [
      "--enable-unsafe-extension-debugging",
      `--force-device-scale-factor=${scale}`,
      "--window-size=1000,800",
      ...args,
    ],
  });
  const close = async () => {
    await context.close();
    for (const folder of [profile, path]) rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
  };
  const cdp = await context.browser()!.newBrowserCDPSession();
  // Without the close, a failed start would leave a browser running and the tests waiting for it.
  const id: string = await cdp.send("Extensions.loadUnpacked" as any, { path }).then(
    (loaded: any) => loaded.id,
    (error) => close().then(() => Promise.reject(error)),
  );
  const worker = await until(() => context.serviceWorkers()[0], "the extension").catch((error) =>
    close().then(() => Promise.reject(error)),
  );
  const problems: string[] = [];
  context.on("weberror", (e) => problems.push(String(e.error())));

  async function clickJeb(page: Page): Promise<Popup> {
    await page.bringToFront();
    const { targetInfos } = await cdp.send("Target.getTargets", { filter: [{ type: "tab" }] } as any);
    const tab = targetInfos.find((t) => t.url === page.url());
    if (!tab) throw new Error(`No tab for ${page.url()}`);
    await cdp.send("Extensions.triggerAction" as any, { id, targetId: tab.targetId });
    const popup = await until(async () => {
      const all = await cdp.send("Target.getTargets");
      return all.targetInfos.find((t) => t.url.endsWith("/popup.html"));
    }, "the popup");
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId: popup.targetId, flatten: false });
    let next = 0;
    const send = (method: string, params: object) =>
      new Promise<any>((resolve, reject) => {
        const call = ++next;
        const listen = (event: { sessionId: string; message: string }) => {
          const answer = JSON.parse(event.message);
          if (event.sessionId !== sessionId || answer.id !== call) return;
          cdp.off("Target.receivedMessageFromTarget", listen);
          answer.error ? reject(new Error(answer.error.message)) : resolve(answer.result);
        };
        cdp.on("Target.receivedMessageFromTarget", listen);
        cdp.send("Target.sendMessageToTarget", { sessionId, message: JSON.stringify({ id: call, method, params }) }).catch(reject);
      });
    const run = async <T>(js: string): Promise<T> => {
      const { result, exceptionDetails } = await send("Runtime.evaluate", {
        expression: js,
        awaitPromise: true,
        returnByValue: true,
        userGesture: true,
      });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    };
    await until(() => run<boolean>("document.body?.dataset.ready === 'true'"), "the popup to be ready");
    return {
      run,
      click: (selector) => run(`void document.querySelector(${JSON.stringify(selector)}).click()`),
      text: () => run("document.body.innerText"),
      picture: async () => Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"),
    };
  }

  /** Runs `act` and returns the result page that opens. */
  async function shotFrom(act: () => Promise<unknown>): Promise<Page> {
    const opened = context.waitForEvent("page", { timeout: 40_000, predicate: (p) => p.url().includes("shot.html") });
    await act();
    const page = await opened;
    await page.locator("body[data-ready]").waitFor();
    return page;
  }

  return {
    context,
    worker,
    id,
    problems,
    clickJeb,
    shotFrom,
    close,
  };
}
export type Jeb = Awaited<ReturnType<typeof startJeb>>;

/** Reads the finished picture back as pixels. */
export async function pixels(shot: Page) {
  const { width, height, data } = await shot.evaluate(async () => {
    const image = await createImageBitmap(await (await fetch((document.getElementById("picture") as HTMLImageElement).src)).blob());
    const canvas = new OffscreenCanvas(image.width, image.height);
    const paint = canvas.getContext("2d")!;
    paint.drawImage(image, 0, 0);
    // One column at 1/4 and one at 3/4 is enough to check rows, and keeps the message small.
    const column = (x: number) => [...paint.getImageData(Math.floor(image.width * x), 0, 1, image.height).data];
    return { width: image.width, height: image.height, data: [column(0.25), column(0.75)] };
  });
  return {
    width,
    height,
    at: (y: number, column = 0) => data[column].slice(Math.floor(y) * 4, Math.floor(y) * 4 + 3).join(","),
  };
}

export async function serve(pages: Record<string, string | ((res: http.ServerResponse) => void)>) {
  const hits: string[] = [];
  const server = http.createServer((req, res) => {
    const path = req.url!.split("?")[0];
    hits.push(path);
    const page = pages[path];
    if (page === undefined) return void res.writeHead(404).end();
    if (typeof page === "function") return page(res);
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(page);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const port = (server.address() as AddressInfo).port;
  return { url: (path: string, host = "localhost") => `http://${host}:${port}${path}`, port, hits, close: () => server.close() };
}
