import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const modules = {
  expo: "export const requireOptionalNativeModule=()=>globalThis.priceShareMock;",
  "react-native": 'export const Platform={OS:"android"},Share={};',
  "expo-file-system/legacy": `
 export const cacheDirectory="file:///cache/", EncodingType={Base64:"base64"};
 export const files=new Map(), folder={granted:true,directoryUri:"content://fotos"};
 export const writeAsStringAsync=async(path,body)=>files.set(path,body);
 export const deleteAsync=async path=>files.delete(path);
 export const StorageAccessFramework={
  requestDirectoryPermissionsAsync:async()=>folder,
  createFileAsync:async(uri,name)=>uri+"/"+name};`,
  "expo-sharing": `
 export const isAvailableAsync=async()=>true;
 export const shared=[];
 export const shareAsync=async(path,options)=>shared.push({path,options});`,
};
registerHooks({
  resolve: (name, context, next) =>
    Object.hasOwn(modules, name)
      ? { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(modules[name]) }
      : next(name, context),
});
const { photoFileName, savePhotos, sharePhotos } = await import("../lib/price-photos.ts");
const { files, folder } = await import("expo-file-system/legacy");
const { shared } = await import("expo-sharing");
const photo = (name) => ({ name, dataUrl: "data:image/jpeg;base64,/9j/" + name });

test("the phone shares the photo as a JPEG file", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await sharePhotos([photo("01-a.jpg")]);
  const { path, options } = shared.at(-1);
  assert.match(path, /^file:\/\/\/cache\/\d+-01-a\.jpg$/);
  assert.equal(options.mimeType, "image/jpeg");
  assert.equal(files.get(path), "/9j/01-a.jpg");
  t.mock.timers.tick(300000);
  assert.ok(!files.has(path));
});

test("several are saved together after choosing the folder once", async () => {
  assert.equal(await savePhotos([photo("01-a.jpg"), photo("02-b.jpg")]), true);
  assert.equal(files.get("content://fotos/02-b.jpg"), "/9j/02-b.jpg");
  folder.granted = false;
  assert.equal(await savePhotos([photo("03-c.jpg")]), false);
  assert.ok(!files.has("content://fotos/03-c.jpg"));
});

test("file names are plain", () => {
  assert.equal(photoFileName("Zapatillas «Ñandú» / 42", 1), "02-zapatillas-nandu-42.jpg");
  assert.equal(photoFileName("🔥", 0), "01-producto.jpg");
});

test("the new Android binary receives all images and the filtered link in one call", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const calls = [];
  globalThis.priceShareMock = { share: async (names, text) => calls.push({ names, text }) };
  const { sharePhotos } = await import("../lib/price-photos.ts?native");
  delete globalThis.priceShareMock;
  const text = "AgeStyles\nhttps://tienda.example/?talla=L";
  await sharePhotos([photo("a"), photo("b")], text);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].text, text);
  const paths = calls[0].names.map((n) => "file:///cache/" + n);
  assert.deepEqual(
    paths.map((p) => files.get(p)),
    ["/9j/a", "/9j/b"],
  );
  t.mock.timers.tick(300000);
  assert.ok(paths.every((p) => !files.has(p)));
});
