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
const data=new Map<string,string>([["agestyles_favorites_owner","owner-a"],[KEY+":owner-a",JSON.stringify(["p0","p1"])],[KEY+":owner-b",JSON.stringify(["p2"])]]);
export default {getItem:async(key:string)=>data.get(key)??null,setItem:async(key:string,value:string)=>{data.set(key,value)},removeItem:async(key:string)=>{data.delete(key)}};`,
  "entry.tsx": `import React,{useLayoutEffect,useState} from "react";
import {create,act} from "react-test-renderer";
import assert from "node:assert/strict";
import {FavoritesProvider,useFavorites} from "./favorites-context";
import FavoritesScreen from "./favorites-route";
import {RegionContext,catalogCalls,offerCalls,holdNext,release,reject,hasPending} from "./ui";
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const scoped=process.env.EXPECT_SCOPED!=="0", scenario=process.env.FIXTURE_SCENARIO??"region";
let changeOwner:(id:string|null)=>void,changeRegion:(id:string,currency?:string)=>void,loseRegion:(loading:boolean,error:string|null)=>void,toggle:(id:string)=>Promise<void>;
let regionReloads=0;
function Observer(){
 const [owner,setOwner]=useState<string|null>("owner-a");
 const [region,setRegion]=useState<any>({selectedRegion:{id:"r1",currency_code:"usd"},loading:false,error:null});
 changeOwner=setOwner;
 changeRegion=(id,currency=id==="r1"?"usd":"cup")=>setRegion({selectedRegion:{id,currency_code:currency},loading:false,error:null});
 loseRegion=(loading,error)=>setRegion({selectedRegion:null,loading,error});
 const f=useFavorites();
 toggle=f.toggleFavorite;
 useLayoutEffect(()=>{if(f.restored)f.setOwner(owner)},[owner,f.restored,f.setOwner]);
 return <RegionContext.Provider value={{...region,reloadRegions:async()=>{regionReloads++;changeRegion("r1");}}}><FavoritesScreen/></RegionContext.Provider>
}
const waitFor=async(check:()=>boolean)=>{for(let i=0;i<150;i++){if(check())return;await act(async()=>{await new Promise(r=>setTimeout(r,1))})}throw Error("fixture wait timeout "+scenario)};
const flush=async()=>{await act(async()=>{await new Promise(r=>setTimeout(r,20))})};
let root:any;await act(async()=>{root=create(<FavoritesProvider><Observer/></FavoritesProvider>)});
const visible=()=>root.root.findAllByType("product").map((row:any)=>({id:row.props.id,region:row.props.region,labels:row.props.labels,amount:row.props.amount,currency:row.props.currency}));
const cardOpen=(id:string)=>root.root.findAllByType("product").find((row:any)=>row.props.id===id)?.props.open;
const sheet=()=>root.root.findAllByType("sheet")[0]?.props.productId??null;
const sheetProps=()=>root.root.findByType("sheet").props;
const sheetMounted=()=>root.root.findAllByType("sheet").length>0;
const retry=(label="Volver a cargar favoritos")=>root.root.findAll((x:any)=>x.type==="button"&&x.props.accessibilityLabel===label)[0]?.props.onPress;
const text=()=>root.root.findAllByType("span").flatMap((x:any)=>x.children.filter((c:any)=>typeof c==="string")).join(" ");
const result:any={scenario,scoped};
await waitFor(()=>visible().length===2);
assert.equal(sheetMounted(),!scoped,"no hidden detail mount before an explicit open");
assert.deepEqual(visible().map(x=>x.id),["p0","p1"]);
assert.deepEqual(visible().map(x=>x.labels),[["r1-M"],["r1-M"]]);
const original=visible(), oldP0=cardOpen("p0"),oldP1=cardOpen("p1");
if(scenario==="region"){
 await act(async()=>oldP0()); assert.equal(sheet(),"p0");
 const n=catalogCalls.length;holdNext();await act(async()=>changeRegion("r2"));await waitFor(()=>hasPending(n));
 result.during=visible();result.sheetDuring=sheet();result.sheetMountedDuring=sheetMounted();
 assert.equal(sheetMounted(),!scoped,"no hidden mount on region change");
 assert.deepEqual(visible().map(x=>x.region),scoped?[]:["r1","r1"]);
 assert.equal(sheet(),scoped?null:"p0");
 await act(async()=>oldP1());assert.equal(sheet(),scoped?null:"p1");
 await act(async()=>reject(n));await flush();result.failed=visible();result.retry=!!retry();
 if(scoped){assert.equal(retry() instanceof Function,true);assert.match(text(),/No se pudieron cargar/);await act(async()=>retry()());}
 else {assert.equal(retry(),undefined);await act(async()=>changeRegion("r2"));}
 await waitFor(()=>visible().length===2&&visible()[0].region==="r2");
 assert.deepEqual(visible().map(x=>x.currency),["cup","cup"]);assert.deepEqual(visible().map(x=>x.labels),[["r2-M"],["r2-M"]]);
 await act(async()=>changeRegion("r1"));await waitFor(()=>visible().length===2&&visible()[0].region==="r1");
 await act(async()=>oldP0());assert.equal(sheet(),scoped?null:"p0");
}else if(scenario==="remove"){
 const n=catalogCalls.length;holdNext();await act(async()=>toggle("p1"));await waitFor(()=>hasPending(n));
 result.during=visible();assert.deepEqual(visible().map(x=>x.id),scoped?[]:["p0","p1"]);
 await act(async()=>oldP1());assert.equal(sheet(),scoped?null:"p1");
 await act(async()=>reject(n));await flush();result.failed=visible();result.retry=!!retry();
 if(scoped){assert(retry());await act(async()=>retry()());}else{assert(!retry());await act(async()=>changeRegion("r1"));}
 await waitFor(()=>visible().length===1);assert.equal(visible()[0].id,"p0");
}else if(scenario==="same-key"){
 const n=catalogCalls.length;holdNext();await act(async()=>changeRegion("r1"));await waitFor(()=>hasPending(n));
 assert.deepEqual(visible(),original);await act(async()=>reject(n));await flush();assert.deepEqual(visible(),original);
 result.retry=!!retry();
 if(scoped){assert(retry());assert.match(text(),/últimos datos/);await act(async()=>retry()());await waitFor(()=>catalogCalls.length===n+2);assert.deepEqual(visible(),original);assert(!retry());}
 else assert(!retry());
}else if(scenario==="race"){
 const n=catalogCalls.length;holdNext();await act(async()=>changeRegion("r2"));await waitFor(()=>hasPending(n));holdNext();await act(async()=>changeRegion("r3"));await waitFor(()=>hasPending(n+1));
 await act(async()=>reject(n));assert(!retry());assert.deepEqual(visible().map(x=>x.region),scoped?[]:["r1","r1"]);
 await act(async()=>release(n+1));await waitFor(()=>visible().length===2&&visible()[0].region==="r3");assert(!retry());
}else if(scenario==="stale-retry"){
 const n=catalogCalls.length;holdNext();await act(async()=>toggle("p1"));await waitFor(()=>hasPending(n));await act(async()=>reject(n));await flush();
 const oldRetry=retry();if(scoped){assert(oldRetry);holdNext();await act(async()=>changeRegion("r2"));await waitFor(()=>hasPending(n+1));const count=catalogCalls.length;await act(async()=>oldRetry());assert.equal(catalogCalls.length,count);await act(async()=>release(n+1));await waitFor(()=>visible().length===1&&visible()[0].region==="r2");assert(!retry());}else assert(!oldRetry);
}else if(scenario==="owner"){
 const n=catalogCalls.length;holdNext();await act(async()=>changeRegion("r2"));await waitFor(()=>hasPending(n));await act(async()=>changeOwner("owner-b"));await waitFor(()=>visible().length===1&&visible()[0].id==="p2");
 await act(async()=>oldP0());assert.equal(sheet(),null);await act(async()=>release(n));await flush();assert.deepEqual(visible().map(x=>x.id),["p2"]);
}else if(scenario==="missing-region"){
 await act(async()=>loseRegion(true,null));await flush();assert.deepEqual(visible(),[]);result.waiting=text();
 if(scoped){assert.match(text(),/Cargando tus favoritos/);assert.doesNotMatch(text(),/Sin productos disponibles/);}
 else assert.match(text(),/Sin productos disponibles/);
 await act(async()=>loseRegion(false,"No se pudieron cargar las regiones."));await flush();result.error=text();
 if(scoped){assert.match(text(),/No se pudieron cargar las regiones/);assert(retry("Volver a cargar regiones"));await act(async()=>retry("Volver a cargar regiones")());await waitFor(()=>visible().length===2);assert.equal(regionReloads,1);}
 else assert.match(text(),/Sin productos disponibles/);
}else if(scenario==="empty"){
 const n=catalogCalls.length;holdNext();await act(async()=>toggle("p1"));await waitFor(()=>hasPending(n));await act(async()=>toggle("p0"));await flush();
 assert.deepEqual(visible(),[]);assert.match(text(),/Guarda tus favoritos/);await act(async()=>release(n));await flush();assert.deepEqual(visible(),[]);assert.equal(catalogCalls.length,n+1);
}else if(scenario==="no-match"){
 await act(async()=>changeRegion("no-match"));await waitFor(()=>visible().length===0);await flush();
 assert.match(text(),/Sin productos disponibles/);assert.doesNotMatch(text(),/Cargando tus favoritos/);assert(!retry());
}else if(scenario==="sheet-reopen"){
 await act(async()=>oldP0());const first=sheetProps();assert.equal(first.productId,"p0");
 await act(async()=>first.close());assert.equal(sheet(),null);if(scoped)assert.equal(sheetProps().mount,first.mount,"close should not remount");
 await act(async()=>cardOpen("p1")());const second=sheetProps();assert.equal(second.productId,"p1");assert.equal(second.mount!==first.mount,scoped);
 await act(async()=>first.close());assert.equal(sheet(),scoped?"p1":null);
 if(!scoped)await act(async()=>cardOpen("p1")());
 await act(async()=>changeRegion("r1"));await waitFor(()=>visible().length===2);assert.equal(sheet(),"p1");assert.equal(sheetProps().mount,second.mount);
 await act(async()=>second.close());assert.equal(sheet(),null,"same logical scope accepts retained close");
 await act(async()=>cardOpen("p1")());
 await act(async()=>changeRegion("r2"));await waitFor(()=>visible().length===2&&visible()[0].region==="r2");assert.equal(sheet(),scoped?null:"p1");assert.equal(sheetMounted(),!scoped);
 await act(async()=>cardOpen("p1")());assert.equal(sheet(),"p1");assert.equal(sheetProps().mount!==second.mount,scoped);
}else if(scenario==="currency"){
 const n=catalogCalls.length;holdNext();await act(async()=>changeRegion("r1","cup"));await waitFor(()=>hasPending(n));
 result.during=visible();assert.deepEqual(visible().map(x=>x.currency),scoped?[]:["cup","cup"]);await act(async()=>release(n));await waitFor(()=>visible().length===2);assert.deepEqual(visible().map(x=>x.currency),["cup","cup"]);
}else throw Error("Unknown scenario");
Object.assign(result,{catalogCalls:catalogCalls.length,offerCalls:offerCalls.length,visible:visible(),sheet:sheet()});
console.log(JSON.stringify(result));
await act(async()=>root.unmount());`,
  "ui.tsx": `import React,{createContext,useContext,useState} from "react";
