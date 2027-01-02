import { mkdtemp, mkdir, copyFile, writeFile, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
const [checkout, dependencies] = process.argv.slice(2);
const repo = resolve(checkout),
  depRoot = resolve(dependencies);
const loadTestDependency = createRequire(join(depRoot, "package.json"));
const { build } = loadTestDependency("esbuild");
const dir = await mkdtemp(join(tmpdir(), "ag-favorites-scan-"));
const src = join(dir, "src");
const fixtures = {
  "storage.ts":
    'const KEY="agestyles_favorite_product_ids";let scenario=process.env.FIXTURE_SCENARIO??"tail";const data=new Map<string,string>([["agestyles_favorites_owner","owner-a"],[KEY+":owner-a",JSON.stringify([scenario==="stale"?"missing":"p9999"])],[KEY+":owner-b",JSON.stringify(["p0"])]]);\nexport default {getItem:async(key:string)=>data.get(key)??null,setItem:async(key:string,value:string)=>{data.set(key,value)},removeItem:async(key:string)=>{data.delete(key)}};',
  "entry.tsx":
    'import React,{useLayoutEffect,useState} from "react";\nimport {create,act} from "react-test-renderer";\nimport assert from "node:assert/strict";\nimport {FavoritesProvider,useFavorites} from "./favorites-context";\nimport FavoritesScreen from "./favorites-route";\nimport {calls,releaseStale} from "./ui";\n(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;\nlet api:any, changeSession:(id:string|null)=>void;\nfunction Observer(){const [owner,setOwner]=useState<string|null>("owner-a");changeSession=setOwner;const f=useFavorites();api=f;useLayoutEffect(()=>{if(f.restored) f.setOwner(owner)},[owner,f.restored,f.setOwner]);return <FavoritesScreen/>}\nconst waitFor=async(check:()=>boolean)=>{for(let i=0;i<100;i++){if(check())return;await act(async()=>{await new Promise(r=>setTimeout(r,1))})}throw Error("fixture wait timeout")};\nlet root:any;await act(async()=>{root=create(<FavoritesProvider><Observer/></FavoritesProvider>)});\nconst visible=()=>root.root.findAllByType("product").map((row:any)=>row.props.id);\nawait waitFor(()=>calls.length>0);\nif(process.env.FIXTURE_SCENARIO==="stale"){\n await act(async()=>changeSession("owner-b"));await waitFor(()=>visible().includes("p0"));\n const before=calls.length;assert.equal(before,2);releaseStale();await waitFor(()=>calls.length===101);\n assert.deepEqual(visible(),["p0"]);\n console.log(JSON.stringify({scenario:"stale",calls:calls.length,afterSwitchAdditional:calls.length-before,rowsReturning:calls.reduce((n,x)=>n+x.rows,0),mockBodyBytes:calls.reduce((n,x)=>n+x.bodyBytes,0),visible:visible()},null,2));\n}else{\n await waitFor(()=>visible().includes("p9999"));assert.equal(calls.length,100);assert.deepEqual(visible(),["p9999"]);\n console.log(JSON.stringify({scenario:"tail",calls:calls.length,rowsReturning:calls.reduce((n,x)=>n+x.rows,0),mockBodyBytes:calls.reduce((n,x)=>n+x.bodyBytes,0),visible:visible()},null,2));\n}\nawait act(async()=>root.unmount());\n',
  "ui.tsx":
    'import React from "react";\nconst primitive=(name:string)=>(props:any)=>React.createElement(name,props,props.children);\nexport const View=primitive("div"),Text=primitive("span"),TouchableOpacity=primitive("button"),ActivityIndicator=primitive("spinner");\nexport const StyleSheet={create:(s:any)=>s};\nexport const FlatList=({data,renderItem,ListEmptyComponent,ListFooterComponent}:any)=><list>{data.length?data.map((item:any)=>React.createElement(React.Fragment,{key:item.id},renderItem({item}))):ListEmptyComponent}{ListFooterComponent}</list>;\nexport const ProductCard=({product,onOpen}:any)=><product id={product.id} open={()=>onOpen(product)}/>;\nexport const ProductDetail=({productId}:any)=><sheet productId={productId}/>;\nexport const FollowedStores=()=>null;export const WebFooter=()=>null;export const Icon=()=>null;\nexport const CONTENT_MAX=1240;export const useResponsive=()=>({columns:2,isWideWeb:false});\nconst colors={background:"white",text:"black",icon:"black",tint:"blue",onTint:"white",surfaceMuted:"gray"};\nexport const Colors={light:colors,dark:colors};export const useColorScheme=()=> "light";\nconst region={id:"fixture-region"};export const useRegion=()=>({selectedRegion:region});\nconst router={push:()=>{}};export const useRouter=()=>router;\nexport const useFollows=()=>({follows:[],phase:"idle",signedIn:false});\nexport const buyerPath=(p:string)=>p;\nconst total=10000;\nexport const calls:any[]=[];\nlet release!:()=>void;\nconst delayed=new Promise<void>(resolve=>release=resolve);\nexport function releaseStale(){release()}\nexport const listStoreProducts=async(_client:any,{regionId,offset=0,limit=100}:any)=>{\n const index=calls.length;\n const products=Array.from({length:Math.min(limit,total-offset)},(_,i)=>({id:"p"+(offset+i),variants:[],metadata:{}}));\n calls.push({offset,limit,regionId,rows:products.length,bodyBytes:JSON.stringify({products,count:total}).length});\n if(process.env.FIXTURE_SCENARIO==="stale"&&index===0)await delayed;\n return {products,count:total};\n};\nexport const sdk={client:{fetch:async()=>({count:0,offers:[]})}};\nexport const storeLabel=()=>null;export const confirmedVariantLabels=()=>[];\n',
  "toast.ts": "const toast={show:()=>{}};export const useToast=()=>toast;",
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
