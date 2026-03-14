/// <reference lib="webworker" />

import type { PyodideInterface } from "pyodide";

import type { GeneratedPattern, OutputFormat, WorkerRequest, WorkerResponse } from "./types";

type WheelManifest = {
  micropipWheel: string;
  packageWheel: string;
  dependencyWheels: string[];
};

type RawPythonResult = {
  filename: string;
  width_mm: number;
  height_mm: number;
  stitch_length_mm: number;
  stitch_count: number;
  points: Array<[number, number]>;
  mime_type: string | null;
  file_base64: string;
};

const workerScope = self as DedicatedWorkerGlobalScope;
const runtimeBaseUrl = new URL(`${import.meta.env.BASE_URL}runtime/`, workerScope.location.href).toString();

let pyodidePromise: Promise<PyodideInterface> | null = null;
let loadPyodidePromise: Promise<typeof import("pyodide")["loadPyodide"]> | null = null;

function postMessageToUi(message: WorkerResponse, transfer?: Transferable[]) {
  workerScope.postMessage(message, transfer ?? []);
}

function postStatus(message: string) {
  postMessageToUi({ type: "status", message });
}

function assertWheelManifest(data: unknown): asserts data is WheelManifest {
  if (
    !data ||
    typeof data !== "object" ||
    !("micropipWheel" in data) ||
    !("packageWheel" in data) ||
    !("dependencyWheels" in data) ||
    typeof data.micropipWheel !== "string" ||
    typeof data.packageWheel !== "string" ||
    !Array.isArray(data.dependencyWheels)
  ) {
    throw new Error("The bundled project files are missing or invalid.");
  }
}

function decodeBase64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

async function loadWheelManifest(): Promise<WheelManifest> {
  const response = await fetch(new URL("wheels/manifest.json", runtimeBaseUrl));
  if (!response.ok) {
    throw new Error("Unable to load the bundled project files.");
  }

  const manifest = (await response.json()) as unknown;
  assertWheelManifest(manifest);
  return manifest;
}

async function installPythonPackages(pyodide: PyodideInterface) {
  const manifest = await loadWheelManifest();
  const wheelBaseUrl = new URL("wheels/", runtimeBaseUrl).toString();
  const micropipWheelUrl = new URL(`pyodide/${manifest.micropipWheel}`, runtimeBaseUrl).toString();

  postStatus("Preparing your stitch tools...");
  await pyodide.loadPackage(micropipWheelUrl);
  const micropip = pyodide.pyimport("micropip");

  try {
    const dependencyWheelUrls = manifest.dependencyWheels.map(
      (filename) => `${wheelBaseUrl}${filename}`,
    );
    await micropip.install(dependencyWheelUrls);
    await micropip.install(`${wheelBaseUrl}${manifest.packageWheel}`);
  } finally {
    micropip.destroy();
  }
}

async function ensurePyodide(): Promise<PyodideInterface> {
  if (pyodidePromise) {
    return pyodidePromise;
  }

  pyodidePromise = (async () => {
    postStatus("Getting the workspace ready...");
    if (!loadPyodidePromise) {
      loadPyodidePromise = import(
        /* @vite-ignore */ new URL("pyodide/pyodide.mjs", runtimeBaseUrl).toString()
      ).then((module) => module.loadPyodide);
    }

    const loadPyodide = await loadPyodidePromise;
    const pyodide = await loadPyodide({
      indexURL: new URL("pyodide/", runtimeBaseUrl).toString(),
    });

    await installPythonPackages(pyodide);
    await pyodide.runPythonAsync("import basting_stitch");
    return pyodide;
  })();

  try {
    return await pyodidePromise;
  } catch (error) {
    pyodidePromise = null;
    throw error;
  }
}

