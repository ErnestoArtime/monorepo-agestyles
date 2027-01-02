import { mkdtemp, mkdir, copyFile, writeFile, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

// Manual React reconciliation probe; never a browser/Android timing or production query.
// Run with temporary test-only dependencies (see docs/PERFORMANCE_PROVIDER_RENDER.md).
const [checkout, dependencies] = process.argv.slice(2);
if (!checkout || !dependencies) {
  throw new Error("Uso: node tools/performance/provider-render-fixture.mjs CHECKOUT TEMP_DEPS");
}
const repo = resolve(checkout);
const depRoot = resolve(dependencies);
const loadTestDependency = createRequire(join(depRoot, "package.json"));
const { build } = loadTestDependency("esbuild");
const dir = await mkdtemp(join(tmpdir(), "ag-provider-render-"));
const src = join(dir, "src");

const fixtures = {
  "storage.ts": `
const data = new Map<string,string>([
  ["selected_region_id","r1"],["selected_country_code","cu"],
  ["agestyles_favorite_product_ids",JSON.stringify(["p1","p2"])],
  ["agestyles_favorite_product_ids:owner-a",JSON.stringify(["p-a"])],
  ["agestyles_favorite_product_ids:owner-b",JSON.stringify(["p-b"])],
  ["agestyles_favorite_product_ids:owner-scale",JSON.stringify(Array.from({length:5000},(_,i)=>"scale-"+i))]
]);
export const writes: [string,string|null][] = [];
export default {
  getItem: async(key:string)=>data.get(key)??null,
  setItem: async(key:string,value:string)=>{writes.push([key,value]);data.set(key,value)},
  removeItem: async(key:string)=>{writes.push([key,null]);data.delete(key)}
};`,
  "config.ts": `export const regions=[{id:"r1",countries:[{iso_2:"cu"}]},{id:"r2",countries:[{iso_2:"us"}]}];export const sdk={store:{region:{list:async()=>({regions})}}};`,
  "hooks/use-keep-trying.ts": "export function useKeepTrying() {}",
  "toast.ts": "const toast={show:()=>{}};export const useToast=()=>toast;",
  "entry.tsx": `
import React, {memo,useState} from "react";
import {create, act} from "react-test-renderer";
import {RegionProvider,useRegion} from "./context/region-context";
import {FavoritesProvider,useFavorites} from "./context/favorites-context";
import {writes} from "./storage";
import {regions} from "./config";
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
let regionCalls=0, favCalls=0;
let activeRegion:any, activeFav:any, bump:()=>void;
const RegionConsumer=memo(function RegionConsumer({id}:{id:number}){const r=useRegion();regionCalls++;if(id===0)activeRegion=r;return <span>{r.selectedRegion?.id??"-"}</span>});
const FavoriteConsumer=memo(function FavoriteConsumer({id}:{id:number}){const f=useFavorites();favCalls++;if(id===0)activeFav=f;return <span>{f.isFavorite("p"+id)?"1":"0"}</span>});
function Parent(){const [counter,setCounter]=useState(0);bump=()=>setCounter(v=>v+1);return <main data-tick={counter}><RegionProvider><FavoritesProvider>{Array.from({length:100},(_,i)=><RegionConsumer key={"r"+i} id={i}/>)}{Array.from({length:100},(_,i)=><FavoriteConsumer key={"f"+i} id={i}/>)}</FavoritesProvider></RegionProvider></main>}
let renderer:any;
await act(async()=>{renderer=create(<Parent/>)});
if(activeRegion.loading||!activeFav.ready)throw Error("not ready");
const results=[];
for(let sample=0;sample<9;sample++){regionCalls=0;favCalls=0;const start=performance.now();for(let i=0;i<40;i++)await act(async()=>bump());results.push({ms:performance.now()-start,regionCalls,favCalls})}
regionCalls=0;favCalls=0;
await act(async()=>{await activeRegion.setSelectedRegion(regions[1],"us");await activeFav.toggleFavorite("p1");await activeFav.toggleFavorite("p3")});
const exercise={region:activeRegion.selectedRegion?.id,country:activeRegion.selectedCountryCode,selected:activeFav.favoriteIds,found3:activeFav.isFavorite("p3"),found1:activeFav.isFavorite("p1"),regionCalls,favCalls};
if(exercise.region!=="r2"||exercise.country!=="us"||JSON.stringify(exercise.selected)!=='["p2","p3"]'||!exercise.found3||exercise.found1)throw Error("exercise mismatch");
await act(async()=>{await activeRegion.reloadRegions()});
if(activeRegion.selectedRegion?.id!=="r2")throw Error("region reset on reload");
await act(async()=>activeFav.setOwner("owner-a"));
const ownerA=[...activeFav.favoriteIds];
await act(async()=>activeFav.setOwner(null));
const guest=[...activeFav.favoriteIds];
await act(async()=>activeFav.setOwner("owner-b"));
const ownerB=[...activeFav.favoriteIds];
if(JSON.stringify(ownerA)!=='["p-a","p2","p3"]'||guest.length||JSON.stringify(ownerB)!=='["p-b"]')throw Error("owner isolation mismatch");
for(const id of ["p-a","p-b","p1","p2","p3","", "absent"]){if(activeFav.isFavorite(id)!==activeFav.favoriteIds.includes(id))throw Error("lookup parity mismatch")}
const transitionWrites=[...writes];
await act(async()=>activeFav.setOwner("owner-scale"));
const queries=Array.from({length:10000},(_,i)=>"scale-"+i);
const expected=queries.map(id=>activeFav.favoriteIds.includes(id));
const lookup=[];
for(let sample=0;sample<9;sample++){let hits=0;const start=performance.now();for(let i=0;i<queries.length;i++){const result=activeFav.isFavorite(queries[i]);if(result!==expected[i])throw Error("scaled lookup mismatch");if(result)hits++}lookup.push({ms:performance.now()-start,hits})}
await act(async()=>renderer.unmount());
console.log(JSON.stringify({node:process.version,react:React.version,results,exercise,ownerA,guest,ownerB,writes:transitionWrites,lookup},null,2));
`,
};
try {
  for (const folder of ["context", "lib", "hooks"]) {
    await mkdir(join(src, folder), { recursive: true });
  }
  for (const name of [
    "context/region-context.tsx",
    "context/favorites-context.tsx",
    "lib/region-choice.ts",
  ]) {
    await copyFile(join(repo, "packages/buyer-experience/src", name), join(src, name));
  }
  // AG336 extracted a helper; the original baseline predates it.
  try {
    await copyFile(
      join(repo, "packages/buyer-experience/src/lib/region-read-order.ts"),
      join(src, "lib/region-read-order.ts"),
    );
  } catch (cause) {
    if (cause?.code !== "ENOENT") throw cause;
  }
  for (const [name, value] of Object.entries(fixtures)) {
    await writeFile(join(src, name), value);
  }
  await symlink(join(depRoot, "node_modules"), join(dir, "node_modules"), "dir");
  await build({
    absWorkingDir: dir,
    entryPoints: [join(src, "entry.tsx")],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(dir, "bundle.mjs"),
    external: ["react", "react-test-renderer"],
    alias: {
      "@react-native-async-storage/async-storage": join(src, "storage.ts"),
      "@agestyles/ui-native": join(src, "toast.ts"),
    },
  });
  await import(pathToFileURL(join(dir, "bundle.mjs")).href);
} finally {
  await rm(dir, { recursive: true, force: true });
}
