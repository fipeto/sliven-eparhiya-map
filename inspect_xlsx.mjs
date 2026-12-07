import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const XLSX = require("xlsx");
const FILE = "D:/Projects/2026_HistoryMap/Данни/Храмове и манастири в Сливенска епархия.xlsx";
const wb = XLSX.readFile(FILE);
console.log("sheets:", wb.SheetNames);
for (const name of wb.SheetNames) {
  const ws = wb.Sheets[name];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false, defval: "" });
  console.log(`\n===== sheet "${name}" — ${rows.length} rows =====`);
  console.log("HEADER:", JSON.stringify(rows[0]));
  for (let i = 1; i <= 5 && i < rows.length; i++) console.log("row", i, JSON.stringify(rows[i]));
  // object form to see keys
  const objs = XLSX.utils.sheet_to_json(ws, { defval: "" });
  if (objs.length) console.log("KEYS:", JSON.stringify(Object.keys(objs[0])));
}