async function loadSupportedFormats(pyodide: PyodideInterface): Promise<OutputFormat[]> {
  const formatsProxy = pyodide.runPython(`
from basting_stitch.core import supported_output_formats

[
    {
        "extension": format_info.extension,
        "extensions": list(format_info.extensions),
        "description": format_info.description,
        "mimetype": format_info.mimetype,
        "category": format_info.category,
    }
    for format_info in supported_output_formats()
]
  `);

  try {
    return formatsProxy.toJs({
      dict_converter: Object.fromEntries,
    }) as OutputFormat[];
  } finally {
    formatsProxy.destroy();
  }
}

async function generatePattern(pyodide: PyodideInterface, payload: WorkerRequest & { type: "generate" }) {
  const widthToken = `${payload.payload.width}${payload.payload.unit}`;
  const heightToken = `${payload.payload.height}${payload.payload.unit}`;
  const stitchToken = `${payload.payload.stitchLength}${payload.payload.stitchUnit}`;
  const outputFormat = payload.payload.outputFormat;

  pyodide.globals.set("width_token", widthToken);
  pyodide.globals.set("height_token", heightToken);
  pyodide.globals.set("stitch_token", stitchToken);
  pyodide.globals.set("output_format", outputFormat);

  try {
    const resultProxy = pyodide.runPython(`
import base64
from basting_stitch.core import (
    default_output_path,
    export_pattern_bytes,
    format_dimension_token,
    get_output_format,
    generate_rectangle_points,
    parse_dimension_input,
)

width = parse_dimension_input(width_token)
height = parse_dimension_input(height_token)
stitch = parse_dimension_input(stitch_token)
format_info = get_output_format(output_format)
points = generate_rectangle_points(
    width.millimeters,
    height.millimeters,
    stitch_length_mm=stitch.millimeters,
)
file_bytes = export_pattern_bytes(
    width.millimeters,
    height.millimeters,
    stitch_length_mm=stitch.millimeters,
    output_format=output_format,
)

{
    "filename": default_output_path(
        width.millimeters,
        height.millimeters,
        width_label=format_dimension_token(width),
        height_label=format_dimension_token(height),
        output_format=output_format,
    ).name,
    "width_mm": width.millimeters,
    "height_mm": height.millimeters,
    "stitch_length_mm": stitch.millimeters,
    "stitch_count": len(points),
    "points": points,
    "mime_type": format_info.mimetype,
    "file_base64": base64.b64encode(file_bytes).decode("ascii"),
}
    `);

    try {
      const raw = resultProxy.toJs({
        dict_converter: Object.fromEntries,
      }) as RawPythonResult;
      const fileBytes = decodeBase64ToUint8Array(raw.file_base64);
      const generatedPattern: GeneratedPattern = {
        filename: raw.filename,
        widthMm: raw.width_mm,
        heightMm: raw.height_mm,
        stitchLengthMm: raw.stitch_length_mm,
        stitchCount: raw.stitch_count,
        points: raw.points.map((point) => [Number(point[0]), Number(point[1])] as [number, number]),
        fileSize: fileBytes.byteLength,
        mimeType: raw.mime_type,
        fileBytes: fileBytes.buffer.slice(0),
      };

      postMessageToUi(
        {
          type: "result",
          payload: generatedPattern,
        },
        [generatedPattern.fileBytes as ArrayBuffer],
      );
    } finally {
      resultProxy.destroy();
    }
  } finally {
    pyodide.globals.delete("width_token");
    pyodide.globals.delete("height_token");
    pyodide.globals.delete("stitch_token");
    pyodide.globals.delete("output_format");
  }
}

workerScope.addEventListener("message", async (event: MessageEvent<WorkerRequest>) => {
  try {
    if (event.data.type === "init") {
      const pyodide = await ensurePyodide();
      const formats = await loadSupportedFormats(pyodide);
      postMessageToUi({ type: "ready", formats });
      return;
    }

    const pyodide = await ensurePyodide();
    postStatus("Building your file...");
    await generatePattern(pyodide, event.data);
  } catch (error) {
    postMessageToUi({
      type: "error",
      message: error instanceof Error ? error.message : "An unexpected error occurred.",
    });
  }
});
