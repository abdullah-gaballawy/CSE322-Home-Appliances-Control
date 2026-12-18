import { readFile, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const normalizeLines = text => text.replaceAll("\r\n", "\n");
const read = async path => normalizeLines(await readFile(new URL(path, root), "utf8"));
const entrypoint = new URL("index.html", root);
const features = ["room", "firmware", "faults", "presenter"];
const manifest = JSON.parse(await read("src/features.json"));
const enabled = new Set(manifest.enabled);
const original = await read("index.html");
let html = original;

for (const name of enabled) {
  if (!features.includes(name)) throw new Error("Unknown feature " + name);
}

function delimit(name, start, end, value) {
  const first = html.indexOf(start);
  const last = html.indexOf(end, first + start.length);
  if (first < 0 || last < 0 || html.indexOf(start, first + start.length) >= 0) {
    throw new Error("Expected one complete " + name + " slot in index.html");
  }
  html = html.slice(0, first + start.length) + value + html.slice(last);
}

function slot(name, content) {
  delimit(name, `<!-- Phoenix ${name} start -->`, `<!-- Phoenix ${name} end -->`,
    content ? "\n" + content.trim() + "\n" : "");
}

const modules = await Promise.all(features.map(async name => {
  if (!enabled.has(name)) return {name, markup:"", css:"", js:""};
  const [markup, css, js] = await Promise.all(["html", "css", "js"].map(ext => read(`src/${name}.${ext}`)));
  if (/<\/script/i.test(js)) throw new Error(name + " contains an inline-script end tag");
  return {name, markup, css, js};
}));

for (const {name, markup} of modules) slot(name, markup);
const styles = modules.filter(module => module.css).map(module => module.css.trim()).join("\n\n");
const scripts = modules.filter(module => module.js).map(module => module.js.trim()).join("\n\n");
slot("styles", styles ? `<style id="phoenix-styles">\n${styles}\n</style>` : "");
slot("scripts", scripts ? `<script id="phoenix-scripts">\n${scripts}\n</script>` : "");

if (manifest.simulation) {
  const engine = (await read("src/simulation.js")).trim();
  if (!engine.startsWith("window.Sim = ") || /<\/script/i.test(engine)) {
    throw new Error("Expected the standalone Sim engine source");
  }
  slot("engine", `<script>\n${engine}\n</script>`);
}

if (process.argv.includes("--check")) {
  if (html !== original) throw new Error("index.html needs to be rebuilt with npm run build");
  console.log("The offline HTML matches its Phoenix sources.");
} else {
  await writeFile(entrypoint, html);
  console.log(`Built index.html with ${enabled.size} Phoenix feature modules (${Buffer.byteLength(html)} bytes).`);
}