const primitive=(name:string)=>(props:any)=>React.createElement(name,props,props.children);
export const View=primitive("div"),Text=primitive("span"),TouchableOpacity=primitive("button"),ActivityIndicator=primitive("spinner");
export const StyleSheet={create:(s:any)=>s};
export const FlatList=({data,renderItem,ListEmptyComponent,ListHeaderComponent,ListFooterComponent}:any)=><list>{ListHeaderComponent}{data.length?data.map((item:any)=>React.createElement(React.Fragment,{key:item.id},renderItem({item}))):ListEmptyComponent}{ListFooterComponent}</list>;
export const RegionContext=createContext<any>({selectedRegion:{id:"r1",currency_code:"usd"},loading:false,error:null});
export const useRegion=()=>useContext(RegionContext);
export const ProductCard=({product,onOpen}:any)=><product id={product.id} region={product.metadata.region} labels={product.metadata.available_variant_labels} amount={product.metadata.amount} currency={useRegion().selectedRegion?.currency_code} open={()=>onOpen(product)}/>;
let nextMount=0;
export const ProductDetail=({productId,onClose}:any)=>{const [mount]=useState(()=>++nextMount);return <sheet productId={productId} mount={mount} close={onClose}/>};
export const FollowedStores=()=>null;export const WebFooter=()=>null;export const Icon=()=>null;
export const CONTENT_MAX=1240;export const useResponsive=()=>({columns:2,isWideWeb:false});
const colors={background:"white",text:"black",icon:"black",tint:"blue",onTint:"white",surfaceMuted:"gray"};
export const Colors={light:colors,dark:colors};export const useColorScheme=()=> "light";
const router={push:()=>{}};export const useRouter=()=>router;
export const useFollows=()=>({follows:[],phase:"idle",signedIn:false});
export const buyerPath=(p:string)=>p;
export const catalogCalls:any[]=[];export const offerCalls:any[]=[];
const pending=new Map<number,{resolve:()=>void,reject:()=>void}>();let hold=false;
export function holdNext(){hold=true}
export const hasPending=(id:number)=>pending.has(id);
export function release(id:number){const p=pending.get(id);if(!p)throw Error("missing hold "+id);pending.delete(id);p.resolve()}
export function reject(id:number){const p=pending.get(id);if(!p)throw Error("missing hold "+id);pending.delete(id);p.reject()}
export const listStoreProducts=async(_client:any,{regionId,offset=0,limit=100}:any)=>{
 const index=catalogCalls.length;catalogCalls.push({regionId,offset,limit});
 if(hold){hold=false;await new Promise<void>((resolve,reject)=>pending.set(index,{resolve,reject:()=>reject(Error("delayed failure"))}))}
 const products=(regionId==="no-match"?["p2"]:["p0","p1","p2"]).map((id,i)=>({id,variants:[],metadata:{region:regionId,amount:(regionId==="r1"?10:200)+i}}));
 return {products,count:products.length};
};
export const sdk={client:{fetch:async(_path:string,{query}:any)=>{
 const {region_id:region,product_id:ids}=query;
 offerCalls.push({region,ids});
 return {count:ids.length,offers:ids.map((id:string)=>({product_id:id,seller_id:region,seller:{name:region},label:region+"-M"}))};
}}};
export const storeLabel=(sellers:any[])=>sellers.map(s=>s.name).join(",");
export const confirmedVariantLabels=(_variants:any,offers:any[])=>offers.map(o=>o.label);`,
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
