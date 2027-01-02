/** Manual reproduction of useCartOffers with simulated hooks and HTTP. No React renderer, network or payment. */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const moduleUrl = (source) =>
  "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const reactUrl = moduleUrl(
  'let cursor=0;\nconst hooks=[];\nlet effects=[];\nexport function useState(initial) {const i=cursor++;if(!(i in hooks))hooks[i]=initial;return [hooks[i],v=>hooks[i]=typeof v==="function"?v(hooks[i]):v];}\nexport function useRef(value){const i=cursor++;if(!(i in hooks))hooks[i]={current:value};return hooks[i];}\nconst same=(a,b)=>!!a&&a.length===b.length&&a.every((v,i)=>Object.is(v,b[i]));\nexport function useCallback(fn,deps){const i=cursor++;if(!same(hooks[i]?.deps,deps))hooks[i]={deps,fn};return hooks[i].fn;}\nexport function useEffect(fn,deps){const i=cursor++;if(same(hooks[i]?.deps,deps))return;hooks[i]={deps};effects.push(fn);}\nexport function render(fn){cursor=0;const result=fn();const pending=effects;effects=[];for(const effect of pending)effect();return result;}\n',
);
const apiUrl = moduleUrl(
  "export const requests=[];\nexport function listOffersById(_client,ids,region){return new Promise((resolve,reject)=>requests.push({ids,region,resolve,reject}));}\n",
);
const configUrl = moduleUrl("export const sdk={client:{}};");
const lineUrl = moduleUrl(
  'export const lineOfferId=(item)=>typeof item.metadata?.offer_id==="string"?item.metadata.offer_id:null;',
);
registerHooks({
  resolve(specifier, context, next) {
    const mock = {
      react: reactUrl,
      "@agestyles/api-client/store": apiUrl,
      "../config": configUrl,
      "../lib/line-discount": lineUrl,
    }[specifier];
    if (mock) return next(mock, context);
    if (specifier === "../lib/cart-offer-read") return next(specifier + ".ts", context);
    return next(specifier, context);
  },
});
const hookUrl = process.argv[2]
  ? pathToFileURL(resolve(process.argv[2]))
  : new URL("../../../packages/buyer-experience/src/hooks/use-cart-offers.ts", import.meta.url);
const { render } = await import(reactUrl);
const { requests } = await import(apiUrl);
const { useCartOffers } = await import(hookUrl.href);
const cart = (q, region = "r", customer = "c", offerId = "o1") => ({
  id: "cart1",
  region_id: region,
  customer_id: customer,
  items: [{ id: "line", quantity: q, metadata: { offer_id: offerId } }],
});
const offer = (n, id = "o1") =>
  new Map([[id, { seller_id: "s", inventory_quantity: n, in_stock: n > 0 }]]);
const flush = () => new Promise((r) => setImmediate(r));
const show = (c) => render(() => useCartOffers(c));
const oldCart = cart(1),
  newCart = cart(2);
show(oldCart);
show(newCart);
assert.equal(requests.length, 2);
requests[1].resolve(offer(1));
await flush();
assert.equal(show(newCart).offers.get("o1").inventory_quantity, 1);
requests[0].resolve(offer(10));
await flush();
assert.equal(show(newCart).offers.get("o1").inventory_quantity, 1);
const first = show(newCart).check();
const newest = show(newCart).check();
requests[3].resolve(offer(0));
assert.equal((await newest).get("o1").inventory_quantity, 0);
requests[2].resolve(offer(9));
assert.equal(
  (await first).get("o1").inventory_quantity,
  9,
  "check still returns the requested read",
);
assert.equal(show(newCart).offers.get("o1").inventory_quantity, 0);
const stale = show(newCart).check(),
  failed = show(newCart).check();
requests[5].reject(Error("fake offline"));
assert.equal(await failed, null);
requests[4].resolve(offer(7));
await stale;
assert.equal(
  show(newCart).offers.get("o1").inventory_quantity,
  0,
  "late response cannot replace previous confirmation",
);
const regionRead = show(newCart).check();
const different = cart(2, "region-b", "customer-b", "o2");
assert.equal(show(different).offers, null);
requests[6].resolve(offer(15));
await regionRead;
assert.equal(show(different).offers, null);
assert.deepEqual(requests[7].ids, ["o2"]);
requests[7].resolve(offer(2, "o2"));
await flush();
assert.equal(show(different).offers.get("o2").inventory_quantity, 2);
const stillOld = show(different).check();
show(null);
assert.equal(show(null).offers, null);
assert.equal(show(different).offers, null);
requests[8].resolve(offer(17, "o2"));
await stillOld;
assert.equal(show(different).offers, null);
requests[9].resolve(offer(1, "o2"));
await flush();
assert.equal(show(different).offers.get("o2").inventory_quantity, 1);
console.log(
  JSON.stringify({
    cases: 5,
    requests: requests.length,
    staleOverwrite: false,
    submitReturnPreserved: true,
    emptyReopenClears: true,
    errorRetainsLastConfirmed: true,
  }),
);
