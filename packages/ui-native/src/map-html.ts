/** Centre of La Habana, where every store and delivery of this stage is. */
export const HAVANA = { lat: 23.1136, lng: -82.3666 };

export type MapPoint = { lat: number; lng: number };

/**
 * Self-contained page (Leaflet + OpenStreetMap) shown inside an iframe on the web and a WebView
 * on the phone. Tap the map or drag the pin to choose a point; the search box finds an address in
 * La Habana. The chosen point leaves through `postMessage` (`{ type: "agestyles-map", lat, lng }`).
 * The host can move the pin with `{ type: "agestyles-map-set", lat, lng }`.
 */
export function mapHtml(initial: MapPoint | null, dark: boolean): string {
  const start = initial ?? HAVANA;
  const bg = dark ? "#1b1d21" : "#ffffff";
  const fg = dark ? "#f2f2f2" : "#1a1a1a";
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>
html,body,#map{height:100%;margin:0;background:${bg};font-family:system-ui,sans-serif}
#bar{position:absolute;z-index:1000;top:8px;left:8px;right:8px;display:flex;gap:6px}
#q{flex:1;min-width:0;padding:10px 12px;border:1px solid #8885;border-radius:10px;font-size:15px;background:${bg};color:${fg}}
#go{padding:10px 14px;border:0;border-radius:10px;font-size:15px;font-weight:600;background:#1f6f43;color:#fff}
#msg{position:absolute;z-index:1000;bottom:22px;left:8px;right:8px;text-align:center;font-size:13px;color:${fg};text-shadow:0 0 4px ${bg}}
</style></head><body>
<div id="bar"><input id="q" placeholder="Buscar una dirección en La Habana" aria-label="Buscar una dirección"><button id="go">Buscar</button></div>
<div id="map"></div><div id="msg">Toca el mapa para colocar el punto.</div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
var hasStart=${initial ? "true" : "false"};
var map=L.map("map",{zoomControl:false}).setView([${start.lat},${start.lng}],${initial ? 17 : 12});
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"© OpenStreetMap"}).addTo(map);
L.control.zoom({position:"bottomleft"}).addTo(map);
var marker=null;
function send(p){var m=JSON.stringify({type:"agestyles-map",lat:p.lat,lng:p.lng});
 if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(m);else parent.postMessage(JSON.parse(m),"*");}
function put(lat,lng,notify){
 if(!marker){marker=L.marker([lat,lng],{draggable:true}).addTo(map);marker.on("dragend",function(){send(marker.getLatLng())});}
 else marker.setLatLng([lat,lng]);
 if(notify)send({lat:lat,lng:lng});}
if(hasStart)put(${start.lat},${start.lng},false);
map.on("click",function(e){put(e.latlng.lat,e.latlng.lng,true)});
function search(){var t=document.getElementById("q").value.trim();if(!t)return;
 var msg=document.getElementById("msg");msg.textContent="Buscando…";
 fetch("https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=cu&viewbox=-82.65,23.25,-82.0,22.9&q="+encodeURIComponent(t+", La Habana"),{headers:{"Accept-Language":"es"}})
 .then(function(r){return r.json()}).then(function(list){
  if(!list.length){msg.textContent="No se encontró esa dirección. Toca el mapa para colocar el punto.";return}
  var lat=parseFloat(list[0].lat),lng=parseFloat(list[0].lon);map.setView([lat,lng],17);put(lat,lng,true);msg.textContent="Ajusta el punto si hace falta.";})
 .catch(function(){msg.textContent="No se pudo buscar. Toca el mapa para colocar el punto."});}
document.getElementById("go").onclick=search;
document.getElementById("q").addEventListener("keydown",function(e){if(e.key==="Enter")search()});
function onSet(ev){var d=ev.data;if(typeof d==="string"){try{d=JSON.parse(d)}catch(e){return}}
 if(d&&d.type==="agestyles-map-set"){map.setView([d.lat,d.lng],17);put(d.lat,d.lng,false)}}
window.addEventListener("message",onSet);document.addEventListener("message",onSet);
</script></body></html>`;
}

/** Parses what the page posts; anything else is ignored. */
export function parseMapMessage(data: unknown): MapPoint | null {
  let value = data;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  const record = value as { type?: string; lat?: unknown; lng?: unknown } | null;
  if (
    record?.type === "agestyles-map" &&
    typeof record.lat === "number" &&
    typeof record.lng === "number"
  ) {
    return { lat: record.lat, lng: record.lng };
  }
  return null;
}
