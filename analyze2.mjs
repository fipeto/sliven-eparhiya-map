import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const XLSX = require("xlsx");
import * as shapefile from "shapefile";
import proj4 from "proj4";

const DANNI = "D:/Projects/2026_HistoryMap/Данни";
const OLD = "D:/Projects/2026_HistoryMap/Exported Files/Exported Files";
const WEBMERC = "+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +no_defs";
const WGS84 = "+proj=longlat +datum=WGS84 +no_defs";
const BB = {xmin:25.7,xmax:28.3,ymin:41.4,ymax:43.2}; // eparchy bbox + margin
const inBB = ([x,y]) => x>=BB.xmin&&x<=BB.xmax&&y>=BB.ymin&&y<=BB.ymax;
const norm = s => (s||"").toString().toLowerCase().replace(/^(гр|с|град|село)\.?\s+/,"").replace(/[\s"„“”\-]+/g," ").trim();

const wb = XLSX.readFile(DANNI + "/Храмове и манастири в Сливенска епархия.xlsx");
const rows = XLSX.utils.sheet_to_json(wb.Sheets["Всички храмове"], { defval: "" }).filter(r=>(r["ИМЕ НА ХРАМА, ПАРАКЛИСА И МАНАСТИРА"]||"").trim());

// BG_Eparhii_Settlements lookups
const sES = await shapefile.open(OLD+"/BG_Eparhii_Settlements.shp", OLD+"/BG_Eparhii_Settlements.dbf",{encoding:"utf-8"});
const byAddr=new Map(), bySelo=new Map(); let r;
while(!(r=await sES.read()).done){const p=r.value.properties; if((p.FIELD_NAME||"").trim()!=="Сливенска епархия")continue;
  const c=proj4(WEBMERC,WGS84,r.value.geometry.coordinates); if(!inBB(c))continue;
  const a=norm(p.FIELD_NA_5),s=norm(p.FIELD_NA_2); if(a&&!byAddr.has(a))byAddr.set(a,c); if(s&&!bySelo.has(s))bySelo.set(s,c);}

// Merged_Settlements (WGS84) national name->coord, within bbox
const mSelo=new Map(); const sM=await shapefile.open(OLD+"/Merged_Settlements.shp",OLD+"/Merged_Settlements.dbf",{encoding:"utf-8"});
while(!(r=await sM.read()).done){const p=r.value.properties; const c=r.value.geometry&&r.value.geometry.coordinates; if(!c||!inBB(c))continue;
  const s=norm(p.name||p.FIELD_NA_2); if(s&&!mSelo.has(s))mSelo.set(s,c);}

// BGR_Sela + BGR_Gradove (WebMerc)
const gSelo=new Map();
for(const f of ["BGR_Sela","BGR_Gradove"]){const s2=await shapefile.open(OLD+`/${f}.shp`,OLD+`/${f}.dbf`,{encoding:"utf-8"});
  while(!(r=await s2.read()).done){const p=r.value.properties; const c=proj4(WEBMERC,WGS84,r.value.geometry.coordinates); if(!inBB(c))continue;
    const s=norm(p.FIELD_NA_2||p.name); if(s&&!gSelo.has(s))gSelo.set(s,c);}}

console.log("lookups: addr",byAddr.size,"selo(ES)",bySelo.size,"Merged",mSelo.size,"Gradove/Sela",gSelo.size);

let hA=0,hS=0,hM=0,hG=0,miss=0; const missed=[];
for(const row of rows){const a=norm(row["ПОЩЕНСКИ КОД И АДРЕС"]),s=norm(row["НАСЕЛЕНО МЯСТО"]);
  if(byAddr.has(a))hA++; else if(bySelo.has(s))hS++; else if(mSelo.has(s))hM++; else if(gSelo.has(s))hG++;
  else {miss++; missed.push(row["НАСЕЛЕНО МЯСТО"]+" / "+row["ОБЩИНА"]);}}
console.log(`cascade: addr=${hA} seloES=${hS} Merged=${hM} Grad/Sela=${hG} MISS=${miss} / ${rows.length}`);
console.log("still missed:", missed.join(" | "));
