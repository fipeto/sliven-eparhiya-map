// Builds WGS84 GeoJSON + data.js for the Sliven-eparchy map.
// Authoritative objects come from the final xlsx (names/addresses); coordinates
// are geocoded by joining settlement/address to the point shapefiles.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const XLSX = require("xlsx");
import * as shapefile from "shapefile";
import proj4 from "proj4";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const DANNI = "D:/Projects/2026_HistoryMap/Данни";
const OLD = "D:/Projects/2026_HistoryMap/Exported Files/Exported Files";
const OUT = "D:/Projects/2026_HistoryMap/webapp/data";

const UTM34N = "+proj=utm +zone=34 +datum=WGS84 +units=m +no_defs";
const WEBMERC = "+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +no_defs";
const WGS84 = "+proj=longlat +datum=WGS84 +no_defs";
const BB = { xmin: 25.7, xmax: 28.3, ymin: 41.4, ymax: 43.2 }; // eparchy bbox + margin (disambiguates same-named villages)
const inBB = ([x, y]) => x >= BB.xmin && x <= BB.xmax && y >= BB.ymin && y <= BB.ymax;
const finite = (c) => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]);
const norm = (s) => (s || "").toString().toLowerCase().replace(/^(гр|с|град|село)\.?\s+/, "").replace(/\./g, "").replace(/[\s"„“”\-]+/g, " ").trim();

function reproj(coords, from) {
  if (typeof coords[0] === "number") return proj4(from, WGS84, coords);
  return coords.map((c) => reproj(c, from));
}
// point-in-polygon (ray casting) over MultiPolygon + holes
function inRing(pt, ring){const[x,y]=pt;let o=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const xi=ring[i][0],yi=ring[i][1],xj=ring[j][0],yj=ring[j][1];if(((yi>y)!==(yj>y))&&(x<((xj-xi)*(y-yi))/(yj-yi)+xi))o=!o;}return o;}
function pointInGeom(pt, geom){const parts=geom.type==="MultiPolygon"?geom.coordinates:[geom.coordinates];for(const poly of parts){if(inRing(pt,poly[0])){let h=false;for(let k=1;k<poly.length;k++)if(inRing(pt,poly[k])){h=true;break;}if(!h)return true;}}return false;}
async function readPolys(path, name, from, filter) {
  const src = await shapefile.open(join(path, name + ".shp"), join(path, name + ".dbf"), { encoding: "utf-8" });
  const features = []; let r;
  while (!(r = await src.read()).done) {
    const f = r.value;
    if (filter && !filter(f.properties)) continue;
    if (f.geometry && f.geometry.coordinates) f.geometry.coordinates = reproj(f.geometry.coordinates, from);
    features.push({ type: "Feature", properties: {}, geometry: f.geometry });
  }
  return { type: "FeatureCollection", features };
}

// ---------- boundaries ----------
const eparhiya = await readPolys(DANNI, "Sliven_Eparhiya_boundaries", UTM34N);
const okolii = await readPolys(DANNI, "BGR_Okolii_13112024", UTM34N, (p) => (p.Eparhiya || "").trim() === "Сливен");

// ---------- geocoding lookups ----------
async function pointLookup(path, name, from, keyFns, gate = inBB) {
  const src = await shapefile.open(join(path, name + ".shp"), join(path, name + ".dbf"), { encoding: "utf-8" });
  const maps = keyFns.map(() => new Map()); let r;
  while (!(r = await src.read()).done) {
    const g = r.value.geometry; if (!g || g.type !== "Point") continue;
    const c = from === WGS84 ? g.coordinates : proj4(from, WGS84, g.coordinates);
    if (!finite(c) || !gate(c)) continue;
    keyFns.forEach((kf, i) => { const k = kf(r.value.properties); if (k && !maps[i].has(k)) maps[i].set(k, c); });
  }
  return maps;
}
const [esAddr, esSelo] = await pointLookup(OLD, "BG_Eparhii_Settlements", WEBMERC,
  [(p) => (p.FIELD_NAME || "").trim() === "Сливенска епархия" ? norm(p.FIELD_NA_5) : "",
   (p) => (p.FIELD_NAME || "").trim() === "Сливенска епархия" ? norm(p.FIELD_NA_2) : ""]);
// national fallbacks: accept only candidates INSIDE the eparchy polygon (rejects same-named villages elsewhere)
const inEp = (c) => pointInGeom(c, eparhiya.features[0].geometry);
const [mSelo] = await pointLookup(OLD, "Merged_Settlements", WGS84, [(p) => norm(p.name || p.FIELD_NA_2)], inEp);
const [gSelo] = await pointLookup(OLD, "BGR_Sela", WEBMERC, [(p) => norm(p.FIELD_NA_2 || p.name)], inEp);
const [grSelo] = await pointLookup(OLD, "BGR_Gradove", WEBMERC, [(p) => norm(p.FIELD_NA_2 || p.name)], inEp);

// manual coords for the 2 settlements absent from every point layer (lon,lat)
const OVERRIDE = { "св влас": [27.7558, 42.7117], "бакаджика": [26.667, 42.468] };

function geocode(addr, selo) {
  const a = norm(addr), s = norm(selo);
  if (esAddr.has(a)) return [esAddr.get(a), "address"];
  if (esSelo.has(s)) return [esSelo.get(s), "settlement"];
  if (mSelo.has(s)) return [mSelo.get(s), "settlement"];
  if (gSelo.has(s)) return [gSelo.get(s), "settlement"];
  if (grSelo.has(s)) return [grSelo.get(s), "settlement"];
  if (OVERRIDE[s]) return [OVERRIDE[s], "manual"];
  return [null, "miss"];
}

// ---------- objects from xlsx ----------
const wb = XLSX.readFile(DANNI + "/Храмове и манастири в Сливенска епархия.xlsx");
const xrows = XLSX.utils.sheet_to_json(wb.Sheets["Всички храмове"], { defval: "" })
  .filter((r) => (r["ИМЕ НА ХРАМА, ПАРАКЛИСА И МАНАСТИРА"] || "").trim());

const stat = { address: 0, settlement: 0, manual: 0, miss: 0 };
const features = [];
const missed = [];
for (const r of xrows) {
  const name = (r["ИМЕ НА ХРАМА, ПАРАКЛИСА И МАНАСТИРА"] || "").trim();
  const [coord, method] = geocode(r["ПОЩЕНСКИ КОД И АДРЕС"], r["НАСЕЛЕНО МЯСТО"]);
  stat[method]++;
  if (!coord) { missed.push((r["НАСЕЛЕНО МЯСТО"] || "") + " — " + name); continue; }
  features.push({
    type: "Feature",
    geometry: { type: "Point", coordinates: coord },
    properties: {
      name,
      selo: (r["НАСЕЛЕНО МЯСТО"] || "").trim(),
      okolia: (r["ДУХОВНА ОКОЛИЯ"] || "").trim(),
      eparhiya: (r["ЕПАРХИЯ"] || "").trim(),
      adres: (r["ПОЩЕНСКИ КОД И АДРЕС"] || "").trim(),
      type: /манастир/i.test(name) ? "манастир" : "храм",
    },
  });
}
const objects = { type: "FeatureCollection", features };

// ---------- deanery label anchors (geometric centre of each zone) ----------
// Zones aren't stored as polygons (okolii are open divider lines). Reconstruct
// each deanery's area from temple membership: sample a grid inside the eparchy,
// assign every cell to the okolia of its nearest temple, then take the area
// centroid (mean of the uniform grid cells) of each deanery's zone.
function okoliaLabels() {
  const epGeom = eparhiya.features[0].geometry;
  const [minx, miny, maxx, maxy] = bbox(eparhiya);
  const STEP = 0.006; // ~0.6 km grid
  const seeds = features.filter((f) => f.properties.okolia)
    .map((f) => ({ x: f.geometry.coordinates[0], y: f.geometry.coordinates[1], o: f.properties.okolia }));
  const acc = {}; // okolia -> {sx,sy,n}
  for (let y = miny; y <= maxy; y += STEP) {
    for (let x = minx; x <= maxx; x += STEP) {
      if (!pointInGeom([x, y], epGeom)) continue;
      let best = null, bd = Infinity;
      for (const s of seeds) { const dx = s.x - x, dy = s.y - y, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = s.o; } }
      (acc[best] = acc[best] || { sx: 0, sy: 0, n: 0 }); acc[best].sx += x; acc[best].sy += y; acc[best].n++;
    }
  }
  return {
    type: "FeatureCollection",
    features: Object.entries(acc).map(([name, a]) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [a.sx / a.n, a.sy / a.n] },
      properties: { name, cells: a.n },
    })),
  };
}

