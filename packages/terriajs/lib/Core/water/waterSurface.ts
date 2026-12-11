export type LonLat = [number, number];

export interface LineSample {
  longitude: number;
  latitude: number;
  distance: number;
}

export interface KnownLevel {
  longitude: number;
  latitude: number;
  height: number;
}

const OUTLIER_WINDOW = 41;
const MINIMUM_OUTLIER = 1.5;
const EARTH_RADIUS = 6371008.8;
export const METRES_PER_DEGREE = (EARTH_RADIUS * Math.PI) / 180;

export function metresPerDegreeLongitude(latitude: number) {
  return METRES_PER_DEGREE * Math.cos((latitude * Math.PI) / 180);
}

function distance(a: LonLat, b: LonLat) {
  const dx = (b[0] - a[0]) * metresPerDegreeLongitude((a[1] + b[1]) / 2);
  const dy = (b[1] - a[1]) * METRES_PER_DEGREE;
  return Math.hypot(dx, dy);
}

export function linesFromGeoJson(json: unknown): LonLat[][] {
  if (typeof json !== "object" || json === null) return [];
  const object = json as {
    type?: string;
    features?: unknown[];
    geometry?: unknown;
    geometries?: unknown[];
    coordinates?: unknown;
  };
  switch (object.type) {
    case "FeatureCollection":
      return (object.features ?? []).flatMap(linesFromGeoJson);
    case "Feature":
      return linesFromGeoJson(object.geometry);
    case "GeometryCollection":
      return (object.geometries ?? []).flatMap(linesFromGeoJson);
    case "LineString":
      return [object.coordinates as LonLat[]];
    case "MultiLineString":
      return object.coordinates as LonLat[][];
    default:
      return [];
  }
}

export function resampleLine(line: LonLat[], spacing: number): LineSample[] {
  const samples: LineSample[] = [];
  if (line.length === 0) return samples;
  let travelled = 0;
  let next = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i];
    const b = line[i + 1];
    const length = distance(a, b);
    while (next <= travelled + length) {
      const f = length === 0 ? 0 : (next - travelled) / length;
      samples.push({
        longitude: a[0] + (b[0] - a[0]) * f,
        latitude: a[1] + (b[1] - a[1]) * f,
        distance: next
      });
      next += spacing;
    }
    travelled += length;
  }
  const last = line[line.length - 1];
  if (
    samples.length === 0 ||
    samples[samples.length - 1].distance < travelled
  ) {
    samples.push({
      longitude: last[0],
      latitude: last[1],
      distance: travelled
    });
  }
  return samples;
}

function median(values: number[]) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function around<T>(values: T[], index: number, window: number) {
  const half = Math.floor(window / 2);
  return values.slice(Math.max(0, index - half), index + half + 1);
}

function withoutOutliers(heights: number[]): number[] {
  return heights.map((height, i) => {
    const nearby = around(heights, i, OUTLIER_WINDOW);
    const middle = median(nearby);
    const spread = median(nearby.map((value) => Math.abs(value - middle)));
    return Math.abs(height - middle) <= Math.max(MINIMUM_OUTLIER, 3 * spread)
      ? height
      : NaN;
  });
}

function closestFallingProfile(heights: number[]): number[] {
  const blocks: { sum: number; count: number }[] = [];
  for (const height of heights) {
    let block = { sum: height, count: 1 };
    for (
      let last = blocks.at(-1);
      last && last.sum / last.count < block.sum / block.count;
      last = blocks.at(-1)
    ) {
      block = { sum: last.sum + block.sum, count: last.count + block.count };
      blocks.pop();
    }
    blocks.push(block);
  }
  return blocks.flatMap(({ sum, count }) =>
    new Array<number>(count).fill(sum / count)
  );
}

export function downstreamProfile(heights: number[], window = 9): number[] {
  const overall = median(heights);
  if (!Number.isFinite(overall)) return heights.map(() => 0);

  const kept = withoutOutliers(heights);
  const smoothed = heights.map((_, i) => {
    const nearby = median(around(kept, i, window));
    if (Number.isFinite(nearby)) return nearby;
    const wider = median(around(heights, i, OUTLIER_WINDOW));
    return Number.isFinite(wider) ? wider : overall;
  });

  const edge = Math.max(1, Math.round(smoothed.length / 10));
  const mean = (values: number[]) =>
    values.reduce((sum, value) => sum + value, 0) / values.length;
  const flowsForward =
    mean(smoothed.slice(0, edge)) >= mean(smoothed.slice(-edge));

  return flowsForward
    ? closestFallingProfile(smoothed)
    : closestFallingProfile(smoothed.reverse()).reverse();
}

export function profilesFromLevels(
  lines: LineSample[][],
  levels: KnownLevel[]
): (number[] | undefined)[] {
  const known = lines.map((): { distance: number; height: number }[] => []);
  for (const { longitude, latitude, height } of levels) {
    let closest = Infinity;
    let line = 0;
    let along = 0;
    lines.forEach((samples, i) => {
      for (const sample of samples) {
        const away = distance(
          [longitude, latitude],
          [sample.longitude, sample.latitude]
        );
        if (away < closest) {
          closest = away;
          line = i;
          along = sample.distance;
        }
      }
    });
    known[line]?.push({ distance: along, height });
  }

  return lines.map((samples, i) => {
    const stations = known[i].sort((a, b) => a.distance - b.distance);
    if (stations.length === 0) return undefined;
    return samples.map((sample) => {
      const next = stations.findIndex((s) => s.distance >= sample.distance);
      if (next === 0) return stations[0].height;
      if (next < 0) return stations[stations.length - 1].height;
      const a = stations[next - 1];
      const b = stations[next];
      const f = (sample.distance - a.distance) / (b.distance - a.distance);
      return a.height + (b.height - a.height) * f;
    });
  });
}
