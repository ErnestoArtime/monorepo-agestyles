/** Centre of La Habana, where every store and delivery of this stage is. */
export const HAVANA = { lat: 23.1136, lng: -82.3666 };

export type MapPoint = { lat: number; lng: number };

/**
 * Self-contained page (Leaflet + OpenStreetMap) shown inside an iframe on the web and a WebView
 * on the phone. Tap the map or drag the pin to choose a point; the search box suggests addresses
 * in La Habana while typing (Photon, made for search-as-you-type) and lists the matches when
 * searching (Nominatim, whose policy does not allow autocomplete). The chosen point leaves through `postMessage` (`{ type: "agestyles-map", lat, lng }`).
 * The host can move the pin with `{ type: "agestyles-map-set", lat, lng }`.
 */
export function mapHtml(initial: MapPoint | null, dark: boolean, showSearch = true): string {
  const start = initial ?? HAVANA;
  const bg = dark ? "#1b1d21" : "#ffffff";
  const fg = dark ? "#f2f2f2" : "#1a1a1a";
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>
html,body,#map{height:100%;margin:0;background:${bg};font-family:system-ui,sans-serif}
#bar{position:absolute;z-index:1000;top:8px;left:8px;right:8px;display:flex;gap:6px}
#bar[hidden]{display:none}
#q{flex:1;min-width:0;padding:10px 12px;border:1px solid #8885;border-radius:10px;font-size:15px;background:${bg};color:${fg}}
#go{padding:10px 14px;border:0;border-radius:10px;font-size:15px;font-weight:600;background:#1f6f43;color:#fff}
#list{position:absolute;z-index:1001;top:54px;left:8px;right:8px;margin:0;padding:4px;list-style:none;border-radius:10px;background:${bg};color:${fg};box-shadow:0 6px 18px #0005;max-height:220px;overflow:auto}
#list:empty{display:none}
#list li{padding:9px 10px;border-radius:8px;font-size:14px;line-height:1.3;cursor:pointer}
#list li small{display:block;opacity:.7;font-size:12px}
#list li:hover,#list li[aria-selected=true]{background:#1f6f4333}
#msg{position:absolute;z-index:1000;bottom:22px;left:50%;transform:translateX(-50%);width:max-content;max-width:80%;padding:7px 12px;border-radius:10px;text-align:center;font-size:13px;color:${fg};background:${bg};box-shadow:0 2px 8px #0004}
#msg:empty,#center[hidden],#aim[hidden]{display:none}
#msg,#aim{pointer-events:none}
#center,#aim{position:absolute;z-index:999;left:50%;transform:translateX(-50%)}
#center{bottom:22px;border:0;border-radius:12px;padding:12px;background:${bg};color:${fg};font-weight:600;box-shadow:0 2px 8px #0004}
#aim{top:50%;transform:translate(-50%,-50%);width:12px;height:12px;border:3px solid #185994;border-radius:50%;box-shadow:0 0 0 2px white}
.leaflet-marker-icon.delivery-pin{background:transparent;touch-action:none;cursor:grab}
.delivery-pin svg{display:block;margin:4px auto;pointer-events:none;filter:drop-shadow(0 2px 2px #0005)}
.delivery-pin:active{cursor:grabbing}
</style></head><body>
<div id="bar" ${showSearch ? "" : "hidden"}><input id="q" placeholder="Buscar una dirección en La Habana" aria-label="Buscar una dirección" autocomplete="off" role="combobox" aria-controls="list" aria-expanded="false"><button id="go">Buscar</button></div>
<ul id="list" role="listbox" aria-label="Direcciones encontradas"></ul>
<div id="map"></div><span id="aim" hidden></span><button id="center" hidden>Colocar pin aquí</button><div id="msg">${initial ? "" : "Toca el mapa para colocar el punto."}</div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
var hasStart=${initial ? "true" : "false"};
var map=L.map("map",{zoomControl:false}).setView([${start.lat},${start.lng}],${initial ? 17 : 12});
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"© OpenStreetMap"}).addTo(map);
L.control.zoom({position:"bottomleft"}).addTo(map);
var marker=null,centerButton=document.getElementById("center"),aim=document.getElementById("aim");
var pin=L.divIcon({className:"delivery-pin",iconSize:[58,58],iconAnchor:[29,48],html:'<svg width="36" height="44" viewBox="0 0 36 44"><path fill="#1969ad" stroke="white" stroke-width="2" d="M18 42C16 39 2 26 2 17a16 16 0 1 1 32 0C34 26 20 39 18 42Z"/><circle cx="18" cy="17" r="6" fill="white"/></svg>'});
function aiming(on){centerButton.hidden=aim.hidden=!on;if(on)document.getElementById("msg").textContent=""}
map.on("dragstart",function(){aiming(true)});
centerButton.onclick=function(){var p=map.getCenter();put(p.lat,p.lng,true)};
function send(p){var m=JSON.stringify({type:"agestyles-map",lat:p.lat,lng:p.lng});
 if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(m);else parent.postMessage(JSON.parse(m),"*");}
function put(lat,lng,notify){
 aiming(false);
 if(!marker){marker=L.marker([lat,lng],{icon:pin,draggable:true,autoPan:true,title:"Arrastra el pin para ajustar la entrega"}).addTo(map);marker.on("dragstart",function(){aiming(false)});marker.on("dragend",function(){send(marker.getLatLng())});}
 else marker.setLatLng([lat,lng]);
 document.getElementById("msg").textContent="";
 if(notify)send({lat:lat,lng:lng});}
if(hasStart)put(${start.lat},${start.lng},false);
map.on("click",function(e){put(e.latlng.lat,e.latlng.lng,true)});
var BOX="-82.65,22.9,-82.0,23.25",list=document.getElementById("list"),q=document.getElementById("q"),msg=document.getElementById("msg"),timer=0,items=[],active=-1,seq=0;
function esc(t){return String(t||"").replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})}
function show(found){items=found;active=-1;q.setAttribute("aria-expanded",found.length?"true":"false");
 list.innerHTML=found.map(function(it,i){return '<li role="option" id="o'+i+'" data-i="'+i+'">'+esc(it.title)+(it.detail?'<small>'+esc(it.detail)+'</small>':'')+'</li>'}).join("")}
