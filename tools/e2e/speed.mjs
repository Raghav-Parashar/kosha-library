// Loading speed on a throttled phone and on a laptop, measured in Chrome itself (not a Lighthouse score):
// Largest Contentful Paint, layout shift, blocking time and script weight. Median of three cold loads.
// usage: node tools/e2e/speed.mjs [base=http://localhost:3010]   Reads only.
import { launch, sleep } from "../browser.mjs";

const base = process.argv[2] ?? "http://localhost:3010";
// Lighthouse's own mobile and desktop throttling.
const DEVICES = {
  phone: { size: [390, 844], cpu: 4, rtt: 150, kbps: 1638 },
  laptop: { size: [1440, 900], cpu: 1, rtt: 40, kbps: 10240 },
};
const OBSERVE = `window.__s = { lcp: 0, cls: 0, tbt: 0 };
new PerformanceObserver(l => { for (const e of l.getEntries()) { __s.lcp = e.startTime; __s.el = e.element?.tagName + '.' + e.element?.className; } }).observe({ type: 'largest-contentful-paint', buffered: true });
new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) __s.cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
new PerformanceObserver(l => { for (const e of l.getEntries()) __s.tbt += Math.max(0, e.duration - 50); }).observe({ type: 'longtask', buffered: true });`;
const median = (xs) => xs.toSorted((a, b) => a - b)[xs.length >> 1];
let failed = false;

// One after another: two throttled browsers at once would slow each other down.
const b = await launch({ port: 9371 });
await b.send("Network.enable");
await b.send("Page.addScriptToEvaluateOnNewDocument", { source: OBSERVE });
await b.send("Network.setBypassServiceWorker", { bypass: true });
await b.send("Page.navigate", { url: base });
await sleep(1500);
await b.evaluate(
  `fetch('/api/v1/session/persona',{method:'POST',headers:{'content-type':'application/json'},body:'{"persona":"aisha"}'}).then(r=>{if(!r.ok)throw new Error('sign-in '+r.status)})`,
);
for (const [device, d] of Object.entries(DEVICES)) {
  await b.viewport(...d.size);
  for (const path of ["/", "/home"]) {
    const runs = [];
    for (let i = 0; i < 3; i++) {
      await b.send("Network.clearBrowserCache");
      await b.send("Emulation.setCPUThrottlingRate", { rate: d.cpu });
      await b.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: d.rtt,
        downloadThroughput: (d.kbps * 1024) / 8,
        uploadThroughput: (d.kbps * 1024) / 16,
      });
      await b.send("Page.navigate", { url: base + path });
      await sleep(device === "phone" ? 5500 : 2500);
      runs.push(
        await b.evaluate(
          `({ ...__s, js: performance.getEntriesByType('resource').filter(e => e.initiatorType === 'script' || e.name.endsWith('.js')).reduce((n, e) => n + e.transferSize, 0), fonts: performance.getEntriesByType('resource').filter(e => /woff2/.test(e.name)).reduce((n, e) => n + e.transferSize, 0) })`,
        ),
      );
    }
    const of = (k) => median(runs.map((r) => r[k]));
    const slow = of("lcp") > 2500 || of("cls") > 0.1;
    failed ||= slow;
    console.log(
      `${slow ? "SLOW" : "ok  "} ${device} ${path}: LCP ${(of("lcp") / 1000).toFixed(2)} s (${runs[0].el}), shift ${of("cls").toFixed(3)}, blocking ${of("tbt").toFixed(0)} ms, scripts ${(of("js") / 1024).toFixed(0)} KB, fonts ${(of("fonts") / 1024).toFixed(0)} KB`,
    );
  }
}
await b.close();
process.exit(failed ? 1 : 0);
