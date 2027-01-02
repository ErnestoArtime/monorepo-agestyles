import { mkdtemp, mkdir, copyFile, writeFile, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

// Actual React provider, controlled synthetic storage, no external connections.
const [checkout, dependencies] = process.argv.slice(2);
if (!checkout || !dependencies)
  throw new Error("Uso: node tools/performance/favorites-owner-fixture.mjs CHECKOUT TEMP_DEPS");
const repo = resolve(checkout);
const depRoot = resolve(dependencies);
const loadTestDependency = createRequire(join(depRoot, "package.json"));
const { build } = loadTestDependency("esbuild");
const dir = await mkdtemp(join(tmpdir(), "ag-favorites-owner-"));
const src = join(dir, "src");
const fixtures = {
  "storage.ts":
    'const KEYS="agestyles_favorite_product_ids";\nexport const data=new Map<string,string>([\n["agestyles_favorites_owner","owner-a"],[KEYS,JSON.stringify(["guest"])],\n[KEYS+":owner-a",JSON.stringify(["only-a"])],[KEYS+":owner-b",JSON.stringify(["only-b"])],\n[KEYS+":owner-c",JSON.stringify(["only-c"])],[KEYS+":owner-d",JSON.stringify(["only-d"])]\n]);\nexport const operations:{method:string,key:string,value?:string}[]=[];\nconst pauses=new Map<string,Promise<void>>();\nconst failures=new Set<string>();\nexport function pause(method:string,key:string){const name=method+":"+key;let release!:()=>void;pauses.set(name,new Promise<void>(r=>release=r));return ()=>{pauses.delete(name);release()}}\nexport function failNext(method:string,key:string){failures.add(method+":"+key)}\nasync function wait(method:string,key:string){await pauses.get(method+":"+key);if(failures.delete(method+":"+key))throw Error("fixture IO failure")}\nexport default {getItem:async(key:string)=>{operations.push({method:"get",key});await wait("get",key);return data.get(key)??null},\nsetItem:async(key:string,value:string)=>{operations.push({method:"set",key,value});await wait("set",key);data.set(key,value)},\nremoveItem:async(key:string)=>{operations.push({method:"remove",key});await wait("remove",key);data.delete(key)}};\n',
  "toast.ts": "const toast={show:()=>{}};export const useToast=()=>toast;",
  "entry.tsx":
    'import React,{useLayoutEffect,useState} from "react";\nimport {create,act} from "react-test-renderer";\nimport assert from "node:assert/strict";\nimport {FavoritesProvider,useFavorites} from "./favorites-context";\nimport FavoritesScreen from "./favorites-route";\nimport {data,operations,pause,failNext} from "./storage";\n(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;\nconst KEY="agestyles_favorite_product_ids";\nlet api:any, changeSession:(id:string|null)=>void;\nfunction Observer(){const [owner,setOwner]=useState<string|null>("owner-a");changeSession=setOwner;const f=useFavorites();api=f;useLayoutEffect(()=>{if(f.restored) f.setOwner(owner)},[owner,f.restored,f.setOwner]);return <><span>{f.ready?f.favoriteIds.join(","):"loading"}</span><FavoritesScreen/></>}\nconst seen=()=>[...api.favoriteIds];\nconst stored=(owner:string|null)=>JSON.parse(data.get(owner?KEY+":"+owner:KEY)??"[]");\nconst waitFor=async(check:()=>boolean)=>{for(let i=0;i<100;i++){if(check())return;await act(async()=>{await new Promise(r=>setTimeout(r,1))})}throw Error("fixture wait timeout")};\nlet root:any;await act(async()=>{root=create(<FavoritesProvider><Observer/></FavoritesProvider>)});\nawait waitFor(()=>api.ready&&api.restored);assert.deepEqual(seen(),["only-a"]);\nconst visible=()=>root.root.findAllByType("product").map((row:any)=>row.props.id);\nconst sheet=()=>root.root.findByType("sheet").props.productId;\nawait waitFor(()=>visible().includes("only-a"));assert.deepEqual(visible(),["only-a"]);\nconst staleOpen=root.root.findByType("product").props.open;\nawait act(async()=>staleOpen());assert.equal(sheet(),"only-a");\nconst checks:string[]=[];\nconst staleToggleA=api.toggleFavorite;\nconst blockedRead=pause("get",KEY+":owner-b");\nawait act(async()=>changeSession("owner-b"));await waitFor(()=>operations.some(x=>x.method==="get"&&x.key===KEY+":owner-b"));\nassert.equal(api.ready,false);assert.equal(api.restored,true);assert.deepEqual(seen(),[]);assert.deepEqual(visible(),[]);assert.equal(sheet(),null);\nconst writesBefore=operations.filter(x=>x.method==="set").length;\nawait act(async()=>await api.toggleFavorite("stale-click"));\nassert.equal(operations.filter(x=>x.method==="set").length,writesBefore);\nawait act(async()=>changeSession("owner-c"));assert.equal(api.ready,false);assert.deepEqual(seen(),[]);\nblockedRead();await waitFor(()=>api.ready&&seen().includes("only-c"));\nassert.deepEqual(seen(),["only-c","guest"]);await waitFor(()=>visible().includes("only-c"));assert.deepEqual([...visible()].sort(),["guest","only-c"]);await act(async()=>staleOpen());assert.equal(sheet(),null);assert.deepEqual(stored("owner-a"),["only-a"]);assert.deepEqual(stored("owner-b"),["only-b"]);assert.deepEqual(stored("owner-c"),["only-c","guest"]);assert.deepEqual(stored(null),[]);\nconst afterSwitch=operations.length;await act(async()=>await staleToggleA("late-a"));assert.equal(operations.length,afterSwitch);assert.deepEqual(seen(),["only-c","guest"]);\nchecks.push("a→b delayed read→c: no stale visibility, click or write; late old handler blocked; guest transferred once");\nconst blockedWrite=pause("set",KEY+":owner-c");let cWrite!:Promise<void>;\nawait act(async()=>{cWrite=api.toggleFavorite("new-c")});await waitFor(()=>operations.some(x=>x.method==="set"&&x.key===KEY+":owner-c"&&x.value?.includes("new-c")));\nawait act(async()=>changeSession("owner-d"));assert.equal(api.ready,false);assert.deepEqual(seen(),[]);\nawait act(async()=>await api.toggleFavorite("stale-d"));assert.deepEqual(stored("owner-d"),["only-d"]);\nblockedWrite();await act(async()=>{await cWrite});await waitFor(()=>api.ready&&seen().includes("only-d"));\nassert.deepEqual(stored("owner-c"),["only-c","guest","new-c"]);assert.deepEqual(seen(),["only-d"]);\nchecks.push("c write delayed→d: captured owner, queue before read, no cross-owner overlay");\nconst blockedD=pause("set",KEY+":owner-d");let one!:Promise<void>,two!:Promise<void>;\nawait act(async()=>{one=api.toggleFavorite("d1");two=api.toggleFavorite("d2")});\nassert.deepEqual(seen(),["only-d","d1","d2"]);await waitFor(()=>operations.some(x=>x.method==="set"&&x.key===KEY+":owner-d"&&x.value?.includes("d1")));\nassert.ok(!operations.some(x=>x.method==="set"&&x.key===KEY+":owner-d"&&x.value?.includes("d2")));\nblockedD();await act(async()=>{await Promise.all([one,two])});assert.deepEqual(stored("owner-d"),["only-d","d1","d2"]);\nfailNext("set",KEY+":owner-d");await act(async()=>{await assert.rejects(api.toggleFavorite("failed-d"))});\nassert.deepEqual(seen(),["only-d","d1","d2"]);assert.deepEqual(stored("owner-d"),seen());\nchecks.push("same owner writes serialized and latest failure rolls back");\nconst blockedGuest=pause("get",KEY);await act(async()=>changeSession(null));assert.equal(api.ready,false);assert.deepEqual(seen(),[]);\nblockedGuest();await waitFor(()=>api.ready);assert.deepEqual(seen(),[]);assert.equal(data.get("agestyles_favorites_owner"),undefined);\nawait act(async()=>await api.toggleFavorite("new-guest"));assert.deepEqual(stored(null),["new-guest"]);\nconst transferWrite=pause("set","agestyles_favorites_owner");await act(async()=>changeSession("owner-b"));await waitFor(()=>operations.some(x=>x.method==="set"&&x.key==="agestyles_favorites_owner"&&x.value==="owner-b"));\nawait act(async()=>changeSession("owner-c"));assert.deepEqual(seen(),[]);assert.equal(api.ready,false);\ntransferWrite();await waitFor(()=>api.ready&&seen().includes("only-c"));assert.deepEqual(seen(),["only-c","guest","new-c"]);assert.deepEqual(stored("owner-b"),["only-b","new-guest"]);assert.deepEqual(stored(null),[]);\nchecks.push("sign-out guest + transfer begun to b then c: complete b transfer, no guest duplication");\nconst writesBeforeFailure=operations.filter(x=>x.method!=="get").length;\nfailNext("get",KEY+":owner-d");await act(async()=>changeSession("owner-d"));await waitFor(()=>Boolean(api.error));\nassert.equal(api.ready,false);assert.deepEqual(seen(),[]);assert.deepEqual(visible(),[]);assert.equal(sheet(),null);await act(async()=>await api.toggleFavorite("failed-read-click"));assert.equal(operations.filter(x=>x.method!=="get").length,writesBeforeFailure);assert.deepEqual(stored("owner-d"),["only-d","d1","d2"]);\nconst retry=root.root.findAllByType("button").find((b:any)=>b.props.accessibilityLabel==="Volver a cargar favoritos");assert.ok(retry);await act(async()=>retry.props.onPress());await waitFor(()=>api.ready);assert.deepEqual(seen(),["only-d","d1","d2"]);assert.equal(api.error,null);\nawait act(async()=>changeSession("owner-empty"));await waitFor(()=>api.ready);assert.deepEqual(seen(),[]);await act(async()=>await api.toggleFavorite("first-empty"));assert.deepEqual(stored("owner-empty"),["first-empty"]);\nchecks.push("failed read is unknown: no writes, no visible data, retry recovers; truly absent owner is empty and editable");\nawait act(async()=>root.unmount());\nconsole.log(JSON.stringify({checks,owners:{a:stored("owner-a"),b:stored("owner-b"),c:stored("owner-c"),d:stored("owner-d"),guest:stored(null)},operations:operations.length},null,2));\n',
  "ui.tsx":
    'import React from "react";\nconst primitive=(name:string)=>(props:any)=>React.createElement(name,props,props.children);\nexport const View=primitive("div"),Text=primitive("span"),TouchableOpacity=primitive("button"),ActivityIndicator=primitive("spinner");\nexport const StyleSheet={create:(s:any)=>s};\nexport const FlatList=({data,renderItem,ListEmptyComponent,ListFooterComponent}:any)=><list>{data.length?data.map((item:any)=>React.createElement(React.Fragment,{key:item.id},renderItem({item}))):ListEmptyComponent}{ListFooterComponent}</list>;\nexport const ProductCard=({product,onOpen}:any)=><product id={product.id} open={()=>onOpen(product)}/>;\nexport const ProductDetail=({productId}:any)=><sheet productId={productId}/>;\nexport const FollowedStores=()=>null;export const WebFooter=()=>null;export const Icon=()=>null;\nexport const CONTENT_MAX=1240;export const useResponsive=()=>({columns:2,isWideWeb:false});\nconst colors={background:"white",text:"black",icon:"black",tint:"blue",onTint:"white",surfaceMuted:"gray"};\nexport const Colors={light:colors,dark:colors};export const useColorScheme=()=> "light";\nconst region={id:"fixture-region"};export const useRegion=()=>({selectedRegion:region});\nconst router={push:()=>{}};export const useRouter=()=>router;\nexport const useFollows=()=>({follows:[],phase:"idle",signedIn:false});\nexport const buyerPath=(p:string)=>p;\nconst products=["only-a","only-b","only-c","only-d","guest","new-c","d1","d2","new-guest","first-empty"].map(id=>({id,variants:[],metadata:{}}));\nexport const listStoreProducts=async()=>({products,count:products.length});\nexport const sdk={client:{fetch:async()=>({count:0,offers:[]})}};\nexport const storeLabel=()=>null;export const confirmedVariantLabels=()=>[];\n',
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
