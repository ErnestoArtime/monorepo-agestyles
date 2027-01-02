import { build } from "esbuild";
import { chromium } from "playwright-core";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const dims = [
  [360, 800],
  [768, 1024],
  [1440, 900],
  [360, 400],
  [320, 240],
  [720, 360],
];
const colors = {
  light: {
    text: "#171717",
    tint: "#17283D",
    onTint: "#FFFFFF",
    border: "#CCD7E3",
    cardBackground: "#FFFFFF",
  },
  dark: {
    text: "#F4F2EE",
    tint: "#B9CBE0",
    onTint: "#151718",
    border: "#3A3B39",
    cardBackground: "#1E2021",
  },
};
for (const src of ["base", "candidate"]) {
  await build({
    stdin: {
      contents: `import React from 'react'; import {createRoot} from 'react-dom/client'; import {View} from 'react-native'; import {CookieBanner} from './${src}'; import {GoogleAnalytics} from './google-analytics'; const page=new URLSearchParams(location.search).get('page')||'catalog'; createRoot(document.querySelector('#root')).render(<View style={{flex:1,backgroundColor:'#EDF2F7'}}><View style={{flex:1,minHeight:0}}><div style={{height:64,flexShrink:0,padding:12,background:'#FFF'}}>AgeStyles</div><div id="content" style={{overflow:'auto',flex:1,minHeight:0,padding:16}}>{page==='catalog'?<><h2>Descubre algo especial</h2>{Array.from({length:8},(_,i)=><button key={i} style={{height:120,margin:4,width:'45%'}}>Producto {i+1}</button>)}</>:<><h2>${" "}{page==='cart'?'Carrito':'Iniciar sesión'}</h2><input placeholder="Correo"/><input placeholder="Contraseña"/><button>Continuar</button></>}</div><nav style={{height:68,display:'flex',flexShrink:0,justifyContent:'space-around',alignItems:'center',background:'#FFF'}}><button>Catálogo</button><button>Carrito</button><button>Favoritos</button><button>Cuenta</button></nav></View><GoogleAnalytics/><CookieBanner/></View>);`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    outfile: src + ".js",
    bundle: true,
    jsx: "automatic",
    plugins: [
      {
        name: "fixture",
        setup(build) {
          build.onResolve({ filter: /^react-native$/ }, () => ({
            path: "react-native-web",
            external: false,
            namespace: "alias",
          }));
          build.onLoad({ filter: /.*/, namespace: "alias" }, () => ({
            contents: 'export * from "react-native-web";',
            resolveDir: process.cwd(),
          }));
          build.onResolve({ filter: /analytics-consent$/ }, () => ({
            path: process.cwd() + "/consent.ts",
          }));
          build.onResolve({ filter: /^@react-native-async-storage\/async-storage$/ }, () => ({
            path: "storage",
            namespace: "fixture",
          }));
          build.onResolve({ filter: /\/constants\/theme$/ }, () => ({
            path: "theme",
            namespace: "fixture",
          }));
          build.onResolve({ filter: /\/hooks\/use-color-scheme$/ }, () => ({
            path: "scheme",
            namespace: "fixture",
          }));
          build.onResolve({ filter: /\/config$/ }, () => ({
            path: "config",
            namespace: "fixture",
          }));
          build.onResolve({ filter: /\/lib\/google-analytics$/ }, () => ({
            path: "ga",
            namespace: "fixture",
          }));
          build.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({
            contents: {
              storage:
                "export default {getItem: async k=>localStorage.getItem(k),setItem:async(k,v)=>localStorage.setItem(k,v)};",
              theme: "export const Colors=" + JSON.stringify(colors),
              scheme:
                'export function useColorScheme(){return new URLSearchParams(location.search).get("theme")||"light"}',
              config: "export function publicStoreUrl(p){return p}",
              ga: 'export const GA_MEASUREMENT_ID="synthetic"; export function loadGa(){window.gaCalls=(window.gaCalls||0)+1}',
            }[path],
            resolveDir: process.cwd(),
          }));
        },
      },
    ],
  });
  writeFileSync(
    src + ".html",
    '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body,#root{height:100%;margin:0}#root{display:flex;flex-direction:column}</style><div id="root"></div><script src="' +
      src +
      '.js"></script>',
  );
}
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
  args: ["--no-sandbox"],
});
for (const src of ["base", "candidate"])
  for (const [width, height] of dims)
    for (const theme of ["light", "dark"]) {
      const context = await browser.newContext({
        viewport: { width, height },
        reducedMotion: theme === "dark" ? "reduce" : "no-preference",
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("file://" + process.cwd() + "/" + src + ".html?theme=" + theme);
      const banner = page.locator('[aria-label="Cookies de estadísticas"]');
      await banner.waitFor();
      const data = await page.evaluate(() => {
        const nav = document.querySelector("nav").getBoundingClientRect();
        const b = document
          .querySelector('[aria-label="Cookies de estadísticas"]')
          .getBoundingClientRect();
        const button = [...document.querySelectorAll('button,[role="button"]')].filter((x) =>
          ["Aceptar", "Rechazar"].includes(x.textContent),
        );
        return {
          navBottom: nav.bottom,
          navTop: nav.top,
          bannerTop: b.top,
          bannerBottom: b.bottom,
          bannerHeight: b.height,
          overlap: Math.max(0, Math.min(nav.bottom, b.bottom) - Math.max(nav.top, b.top)),
          buttonStyles: button.map((x) => ({
            height: x.getBoundingClientRect().height,
            bg: getComputedStyle(x).backgroundColor,
            width: x.getBoundingClientRect().width,
          })),
          ga: window.gaCalls || 0,
        };
      });
      console.log(src, width, height, theme, JSON.stringify(data));
      assert.equal(data.ga, 0);
      assert.equal(errors.length, 0);
      if (src === "candidate") {
        assert.equal(data.overlap, 0);
        assert(data.bannerBottom <= height + 1);
        assert(data.buttonStyles.every((x) => x.height >= 43));
        assert.deepEqual(data.buttonStyles[0], data.buttonStyles[1]);
        await page.getByRole("button", { name: "Rechazar", exact: true }).focus();
        const ring = await page
          .getByRole("button", { name: "Rechazar", exact: true })
          .evaluate((x) => ({
            outline: getComputedStyle(x).outline,
            focus: x.matches(":focus-visible"),
          }));
        assert(ring.focus);
        const focusBg = await page
          .getByRole("button", { name: "Rechazar", exact: true })
          .evaluate((x) => getComputedStyle(x).backgroundColor);
        assert.notEqual(focusBg, "rgba(0, 0, 0, 0)");
        console.log("focus", ring, focusBg);
        await page.keyboard.press("Enter");
        await banner.waitFor({ state: "hidden" });
        assert.equal(await page.evaluate(() => window.gaCalls || 0), 0);
        assert.equal(
          await page.evaluate(() => localStorage.getItem("agestyles.consent.analytics")),
          "rejected",
        );
      }
      if (width === 360 && height === 800 && theme === "light") {
        await context.clearCookies();
        await page.evaluate(() => localStorage.clear());
        await page.reload();
        await banner.waitFor();
        await page.screenshot({ path: src + "-360.png" });
      }
      await context.close();
    }
const context = await browser.newContext({ viewport: { width: 360, height: 400 } });
for (const screen of ["login", "cart", "short"]) {
  const page = await context.newPage();
  if (screen === "short") await page.setViewportSize({ width: 320, height: 240 });
  await page.goto("file://" + process.cwd() + "/candidate.html?page=" + screen);
  const banner = page.locator('[aria-label="Cookies de estadísticas"]');
  await banner.waitFor();
  if (screen !== "short") await page.getByRole("button", { name: "Continuar" }).click();
  assert.equal(await page.evaluate(() => window.gaCalls || 0), 0);
  const accept = page.getByRole("button", { name: "Aceptar", exact: true });
  await accept.scrollIntoViewIfNeeded();
  await accept.click();
  await banner.waitFor({ state: "hidden" });
  await page.waitForFunction(() => window.gaCalls === 1);
  assert.equal(
    await page.evaluate(() => localStorage.getItem("agestyles.consent.analytics")),
    "accepted",
  );
  await page.evaluate(() => localStorage.clear());
  await page.close();
}
await browser.close();
console.log(
  "PASS: A/B geometry, explicit keyboard rejection, touch/click acceptance including short viewport, login and cart, no analytics before choice.",
);
