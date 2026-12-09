import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";

export interface VisualDiffResult {
  diffPixels: number;
  totalPixels: number;
  diffRatio: number;
  matched: boolean;
  diffPngBuffer: Buffer;
  dimensionsMatched: boolean;
}

function padPngToCanvas(source: PNG, width: number, height: number): PNG {
  if (source.width === width && source.height === height) return source;
  const padded = new PNG({ width, height, fill: true });
  padded.data.fill(255);
  PNG.bitblt(source, padded, 0, 0, source.width, source.height, 0, 0);
  return padded;
}

/**
 * Deterministic pixel-by-pixel comparison of two PNG screenshots.
 * Pads mismatched dimensions to the larger canvas so height/width shifts are visible as diffs
 * rather than throwing an exception.
 */
export function comparePngBuffers(
  baselinePng: Buffer,
  actualPng: Buffer,
  options?: { threshold?: number; pixelmatchThreshold?: number },
): VisualDiffResult {
  const baseline = PNG.sync.read(baselinePng);
  const actual = PNG.sync.read(actualPng);
  const dimensionsMatched = baseline.width === actual.width && baseline.height === actual.height;
  const width = Math.max(baseline.width, actual.width);
  const height = Math.max(baseline.height, actual.height);
  const normalizedBaseline = padPngToCanvas(baseline, width, height);
  const normalizedActual = padPngToCanvas(actual, width, height);
  const diff = new PNG({ width, height });

  const diffPixels = pixelmatch(
    normalizedBaseline.data,
    normalizedActual.data,
    diff.data,
    width,
    height,
    { threshold: options?.pixelmatchThreshold ?? 0.1 },
  );
  const totalPixels = Math.max(width * height, 1);
  const diffRatio = diffPixels / totalPixels;
  const threshold = options?.threshold ?? 0.01;

  return {
    diffPixels,
    totalPixels,
    diffRatio,
    matched: diffRatio <= threshold,
    diffPngBuffer: PNG.sync.write(diff),
    dimensionsMatched,
  };
}
