import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { fallbackOutputFormats } from "./outputFormats";
import type { GeneratePayload, GeneratedPattern, OutputFormat, Unit, WorkerResponse } from "./types";

import "./App.css";

const outputFormatStorageKey = "basting-stitch.output-format";
const formValuesStorageKey = "basting-stitch.form-values";

const unitOptions: Array<{ label: string; value: Unit }> = [
  { label: "Millimeters", value: "mm" },
  { label: "Centimeters", value: "cm" },
  { label: "Inches", value: "in" },
];

const millimetersPerUnit: Record<Unit, number> = {
  mm: 1,
  cm: 10,
  in: 25.4,
};

const tenthsOfMillimeterPerMillimeter = 10;
const initialForm = {
  width: "3",
  height: "2",
  stitchLength: "5",
  unit: "in" as Unit,
  stitchUnit: "mm" as Unit,
  outputFormat: "pes",
};

type FormState = typeof initialForm;
type PersistedFormValues = Pick<FormState, "width" | "height" | "stitchLength" | "unit" | "stitchUnit">;

type PreviewPattern = {
  filename: string;
  widthMm: number;
  heightMm: number;
  stitchLengthMm: number;
  stitchCount: number;
  points: Array<[number, number]>;
};

function formatMillimeters(value: number) {
  return `${formatValue(value)} mm`;
}

function formatValue(value: number) {
  return value.toFixed(3).replace(/\.?0+$/, "");
}

function formatDimensionToken(value: number, unit: Unit) {
  return `${formatValue(value)}${unit}`;
}

function toMillimeters(value: number, unit: Unit) {
  return value * millimetersPerUnit[unit];
}

function mmToUnits(valueMm: number) {
  return Math.round(valueMm * tenthsOfMillimeterPerMillimeter);
}

function stitchLengthToUnits(stitchLengthMm: number) {
  if (stitchLengthMm <= 0) {
    throw new Error("Stitch length must be greater than zero.");
  }

  const stitchUnits = mmToUnits(stitchLengthMm);
  if (stitchUnits <= 0) {
    throw new Error("Stitch length must be at least 0.1 mm.");
  }
  return stitchUnits;
}

function interpolateEdge(
  start: [number, number],
  end: [number, number],
  stitchLengthUnits: number,
) {
  const [startX, startY] = start;
  const [endX, endY] = end;
  const distance = Math.abs(endX - startX) + Math.abs(endY - startY);

  if (distance === 0) {
    return [] as Array<[number, number]>;
  }

  const stepX = startX === endX ? 0 : endX > startX ? 1 : -1;
  const stepY = startY === endY ? 0 : endY > startY ? 1 : -1;
  const remainder = distance % stitchLengthUnits;
  const firstStep = remainder || stitchLengthUnits;
  const points: Array<[number, number]> = [];

  for (let traveled = firstStep; traveled <= distance; traveled += stitchLengthUnits) {
    const point: [number, number] = [
      startX + stepX * traveled,
      startY + stepY * traveled,
    ];
    if (points.length === 0 || point[0] !== points.at(-1)?.[0] || point[1] !== points.at(-1)?.[1]) {
      points.push(point);
    }
  }

  return points;
}

function generateRectanglePoints(widthMm: number, heightMm: number, stitchLengthMm: number) {
  const stitchLengthUnits = stitchLengthToUnits(stitchLengthMm);
  const widthUnits = mmToUnits(widthMm);
  const heightUnits = mmToUnits(heightMm);
  const corners: Array<[number, number]> = [
    [0, 0],
    [widthUnits, 0],
    [widthUnits, heightUnits],
    [0, heightUnits],
    [0, 0],
  ];
  const points: Array<[number, number]> = [corners[0]];

  for (let index = 0; index < corners.length - 1; index += 1) {
    points.push(...interpolateEdge(corners[index], corners[index + 1], stitchLengthUnits));
  }

  return points;
}

