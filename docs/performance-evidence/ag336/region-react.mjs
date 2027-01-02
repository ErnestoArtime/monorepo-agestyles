import { mkdtemp, mkdir, copyFile, writeFile, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

// Real React reconciliation with simulated region API and storage only.
const [checkout, dependencies] = process.argv.slice(2);
if (!checkout || !dependencies) throw Error("Uso: node region-react.mjs CHECKOUT TEMP_DEPS");
const repo = resolve(checkout);
const deps = resolve(dependencies);
const { build } = createRequire(join(deps, "package.json"))("esbuild");
const dir = await mkdtemp(join(tmpdir(), "ag336-region-react-"));
const src = join(dir, "src");

const fixtures = {
  "storage.ts": `
const data = new Map<string,string>();
let readGate:any,writeGate:any;
const defer = () => {let release!:()=>void;const promise=new Promise<void>(r=>release=r);return {promise,release};};
const gate = (key:string)=>{const pending=defer(),started=defer();return {key,pending,started};};
export const armRead=(key:string)=>{readGate=gate(key);return {started:readGate.started.promise,release:readGate.pending.release};};
export const armWrite=(key:string)=>{writeGate=gate(key);return {started:writeGate.started.promise,release:writeGate.pending.release};};
export const reset=(entries:Record<string,string>)=>{data.clear();for(const [k,v] of Object.entries(entries))data.set(k,v);readGate=undefined;writeGate=undefined;};
export const get=(key:string)=>data.get(key)??null;
export default {
 async getItem(key:string){const value=get(key);if(readGate?.key===key){const g=readGate;readGate=undefined;g.started.release();await g.pending.promise;}return value;},
 async setItem(key:string,value:string){if(writeGate?.key===key){const g=writeGate;writeGate=undefined;g.started.release();await g.pending.promise;}data.set(key,value);}
};`,
  "config.ts": `
export const requests:any[]=[];
export const makeRegions=(label:string)=>[{id:"r1",name:label,countries:[{iso_2:"cu"},{iso_2:"ca"}]},{id:"r2",name:label,countries:[{iso_2:"us"}]}];
export const sdk={store:{region:{list:()=>new Promise((resolve,reject)=>requests.push({respond:(regions:any[])=>resolve({regions}),fail:()=>reject(Error("fake offline"))}))}}};
`,
  "hooks/use-keep-trying.ts": "export function useKeepTrying() {}",
  "entry.tsx": `
import assert from "node:assert/strict";
import React from "react";
import { create, act } from "react-test-renderer";
import { RegionProvider, useRegion } from "./context/region-context";
import { makeRegions, requests } from "./config";
import { reset, get, armRead, armWrite } from "./storage";
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const REGION="selected_region_id",COUNTRY="selected_country_code",CACHE="agestyles:regions";
let ctx:any,renderer:any;
const flush=()=>new Promise<void>(r=>setImmediate(r));
function Consumer(){ctx=useRegion();return <span>{ctx.selectedRegion?.id??"-"}</span>}
const mount=async(entries:Record<string,string>)=>{reset(entries);requests.length=0;await act(async()=>{renderer=create(<RegionProvider><Consumer/></RegionProvider>);await flush()});};
const unmount=async()=>await act(async()=>renderer.unmount());
const respond=async(index:number,list:any[])=>await act(async()=>{requests[index].respond(list);await flush()});
const choose=async(region:any,country:string)=>await act(async()=>{await ctx.setSelectedRegion(region,country)});
const pick=(region:string,country:string)=>{assert.equal(ctx.selectedRegion?.id,region);assert.equal(ctx.selectedCountryCode,country)};
const stored=(region:string,country:string)=>{assert.equal(get(REGION),region);assert.equal(get(COUNTRY),country)};
const startReload=async()=>{let p!:Promise<void>;await act(async()=>{p=ctx.reloadRegions();await flush()});return {p}};
const finish=async(p:Promise<void>)=>await act(async()=>{await p});
const cases:string[]=[];
// No stored region, and older failed load may not turn off the latest loader.
await mount({});assert.equal(ctx.loading,true);
const current=await startReload();assert.equal(requests.length,2);
await act(async()=>{requests[0].fail();await flush()});
assert.equal(ctx.loading,true);assert.equal(ctx.error,null);
await respond(1,makeRegions("initial"));await finish(current.p);
pick("r1","cu");assert.equal(ctx.loading,false);assert.equal(ctx.error,null);
cases.push("startup/no saved; stale failure cannot turn off loader");
// Network failure after cached invalid saved preference keeps usable fallback.
await unmount();await mount({[REGION]:"missing",[COUNTRY]:"zz",[CACHE]:JSON.stringify(makeRegions("cache"))});
pick("r1","cu");assert.equal(ctx.loading,false);
await act(async()=>{requests[0].fail();await flush()});assert.equal(ctx.error,null);pick("r1","cu");
cases.push("cached startup invalid preference and offline fallback");
await unmount();await mount({[REGION]:"r1",[COUNTRY]:"ca"});await respond(0,makeRegions("initial"));pick("r1","ca");
const delayed=armRead(REGION),fresh=await startReload();await respond(1,makeRegions("fresh"));await delayed.started;
await choose(makeRegions("initial")[1],"us");stored("r2","us");
await act(async()=>{delayed.release();await fresh.p});
pick("r2","us");assert.equal(ctx.selectedRegion.name,"fresh");stored("r2","us");
cases.push("late saved preference cannot overwrite explicit selection");
// A list requested before fresh explicit choice omits new target; ignore, then a later authoritative reload can fallback.
await choose(makeRegions("fresh")[0],"cu");
const older=await startReload();await choose(makeRegions("fresh")[1],"us");
await respond(2,[makeRegions("older")[0]]);await finish(older.p);pick("r2","us");assert.equal(ctx.regions.length,2);
assert.equal(JSON.parse(get(CACHE)!)[1].id,"r2");
const later=await startReload();await respond(3,[makeRegions("authoritative")[0]]);await finish(later.p);
pick("r1","cu");stored("r2","us");cases.push("older list cannot invalidate recent choice; newer list fallback");
// Newer network data wins even when old network response arrives after.
const a=await startReload(),b=await startReload();await respond(5,makeRegions("latest"));await finish(b.p);
await respond(4,makeRegions("stale"));await finish(a.p);
pick("r2","us");assert.equal(ctx.selectedRegion.name,"latest");assert.equal(JSON.parse(get(CACHE)!)[0].name,"latest");
cases.push("concurrent reload reversed completion");
// In-flight write pair serialized, superseded queued pair skipped; UI always latest.
const write=armWrite(REGION);let p1!:Promise<void>,p2!:Promise<void>,p3!:Promise<void>;
await act(async()=>{p1=ctx.setSelectedRegion(makeRegions("latest")[0],"cu");await write.started});
await act(async()=>{p2=ctx.setSelectedRegion(makeRegions("latest")[0],"ca");p3=ctx.setSelectedRegion(makeRegions("latest")[1],"us");await flush()});
pick("r2","us");await act(async()=>{write.release();await Promise.all([p1,p2,p3])});stored("r2","us");
cases.push("concurrent selection writes preserve final pair");
// Cache list writes cannot finish backwards.
const cache=armWrite(CACHE),c=await startReload();await respond(6,makeRegions("cached-old"));await cache.started;
const d=await startReload();await respond(7,makeRegions("cached-new"));
assert.equal(ctx.selectedRegion.name,"cached-new");
await act(async()=>{cache.release();await Promise.all([c.p,d.p])});
assert.equal(JSON.parse(get(CACHE)!)[0].name,"cached-new");
cases.push("cache write final newest");
await unmount();console.log(JSON.stringify({node:process.version,react:React.version,cases,pass:cases.length},null,2));
`,
};
try {
  for (const folder of ["context", "lib", "hooks"])
    await mkdir(join(src, folder), { recursive: true });
  for (const name of [
    "context/region-context.tsx",
    "lib/region-choice.ts",
    "lib/region-read-order.ts",
  ])
    await copyFile(join(repo, "packages/buyer-experience/src", name), join(src, name));
  for (const [name, value] of Object.entries(fixtures)) await writeFile(join(src, name), value);
  await symlink(join(deps, "node_modules"), join(dir, "node_modules"), "dir");
  await build({
    absWorkingDir: dir,
    entryPoints: [join(src, "entry.tsx")],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(dir, "bundle.mjs"),
    external: ["react", "react-test-renderer"],
    alias: { "@react-native-async-storage/async-storage": join(src, "storage.ts") },
  });
  await import(pathToFileURL(join(dir, "bundle.mjs")).href);
} finally {
  await rm(dir, { recursive: true, force: true });
}