function pick(i){var it=items[i];if(!it)return;show([]);q.value=it.title;map.setView([it.lat,it.lng],17);put(it.lat,it.lng,true);msg.textContent="Ajusta el punto si hace falta."}
list.addEventListener("mousedown",function(e){var li=e.target.closest("li");if(li){e.preventDefault();pick(+li.getAttribute("data-i"))}});
function photon(t){var n=++seq;
 fetch("https://photon.komoot.io/api/?limit=6&lang=default&bbox="+BOX+"&q="+encodeURIComponent(t)).then(function(r){return r.json()}).then(function(d){
  if(n!==seq)return;show((d.features||[]).map(function(f){var p=f.properties||{},c=f.geometry.coordinates;
   var title=p.name||[p.street,p.housenumber].filter(Boolean).join(" ");
   return{title:title,detail:[p.name&&p.street?p.street:"",p.district||p.locality,p.city].filter(Boolean).join(", "),lat:c[1],lng:c[0]}}).filter(function(x){return x.title}))}).catch(function(){})}
function search(){var t=q.value.trim();if(!t)return;clearTimeout(timer);seq++;msg.textContent="Buscando…";
 fetch("https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=cu&bounded=1&viewbox=-82.65,23.25,-82.0,22.9&q="+encodeURIComponent(t),{headers:{"Accept-Language":"es"}})
 .then(function(r){return r.json()}).then(function(found){
  if(!found.length){show([]);msg.textContent="No se encontró esa dirección. Toca el mapa para colocar el punto.";return}
  var opts=found.map(function(f){var parts=f.display_name.split(", ");return{title:parts.slice(0,2).join(", "),detail:parts.slice(2,4).join(", "),lat:parseFloat(f.lat),lng:parseFloat(f.lon)}});
  if(opts.length===1){items=opts;pick(0)}else{show(opts);msg.textContent="Elige una de las direcciones."}})
 .catch(function(){msg.textContent="No se pudo buscar. Toca el mapa para colocar el punto."});}
q.addEventListener("input",function(){clearTimeout(timer);var t=q.value.trim();if(t.length<3){show([]);return}timer=setTimeout(function(){photon(t)},350)});
q.addEventListener("keydown",function(e){
 if(e.key==="ArrowDown"||e.key==="ArrowUp"){if(!items.length)return;e.preventDefault();active=(active+(e.key==="ArrowDown"?1:-1)+items.length)%items.length;
  [].forEach.call(list.children,function(li,i){li.setAttribute("aria-selected",i===active?"true":"false")});q.setAttribute("aria-activedescendant","o"+active)}
 else if(e.key==="Enter"){e.preventDefault();if(active>=0)pick(active);else search()}
 else if(e.key==="Escape")show([])});
q.addEventListener("blur",function(){setTimeout(function(){show([])},150)});
document.getElementById("go").onclick=search;
function onSet(ev){var d=ev.data;if(typeof d==="string"){try{d=JSON.parse(d)}catch(e){return}}
 if(d&&d.type==="agestyles-map-set"){if(!Number.isFinite(d.lat)||!Number.isFinite(d.lng)){if(marker){marker.remove();marker=null;}aiming(false);return;}if(marker&&marker.getLatLng().equals([d.lat,d.lng]))return;map.setView([d.lat,d.lng],17);put(d.lat,d.lng,false)}}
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
