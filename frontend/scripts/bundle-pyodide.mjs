import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..");
const outPath = path.resolve(__dirname, "..", "public", "pybundle.json");

const files = {};

function collectDir(absDir, relPrefix, ext) {
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    const full = path.join(absDir, entry.name);
    const rel = `${relPrefix}/${entry.name}`;
    if (entry.isDirectory()) {
      if (entry.name === "__pycache__") continue;
      collectDir(full, rel, ext);
    } else if (entry.name.endsWith(ext)) {
      if (rel === "backend/app/main.py") continue; // FastAPI entrypoint not needed in Pyodide
      files[rel] = fs.readFileSync(full, "utf-8");
    }
  }
}

collectDir(path.join(repoRoot, "backend", "app"), "backend/app", ".py");
collectDir(path.join(repoRoot, "data", "sindh_rules"), "data/sindh_rules", ".json");
collectDir(path.join(repoRoot, "data", "jurisdictions"), "data/jurisdictions", ".json");

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify({ files }), "utf-8");
console.log(`Bundled ${Object.keys(files).length} Python & JSON files into ${outPath}`);
