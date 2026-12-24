// 改了程式後執行 node scripts/stamp.mjs，讓手機上的 App 知道有新版
import fs from "node:fs";
import { createHash } from "node:crypto";
const R = f => fs.readFileSync(f, "utf8"), clean = s => s.replace(/(app|engine)\.js\?v=\w+/g, "$1.js").replace(/const VERSION = "\w*"/, 'const VERSION = ""');
const files = ["index.html", "app.js", "engine.js"], src = files.map(f => clean(R(f)));
const v = createHash("sha256").update(src.join("\0")).digest("hex").slice(0, 10);
fs.writeFileSync("index.html", src[0].replace('src="app.js"', `src="app.js?v=${v}"`));
fs.writeFileSync("app.js", src[1].replace('"./engine.js"', `"./engine.js?v=${v}"`).replace('const VERSION = ""', `const VERSION = "${v}"`));
fs.writeFileSync("version.txt", v + "\n");
console.log("版本", v);
