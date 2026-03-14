export type Unit = "mm" | "cm" | "in";

export type OutputFormat = {
  extension: string;
  extensions: string[];
  description: string;
  mimetype: string | null;
  category: string | null;
};

export type GeneratePayload = {
  width: number;
  height: number;
  stitchLength: number;
  unit: Unit;
  stitchUnit: Unit;
  outputFormat: string;
};

export type WorkerRequest =
  | {
      type: "init";
    }
  | {
      type: "generate";
      payload: GeneratePayload;
    };

export type GeneratedPattern = {
  filename: string;
  widthMm: number;
  heightMm: number;
  stitchLengthMm: number;
  stitchCount: number;
  points: Array<[number, number]>;
  fileSize: number;
  mimeType: string | null;
  fileBytes: ArrayBufferLike;
};

export type WorkerResponse =
  | {
      type: "status";
      message: string;
    }
  | {
      type: "ready";
      formats: OutputFormat[];
    }
  | {
      type: "result";
      payload: GeneratedPattern;
    }
  | {
      type: "error";
      message: string;
    };