// bbox helper
function bbox(fc){let a=180,b=90,c=-180,d=-90;const w=cc=>{if(typeof cc[0]==="number"){a=Math.min(a,cc[0]);c=Math.max(c,cc[0]);b=Math.min(b,cc[1]);d=Math.max(d,cc[1]);}else cc.forEach(w);};fc.features.forEach(f=>f.geometry&&w(f.geometry.coordinates));return [a,b,c,d];}

const okoliaLbl = okoliaLabels();

writeFileSync(join(OUT, "eparhiya.geojson"), JSON.stringify(eparhiya));
writeFileSync(join(OUT, "okolii.geojson"), JSON.stringify(okolii));
writeFileSync(join(OUT, "objects.geojson"), JSON.stringify(objects));
writeFileSync(join(OUT, "okolia_labels.geojson"), JSON.stringify(okoliaLbl));
writeFileSync("D:/Projects/2026_HistoryMap/webapp/data.js",
  "window.EPARHIYA=" + JSON.stringify(eparhiya) + ";\n" +
  "window.OKOLII=" + JSON.stringify(okolii) + ";\n" +
  "window.OBJECTS=" + JSON.stringify(objects) + ";\n" +
  "window.OKOLIA_LABELS=" + JSON.stringify(okoliaLbl) + ";\n");

console.log("okolia labels:", okoliaLbl.features.map(f=>f.properties.name+"("+f.properties.cells+")").join(", "));
const monCount = features.filter((f) => f.properties.type === "манастир").length;
console.log("eparhiya parts:", eparhiya.features.length, "bbox:", bbox(eparhiya).map(n=>n.toFixed(3)).join(","));
console.log("okolii polygons:", okolii.features.length);
console.log("objects:", features.length, "of", xrows.length, "| geocode:", JSON.stringify(stat));
console.log("  монастири:", monCount, "| храмове/параклиси:", features.length - monCount);
console.log("objects bbox:", bbox(objects).map(n=>n.toFixed(3)).join(","));
const outside = features.filter(f=>!pointInGeom(f.geometry.coordinates, eparhiya.features[0].geometry));
console.log("objects OUTSIDE eparchy polygon:", outside.length, outside.length?("-> "+outside.map(f=>f.properties.selo).join(", ")):"");
if (missed.length) console.log("MISSED:", missed.join(" | "));