function createSvgPath(points: Array<[number, number]>) {
  return points.map(([x, y], index) => `${index === 0 ? "M" : "L"} ${x} ${y}`).join(" ");
}

function downloadPattern(result: GeneratedPattern) {
  const blob = new Blob([result.fileBytes as ArrayBuffer], {
    type: result.mimeType ?? "application/octet-stream",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = result.filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function formatDownloadLabel(outputFormat: string) {
  return `Download ${outputFormat.toUpperCase()}`;
}

function isKnownOutputFormat(outputFormat: string) {
  return fallbackOutputFormats.some((format) => format.extension === outputFormat);
}

function isUnit(value: unknown): value is Unit {
  return unitOptions.some((option) => option.value === value);
}

function getInitialOutputFormat() {
  if (typeof window === "undefined") {
    return initialForm.outputFormat;
  }

  const storedOutputFormat = window.localStorage.getItem(outputFormatStorageKey);
  if (storedOutputFormat && isKnownOutputFormat(storedOutputFormat)) {
    return storedOutputFormat;
  }
  return initialForm.outputFormat;
}

function getInitialFormValues(): PersistedFormValues {
  if (typeof window === "undefined") {
    const { width, height, stitchLength, unit, stitchUnit } = initialForm;
    return { width, height, stitchLength, unit, stitchUnit };
  }

  const storedValues = window.localStorage.getItem(formValuesStorageKey);
  if (!storedValues) {
    const { width, height, stitchLength, unit, stitchUnit } = initialForm;
    return { width, height, stitchLength, unit, stitchUnit };
  }

  try {
    const parsedValues = JSON.parse(storedValues) as Partial<PersistedFormValues>;
    return {
      width: typeof parsedValues.width === "string" ? parsedValues.width : initialForm.width,
      height: typeof parsedValues.height === "string" ? parsedValues.height : initialForm.height,
      stitchLength: typeof parsedValues.stitchLength === "string"
        ? parsedValues.stitchLength
        : initialForm.stitchLength,
      unit: isUnit(parsedValues.unit) ? parsedValues.unit : initialForm.unit,
      stitchUnit: isUnit(parsedValues.stitchUnit) ? parsedValues.stitchUnit : initialForm.stitchUnit,
    };
  } catch {
    const { width, height, stitchLength, unit, stitchUnit } = initialForm;
    return { width, height, stitchLength, unit, stitchUnit };
  }
}

function toGeneratePayload(form: FormState): GeneratePayload {
  const width = Number(form.width);
  const height = Number(form.height);
  const stitchLength = Number(form.stitchLength);

  if (!Number.isFinite(width) || width <= 0) {
    throw new Error("Width must be greater than zero.");
  }
  if (!Number.isFinite(height) || height <= 0) {
    throw new Error("Height must be greater than zero.");
  }
  if (!Number.isFinite(stitchLength) || stitchLength <= 0) {
    throw new Error("Stitch length must be greater than zero.");
  }

  return {
    width,
    height,
    stitchLength,
    unit: form.unit,
    stitchUnit: form.stitchUnit,
    outputFormat: form.outputFormat,
  };
}

function buildPreviewPattern(form: FormState): PreviewPattern {
  const payload = toGeneratePayload(form);
  const widthMm = toMillimeters(payload.width, payload.unit);
  const heightMm = toMillimeters(payload.height, payload.unit);
  const stitchLengthMm = toMillimeters(payload.stitchLength, payload.stitchUnit);
  const points = generateRectanglePoints(widthMm, heightMm, stitchLengthMm);

  return {
    filename: `basting_${formatDimensionToken(payload.width, payload.unit)}_x_${formatDimensionToken(payload.height, payload.unit)}.${payload.outputFormat}`,
    widthMm,
    heightMm,
    stitchLengthMm,
    stitchCount: points.length,
    points,
  };
}

function App() {
  const workerRef = useRef<Worker | null>(null);
  const idleWarmupRef = useRef<number | null>(null);
  const messageHandlerRef = useRef<(event: MessageEvent<WorkerResponse>) => void>(() => {});
  const downloadMenuRef = useRef<HTMLDivElement | null>(null);
  const pendingDownloadRef = useRef<{
    reject: (error: Error) => void;
    resolve: (result: GeneratedPattern) => void;
  } | null>(null);
  const [form, setForm] = useState<FormState>(() => ({
    ...initialForm,
    ...getInitialFormValues(),
    outputFormat: getInitialOutputFormat(),
  }));
  const [availableFormats, setAvailableFormats] = useState<OutputFormat[]>(fallbackOutputFormats);
  const [downloadLabel, setDownloadLabel] = useState(formatDownloadLabel(initialForm.outputFormat));
  const [isDownloading, setIsDownloading] = useState(false);
  const [isFormatMenuOpen, setIsFormatMenuOpen] = useState(false);
  const [workerError, setWorkerError] = useState<string | null>(null);
  const [runtimeReady, setRuntimeReady] = useState(false);

  let previewPattern: PreviewPattern | null = null;
  let previewError: string | null = null;

  try {
    previewPattern = buildPreviewPattern(form);
  } catch (error) {
    previewError = error instanceof Error ? error.message : "Check the measurements and try again.";
  }

  const previewPath = previewPattern ? createSvgPath(previewPattern.points) : "";
  const activeError = previewError ?? workerError;
  const formatOptions = availableFormats;
  const metricCards = previewPattern
    ? [
        {
          label: "Hoop span",
          value: `${formatMillimeters(previewPattern.widthMm)} × ${formatMillimeters(previewPattern.heightMm)}`,
        },
        {
          label: "Stitch length",
          value: formatMillimeters(previewPattern.stitchLengthMm),
        },
        {
          label: "Stitch points",
          value: previewPattern.stitchCount.toLocaleString(),
        },
        {
          label: "File name",
          value: previewPattern.filename,
        },
        {
          label: "Format",
          value: form.outputFormat.toUpperCase(),
        },
      ]
    : [];

  const onWorkerMessage = useCallback((event: MessageEvent<WorkerResponse>) => {
    const message = event.data;

    switch (message.type) {
      case "status":
        if (isDownloading) {
          setDownloadLabel(message.message);
        }
        return;
      case "ready":
        setRuntimeReady(true);
        setAvailableFormats(message.formats);
        if (isDownloading) {
          setDownloadLabel(formatDownloadLabel(form.outputFormat));
        }
        return;
      case "error":
        pendingDownloadRef.current?.reject(new Error(message.message));
        pendingDownloadRef.current = null;
        if (isDownloading) {
          setWorkerError(message.message);
        }
        setDownloadLabel(formatDownloadLabel(form.outputFormat));
        setIsDownloading(false);
        return;
      case "result":
        pendingDownloadRef.current?.resolve(message.payload);
        pendingDownloadRef.current = null;
        setWorkerError(null);
        setDownloadLabel(formatDownloadLabel(form.outputFormat));
        setIsDownloading(false);
        return;
    }
  }, [form.outputFormat, isDownloading]);

  const ensureWorker = useCallback(() => {
    if (workerRef.current) {
      return workerRef.current;
    }

    const worker = new Worker(new URL("./engine.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.addEventListener("message", (event: MessageEvent<WorkerResponse>) => {
      messageHandlerRef.current(event);
    });
    workerRef.current = worker;
    return worker;
  }, []);

  useEffect(() => {
    messageHandlerRef.current = onWorkerMessage;
  }, [onWorkerMessage]);

  useEffect(() => {
    window.localStorage.setItem(outputFormatStorageKey, form.outputFormat);
  }, [form.outputFormat]);

  useEffect(() => {
    const persistedValues: PersistedFormValues = {
      width: form.width,
      height: form.height,
      stitchLength: form.stitchLength,
      unit: form.unit,
      stitchUnit: form.stitchUnit,
    };
    window.localStorage.setItem(formValuesStorageKey, JSON.stringify(persistedValues));
  }, [form.height, form.stitchLength, form.stitchUnit, form.unit, form.width]);

  useEffect(() => {
    const scheduleWarmup = () => {
      ensureWorker().postMessage({ type: "init" });
    };

    if ("requestIdleCallback" in window) {
      idleWarmupRef.current = window.requestIdleCallback(() => {
        scheduleWarmup();
      }, { timeout: 1500 });
    } else {
      idleWarmupRef.current = setTimeout(() => {
        scheduleWarmup();
      }, 300);
    }

    return () => {
      if (idleWarmupRef.current !== null) {
        if ("cancelIdleCallback" in window) {
          window.cancelIdleCallback(idleWarmupRef.current);
        } else {
          clearTimeout(idleWarmupRef.current);
        }
      }
      pendingDownloadRef.current?.reject(new Error("Export cancelled."));
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, [ensureWorker]);

  useEffect(() => {
    if (!isFormatMenuOpen) {
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (!downloadMenuRef.current?.contains(event.target as Node)) {
        setIsFormatMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsFormatMenuOpen(false);
      }
    };

    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isFormatMenuOpen]);

  const handleDownload = async () => {
    let payload: GeneratePayload;

    try {
      payload = toGeneratePayload(form);
    } catch (error) {
      setWorkerError(error instanceof Error ? error.message : "Check the measurements and try again.");
      return;
    }

    if (pendingDownloadRef.current) {
      return;
    }

    setWorkerError(null);
    setIsDownloading(true);
    setIsFormatMenuOpen(false);
    setDownloadLabel(runtimeReady ? "Building your file..." : "Preparing your file...");

    try {
      const result = await new Promise<GeneratedPattern>((resolve, reject) => {
        pendingDownloadRef.current = { resolve, reject };
        ensureWorker().postMessage({
          type: "generate",
          payload,
        });
      });
      downloadPattern(result);
    } catch (error) {
      setWorkerError(error instanceof Error ? error.message : "Unable to create the file.");
      setDownloadLabel(formatDownloadLabel(form.outputFormat));
      setIsDownloading(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
  };

  const handleFormatSelect = (outputFormat: string) => {
    setForm((current) => ({ ...current, outputFormat }));
    setIsFormatMenuOpen(false);
  };

  return (
    <main className="page-shell">
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">Embroidery Machine Basting Stitch Generator</p>
          <h1>Make embroidery machine basting stitch files in seconds.</h1>
          <p className="lede">
            Create temporary basting and hold-down rectangles for your embroidery machine.
            Set the size, tune the stitch spacing, preview the stitch path, and export the result
            in machine-ready embroidery formats.
          </p>
          <div className="hero-highlights" aria-label="Embroidery machine basting stitch features">
            <span>Made for embroidery machines</span>
            <span>Exports PES, DST, JEF, VP3, and more</span>
            <span>Creates temporary basting and hold-down boxes</span>
          </div>
        </div>
      </section>

      <section className="workspace">
        <form className="controls-panel" onSubmit={handleSubmit}>
          <div className="panel-heading">
            <div>
              <p className="panel-kicker">Controls</p>
              <h2>Set your machine basting box</h2>
            </div>
          </div>

          <div className="field-grid">
            <label className="field size-field">
              <span>Size</span>
              <div className="size-row">
                <input
                  aria-label="Width"
                  className="measurement-input"
                  inputMode="decimal"
                  onChange={(event) => setForm((current) => ({ ...current, width: event.target.value }))}
                  placeholder="Width"
                  type="number"
                  value={form.width}
                />
                <span className="size-separator" aria-hidden="true">
                  ×
                </span>
                <input
                  aria-label="Height"
                  className="measurement-input"
                  inputMode="decimal"
                  onChange={(event) => setForm((current) => ({ ...current, height: event.target.value }))}
                  placeholder="Height"
                  type="number"
                  value={form.height}
                />
                <select
                  className="compact-select slim-select"
                  aria-label="Rectangle units"
                  onChange={(event) =>
                    setForm((current) => ({ ...current, unit: event.target.value as Unit }))
                  }
                  value={form.unit}
                >
                  {unitOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.value}
                    </option>
                  ))}
                </select>
              </div>
            </label>

            <label className="field stitch-field">
              <span>Stitch length</span>
              <div className="inline-field-row">
                <input
                  className="measurement-input"
                  inputMode="decimal"
                  onChange={(event) =>
                    setForm((current) => ({ ...current, stitchLength: event.target.value }))
                  }
                  placeholder="5"
                  type="number"
                  value={form.stitchLength}
                />
                <select
                  className="compact-select slim-select"
                  aria-label="Stitch units"
                  onChange={(event) =>
                    setForm((current) => ({ ...current, stitchUnit: event.target.value as Unit }))
                  }
                  value={form.stitchUnit}
                >
                  {unitOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.value}
                    </option>
                  ))}
                </select>
              </div>
            </label>

          </div>

          {activeError ? <p className="error-banner">{activeError}</p> : null}

          <div className="panel-note">
            <p>
              Suggested starting point: long bastes around <strong>5 mm</strong> for embroidery
              machine hold-down stitching, or shorten them for a tighter temporary seam.
            </p>
          </div>
        </form>

        <section className="preview-panel">
          <div className="preview-header">
            <div>
              <p className="panel-kicker">Preview</p>
              <h2>Embroidery stitch path preview</h2>
            </div>

            <div className="download-actions" ref={downloadMenuRef}>
              <button
                className="download-button"
                disabled={!previewPattern || isDownloading}
                onClick={handleDownload}
                type="button"
              >
                {isDownloading ? downloadLabel : formatDownloadLabel(form.outputFormat)}
              </button>

              <button
                aria-expanded={isFormatMenuOpen}
                aria-haspopup="menu"
                aria-label={`Choose download format. Current format ${form.outputFormat.toUpperCase()}.`}
                className="download-toggle"
                disabled={isDownloading}
                onClick={() => setIsFormatMenuOpen((current) => !current)}
                type="button"
              >
                v
              </button>

              {isFormatMenuOpen ? (
                <div className="download-menu" role="menu">
                  {formatOptions.map((option) => (
                    <button
                      className="download-menu-item"
                      key={option.extension}
                      onClick={() => handleFormatSelect(option.extension)}
                      role="menuitemradio"
                      type="button"
                    >
                      <span>{formatDownloadLabel(option.extension)}</span>
                      <small>
                        {option.description}
                        {option.extension === form.outputFormat ? " (current)" : ""}
                      </small>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          <p className="preview-filename">
            {previewPattern?.filename ?? "Adjust the measurements to generate a file name."}
          </p>

          <div className="preview-stage">
            {previewPattern ? (
              <svg
                aria-label="Basting stitch preview"
                className="preview-svg"
                viewBox={`${-30} ${-30} ${previewPattern.widthMm * 10 + 60} ${previewPattern.heightMm * 10 + 60}`}
              >
                <rect
                  className="preview-frame"
                  height={previewPattern.heightMm * 10}
                  rx="18"
                  ry="18"
                  width={previewPattern.widthMm * 10}
                  x="0"
                  y="0"
                />
                <path className="preview-thread" d={previewPath} />
                {previewPattern.points.map(([x, y], index) => (
                  <circle
                    className="preview-point"
                    cx={x}
                    cy={y}
                    key={`${x}-${y}-${index}`}
                    r={Math.max(8, previewPattern.stitchLengthMm * 1.6)}
                  />
                ))}
              </svg>
            ) : (
              <div className="empty-state">
                <p>Enter a valid size and stitch length to preview the embroidery basting path.</p>
              </div>
            )}
          </div>

          <div className="metrics-grid">
            {metricCards.map((metric) => (
              <article className="metric-card" key={metric.label}>
                <p>{metric.label}</p>
                <strong>{metric.value}</strong>
              </article>
            ))}
          </div>
        </section>
      </section>
    </main>
  );
}

export default App;
