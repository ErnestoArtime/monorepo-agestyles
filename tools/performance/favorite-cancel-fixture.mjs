import { mkdtemp, mkdir, copyFile, writeFile, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
const [checkout, dependencies] = process.argv.slice(2);
if (!checkout || !dependencies)
  throw Error("usage: node fixture.mjs checkout temporary-dependencies");
const repo = resolve(checkout),
  depRoot = resolve(dependencies);
const loadTestDependency = createRequire(join(depRoot, "package.json"));
const { build } = loadTestDependency("esbuild");
const dir = await mkdtemp(join(tmpdir(), "ag-favorites-cancel-"));
const src = join(dir, "src");
const fixtures = {
  "storage.ts": `const KEY="agestyles_favorite_product_ids";
const scenario=process.env.FIXTURE_SCENARIO;
const ownerIds=scenario==="tail"?["p9999","p0"]:scenario==="owner"?["missing"]:["region","nav"].includes(scenario??"")?["p299"]:["p0"];
const data=new Map<string,string>([["agestyles_favorites_owner","owner-a"],[KEY+":owner-a",JSON.stringify(ownerIds)],[KEY+":owner-b",JSON.stringify(["p0"])]]);
export default {getItem:async(key:string)=>data.get(key)??null,setItem:async(key:string,value:string)=>{data.set(key,value)},removeItem:async(key:string)=>{data.delete(key)}};`,
  "entry.tsx": `import React,{useLayoutEffect,useState} from "react";
import {create,act} from "react-test-renderer";
import assert from "node:assert/strict";
import {FavoritesProvider,useFavorites} from "./favorites-context";
import FavoritesScreen from "./favorites-route";
import {RegionContext, catalogCalls,offerCalls,release,reject,hasPending} from "./ui";
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const scenario=process.env.FIXTURE_SCENARIO??"owner";
const cancelled=process.env.EXPECT_CANCELLED!=="0";
let changeOwner:(id:string|null)=>void,changeRegion:(id:string)=>void;
function Observer(){
 const [owner,setOwner]=useState<string|null>("owner-a");
 const [region,setRegion]=useState({id:"r1"});
 changeOwner=setOwner;changeRegion=(id)=>setRegion({id});
 const f=useFavorites();
 useLayoutEffect(()=>{if(f.restored)f.setOwner(owner)},[owner,f.restored,f.setOwner]);
 return <RegionContext.Provider value={region}><FavoritesScreen/></RegionContext.Provider>
}
const waitFor=async(check:()=>boolean)=>{for(let i=0;i<150;i++){if(check())return;await act(async()=>{await new Promise(r=>setTimeout(r,1))})}throw Error("fixture wait timeout")};
const flush=async()=>{await act(async()=>{await new Promise(r=>setTimeout(r,20))})};
let root:any;await act(async()=>{root=create(<FavoritesProvider><Observer/></FavoritesProvider>)});
const visible=()=>root.root.findAllByType("product").map((row:any)=>({id:row.props.id,region:row.props.region,labels:row.props.labels}));
const retry=()=>root.root.findAll((x:any)=>x.type==="button"&&x.props.accessibilityLabel==="Volver a cargar favoritos")[0]?.props.onPress;
const tab=(name:string)=>root.root.findAll((x:any)=>x.type==="button"&&String(x.props.accessibilityLabel??"").startsWith(name))[0]?.props.onPress;
const result:any={scenario,cancelled};
await waitFor(()=>catalogCalls.length>0);
if(scenario==="tail"){
 await waitFor(()=>visible().length===2);
 assert.deepEqual(visible().map(x=>x.id),["p0","p9999"]);
 assert.equal(catalogCalls.length,100);
}else if(scenario==="owner"){
 await waitFor(()=>hasPending("catalog-r1-0"));
 await act(async()=>changeOwner("owner-b"));
 await waitFor(()=>visible().some(x=>x.id==="p0"));
 assert.equal(catalogCalls.length,2);
 await act(async()=>release("catalog-r1-0"));
 await waitFor(()=>catalogCalls.length===(cancelled?2:101));
 await flush();
 assert.deepEqual(visible().map(x=>x.id),["p0"]);
 assert.equal(catalogCalls.length,cancelled?2:101);
}else if(scenario==="region"){
 await waitFor(()=>hasPending("catalog-r1-0"));
 await act(async()=>changeRegion("r2"));await waitFor(()=>hasPending("catalog-r2-0"));
 await act(async()=>changeRegion("r3"));await waitFor(()=>hasPending("catalog-r3-0"));
 await act(async()=>reject("catalog-r1-0"));
 assert.equal(retry(),undefined,"old rejection may not set error");
 await act(async()=>release("catalog-r2-0"));
 await flush();
 await act(async()=>release("catalog-r3-0"));
 await waitFor(()=>visible().some(x=>x.id==="p299"&&x.region==="r3"));
 assert.equal(catalogCalls.length,cancelled?5:7);
 assert.deepEqual(visible().map(x=>x.region),["r3"]);
}else if(scenario==="nav"){
 await waitFor(()=>hasPending("catalog-nav-0"));
 await act(async()=>tab("Tiendas")());await act(async()=>tab("Productos")());
 await waitFor(()=>hasPending("catalog-nav-1"));
 await act(async()=>tab("Tiendas")());await act(async()=>tab("Productos")());
 await waitFor(()=>visible().some(x=>x.id==="p299"));
 assert.equal(catalogCalls.length,5);
 await act(async()=>release("catalog-nav-0"));await act(async()=>release("catalog-nav-1"));
 await flush();
 assert.equal(catalogCalls.length,cancelled?5:9);
 assert.deepEqual(visible().map(x=>x.id),["p299"]);
}else if(scenario==="offers"){
 await waitFor(()=>hasPending("offers-r1-0"));
 await act(async()=>changeRegion("r2"));
 await waitFor(()=>visible().some(x=>x.region==="r2"));
 await act(async()=>release("offers-r1-0"));await flush();
 assert.equal(catalogCalls.length,2);
 assert.equal(offerCalls.length,cancelled?2:4);
 assert.deepEqual(visible().map(x=>x.region),["r2"]);
}else if(scenario==="active-error"){
 await waitFor(()=>!!retry());
 await act(async()=>retry()());
 await waitFor(()=>visible().some(x=>x.id==="p0"));
 assert.equal(catalogCalls.length,2);
 assert.equal(retry(),undefined);
}else if(scenario==="offer-error"){
 await waitFor(()=>visible().some(x=>x.id==="p0"));
 assert.equal(offerCalls.length,1);
 assert.equal(retry(),undefined);
 assert.equal(visible()[0]?.labels,undefined);
}else if(scenario==="stale-handler"){
 await waitFor(()=>!!retry());
 const oldRetry=retry();
 await act(async()=>changeOwner("owner-b"));
 await waitFor(()=>visible().some(x=>x.id==="p0"));
 const before=catalogCalls.length;
 await act(async()=>oldRetry());await flush();
 assert.equal(catalogCalls.length,cancelled?before:before+1);
 // The candidate must keep the active owner's cards even with an old event handler.
 if(cancelled)assert.deepEqual(visible().map(x=>x.id),["p0"]);
}else throw Error("Unknown fixture scenario");
Object.assign(result,{catalogCalls:catalogCalls.length,rowsReturning:catalogCalls.reduce((sum,x)=>sum+x.rows,0),mockBodyBytes:catalogCalls.reduce((sum,x)=>sum+x.bodyBytes,0),offerCalls:offerCalls.length,visible:visible()});
console.log(JSON.stringify(result));
await act(async()=>root.unmount());`,
  "ui.tsx": `import React,{createContext,useContext} from "react";
const primitive=(name:string)=>(props:any)=>React.createElement(name,props,props.children);
export const View=primitive("div"),Text=primitive("span"),TouchableOpacity=primitive("button"),ActivityIndicator=primitive("spinner");
export const StyleSheet={create:(s:any)=>s};
export const FlatList=({data,renderItem,ListEmptyComponent,ListFooterComponent}:any)=><list>{data.length?data.map((item:any)=>React.createElement(React.Fragment,{key:item.id},renderItem({item}))):ListEmptyComponent}{ListFooterComponent}</list>;
export const ProductCard=({product,onOpen}:any)=><product id={product.id} region={product.metadata.region} labels={product.metadata.available_variant_labels} open={()=>onOpen(product)}/>;
export const ProductDetail=({productId}:any)=><sheet productId={productId}/>;
export const FollowedStores=()=>null;export const WebFooter=()=>null;export const Icon=()=>null;
export const CONTENT_MAX=1240;export const useResponsive=()=>({columns:2,isWideWeb:false});
const colors={background:"white",text:"black",icon:"black",tint:"blue",onTint:"white",surfaceMuted:"gray"};
export const Colors={light:colors,dark:colors};export const useColorScheme=()=> "light";
export const RegionContext=createContext({id:"r1"});export const useRegion=()=>({selectedRegion:useContext(RegionContext)});
const router={push:()=>{}};export const useRouter=()=>router;
export const useFollows=()=>({follows:[],phase:"idle",signedIn:false});
export const buyerPath=(p:string)=>p;
const scenario=process.env.FIXTURE_SCENARIO??"owner";
const total=["tail","owner"].includes(scenario)?10000:300;
export const catalogCalls:any[]=[];
export const offerCalls:any[]=[];
const pending=new Map<string,{resolve:()=>void,reject:()=>void}>();
function hold(key:string){return new Promise<void>((resolve,reject)=>{pending.set(key,{resolve,reject:()=>reject(Error("mock stale failure"))})})}
export const hasPending=(key:string)=>pending.has(key);
export function release(key:string){const p=pending.get(key);if(!p)throw Error("missing hold "+key);pending.delete(key);p.resolve()}
export function reject(key:string){const p=pending.get(key);if(!p)throw Error("missing hold "+key);pending.delete(key);p.reject()}
export const listStoreProducts=async(_client:any,{regionId,offset=0,limit=100}:any)=>{
 const index=catalogCalls.length;
 const products=Array.from({length:Math.min(limit,total-offset)},(_,i)=>({id:"p"+(offset+i),variants:[],metadata:{region:regionId}}));
 catalogCalls.push({offset,limit,regionId,rows:products.length,bodyBytes:JSON.stringify({products,count:total}).length});
 if(scenario==="owner"&&index===0)await hold("catalog-r1-0");
 if(scenario==="region"&&offset===0)await hold("catalog-"+regionId+"-0");
 if(scenario==="nav"&&index<2)await hold("catalog-nav-"+index);
 if(["active-error","stale-handler"].includes(scenario)&&index===0)throw Error("mock active failure");
 return {products,count:total};
};
export const sdk={client:{fetch:async(_path:string,{query}:any)=>{
 const {region_id:region,offset=0}=query;
 offerCalls.push({region,offset});
 if(scenario==="offers"&&region==="r1"&&offset===0)await hold("offers-r1-0");
 if(scenario==="offer-error")throw Error("mock label failure");
 return {count:scenario==="offers"&&region==="r1"?201:0,offers:[]};
}}};
export const storeLabel=()=>null;export const confirmedVariantLabels=()=>[];`,
  "toast.ts": `const toast={show:()=>{}};export const useToast=()=>toast;`,
};
try {
  await mkdir(src);
  await copyFile(
    join(repo, "packages/buyer-experience/src/context/favorites-context.tsx"),
    join(src, "favorites-context.tsx"),
  );
  await copyFile(
    join(repo, "packages/buyer-experience/src/routes/(drawer)/(tabs)/favorites.tsx"),
    join(src, "favorites-route.tsx"),
  );
  for (const [name, value] of Object.entries(fixtures)) await writeFile(join(src, name), value);
  await symlink(join(depRoot, "node_modules"), join(dir, "node_modules"), "dir");
  await build({
    absWorkingDir: dir,
    entryPoints: [join(src, "entry.tsx")],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(dir, "bundle.mjs"),
    external: ["react", "react-test-renderer"],
    plugins: [
      {
        name: "route-fixture",
        setup(build) {
          build.onResolve({ filter: /.*/ }, (args) => {
            if (args.importer !== join(src, "favorites-route.tsx")) return;
            if (args.path.endsWith("/context/favorites-context"))
              return { path: join(src, "favorites-context.tsx") };
            if (
              args.path.startsWith(".") ||
              [
                "react-native",
                "expo-router",
                "@agestyles/icons",
                "@agestyles/api-client/store",
              ].includes(args.path)
            )
              return { path: join(src, "ui.tsx") };
          });
        },
      },
    ],
    alias: {
      "@react-native-async-storage/async-storage": join(src, "storage.ts"),
      "@agestyles/ui-native": join(src, "toast.ts"),
    },
  });
  await import(pathToFileURL(join(dir, "bundle.mjs")).href);
} finally {
  await rm(dir, { recursive: true, force: true });
}
