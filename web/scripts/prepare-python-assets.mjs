import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(scriptDir, "..");
const repoRoot = resolve(webRoot, "..");
const publicRuntimeDir = join(webRoot, "public", "runtime");
const pyodideDir = join(publicRuntimeDir, "pyodide");
const wheelDir = join(publicRuntimeDir, "wheels");
const pyodideSourceDir = join(webRoot, "node_modules", "pyodide");
const pyodidePackage = JSON.parse(readFileSync(join(pyodideSourceDir, "package.json"), "utf8"));
const pyodideLock = JSON.parse(readFileSync(join(pyodideSourceDir, "pyodide-lock.json"), "utf8"));

const pyodideFiles = [
  "pyodide.asm.js",
  "pyodide.asm.wasm",
  "pyodide-lock.json",
  "pyodide.mjs",
  "pyodide.mjs.map",
  "python_stdlib.zip",
];

function runOrThrow(command, args, cwd) {
  const result = spawnSync(command, args, {
    cwd,
    stdio: "inherit",
  });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed with exit code ${result.status ?? "unknown"}`);
  }
}

async function downloadFile(url, destination) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Unable to download ${url}`);
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  writeFileSync(destination, bytes);
}

rmSync(publicRuntimeDir, { force: true, recursive: true });
mkdirSync(pyodideDir, { recursive: true });
mkdirSync(wheelDir, { recursive: true });

for (const filename of pyodideFiles) {
  cpSync(join(pyodideSourceDir, filename), join(pyodideDir, filename));
}

const micropipWheel = pyodideLock.packages.micropip.file_name;
const micropipUrl = `https://cdn.jsdelivr.net/pyodide/v${pyodidePackage.version}/full/${micropipWheel}`;
await downloadFile(micropipUrl, join(pyodideDir, micropipWheel));

runOrThrow(
  "python",
  ["-m", "pip", "wheel", "--no-deps", "--wheel-dir", wheelDir, repoRoot],
  repoRoot,
);
runOrThrow(
  "python",
  ["-m", "pip", "wheel", "--no-deps", "--wheel-dir", wheelDir, "pyembroidery==1.5.1"],
  repoRoot,
);

const wheelFiles = readdirSync(wheelDir).filter((filename) => filename.endsWith(".whl"));
const manifest = {
  builtAt: new Date().toISOString(),
  micropipWheel,
  packageWheel: wheelFiles.find((filename) => filename.startsWith("basting_stitch-")),
  dependencyWheels: wheelFiles.filter((filename) => filename.startsWith("pyembroidery-")),
};

if (!manifest.packageWheel || manifest.dependencyWheels.length === 0) {
  throw new Error("Expected basting-stitch and pyembroidery wheels to be present.");
}

writeFileSync(join(wheelDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
