import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const XLSX = require("xlsx");
import * as shapefile from "shapefile";

const DANNI = "D:/Projects/2026_HistoryMap/Данни";
const OLD = "D:/Projects/2026_HistoryMap/Exported Files/Exported Files";

// ---- xlsx main sheet ----
const wb = XLSX.readFile(DANNI + "/Храмове и манастири в Сливенска епархия.xlsx");
const rows = XLSX.utils.sheet_to_json(wb.Sheets["Всички храмове"], { defval: "" })
  .filter(r => (r["ИМЕ НА ХРАМА, ПАРАКЛИСА И МАНАСТИРА"] || "").trim());
console.log("xlsx temple rows (non-empty name):", rows.length);

// type breakdown by name
const typ = { манастир:0, параклис:0, катедрал:0, храм:0, друго:0 };
for (const r of rows) {
  const n = (r["ИМЕ НА ХРАМА, ПАРАКЛИСА И МАНАСТИРА"]||"").toLowerCase();
  if (n.includes("манастир")) typ.манастир++;
  else if (n.includes("параклис")) typ.параклис++;
  else if (n.includes("катедрал")) typ.катедрал++;
  else if (n.includes("храм")) typ.храм++;
  else typ.друго++;
}
console.log("by name type:", JSON.stringify(typ));

// distinct okolii
const okolii = [...new Set(rows.map(r => (r["ДУХОВНА ОКОЛИЯ"]||"").trim()))];
console.log("okolii in xlsx:", JSON.stringify(okolii));

// ---- settlement points from BG_Eparhii_Settlements (Web Mercator) ----
const norm = s => (s||"").toString().toLowerCase()
  .replace(/^(гр|с|град|село)\.?\s+/,"").replace(/[\s"„“”\-]+/g," ").trim();
const srcSet = await shapefile.open(OLD+"/BG_Eparhii_Settlements.shp", OLD+"/BG_Eparhii_Settlements.dbf", {encoding:"utf-8"});
const byAddr = new Map(), bySelo = new Map();
let r2, nset=0;
while(!(r2=await srcSet.read()).done){
  const p=r2.value.properties;
  if((p.FIELD_NAME||"").trim()!=="Сливенска епархия") continue;
  nset++;
  const addr = norm(p.FIELD_NA_5);
  const selo = norm(p.FIELD_NA_2);
  if(addr && !byAddr.has(addr)) byAddr.set(addr, r2.value.geometry);
  if(selo && !bySelo.has(selo)) bySelo.set(selo, r2.value.geometry);
}
console.log("BG_Eparhii_Settlements Sliven points:", nset, "| distinct addr:", byAddr.size, "| distinct selo:", bySelo.size);

// ---- join coverage ----
let hitAddr=0, hitSelo=0, miss=0; const missSelos=new Set();
for(const r of rows){
  const a = norm(r["ПОЩЕНСКИ КОД И АДРЕС"]);
  const s = norm(r["НАСЕЛЕНО МЯСТО"]);
  if(byAddr.has(a)) hitAddr++;
  else if(bySelo.has(s)) hitSelo++;
  else { miss++; missSelos.add(r["НАСЕЛЕНО МЯСТО"]); }
}
console.log(`\nJOIN: exact-address=${hitAddr}, settlement-fallback=${hitSelo}, MISSED=${miss} / ${rows.length}`);
console.log("missed settlements (sample):", [...missSelos].slice(0,30).join(" | "));

// ---- okolii shapefile fields ----
const so = await shapefile.open(DANNI+"/BGR_Okolii_13112024.shp", DANNI+"/BGR_Okolii_13112024.dbf",{encoding:"utf-8"});
let ro=await so.read(); let cnt=0; const props=[];
while(!ro.done){ cnt++; if(cnt<=13) props.push(ro.value.properties); ro=await so.read(); }
console.log("\nBGR_Okolii features:", cnt);
console.log("okolii attrs sample:", JSON.stringify(props.slice(0,13)));
