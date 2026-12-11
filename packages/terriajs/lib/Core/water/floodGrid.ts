import {
  LineSample,
  METRES_PER_DEGREE,
  metresPerDegreeLongitude
} from "./waterSurface";

export interface Extent {
  west: number;
  south: number;
  east: number;
  north: number;
}

export interface FloodGrid extends Extent {
  columns: number;
  rows: number;
}

export interface FloodInput {
  columns: number;
  rows: number;
  terrain: ArrayLike<number>;
  water: ArrayLike<number>;
  seeds: Iterable<number>;
  maximumRise: number;
  carryLevel?: boolean;
}

export interface Flood {
  threshold: Float32Array;
  level: Float32Array;
}

export type Side = "west" | "south" | "east" | "north";

const MAXIMUM_CELLS = 4000000;
const THRESHOLD_STEP = 0.01;
const LEVEL_TOLERANCE = 0.05;
const NEVER_FLOODED = 4095;
const DEPTH_STEP = 0.01;

export function createFloodGrid(extent: Extent, cellSize: number): FloodGrid {
  const { west, south, east, north } = extent;
  const width = (east - west) * metresPerDegreeLongitude((south + north) / 2);
  const height = (north - south) * METRES_PER_DEGREE;
  const size = Math.max(cellSize, Math.sqrt((width * height) / MAXIMUM_CELLS));
  return {
    west,
    south,
    east,
    north,
    columns: Math.max(1, Math.round(width / size)),
    rows: Math.max(1, Math.round(height / size))
  };
}

export function cellLongitude(grid: FloodGrid, column: number) {
  return grid.west + ((column + 0.5) * (grid.east - grid.west)) / grid.columns;
}

export function cellLatitude(grid: FloodGrid, row: number) {
  return grid.north - ((row + 0.5) * (grid.north - grid.south)) / grid.rows;
}

export function cellAt(
  grid: FloodGrid,
  longitude: number,
  latitude: number
): number | undefined {
  const column = Math.floor(
    ((longitude - grid.west) / (grid.east - grid.west)) * grid.columns
  );
  const row = Math.floor(
    ((grid.north - latitude) / (grid.north - grid.south)) * grid.rows
  );
  return column >= 0 && column < grid.columns && row >= 0 && row < grid.rows
    ? row * grid.columns + column
    : undefined;
}

export function edgeCells(
  { columns, rows }: { columns: number; rows: number },
  sides: readonly Side[]
): number[] {
  const cells = new Set<number>();
  for (let row = 0; row < rows; row++) {
    if (sides.includes("west")) cells.add(row * columns);
    if (sides.includes("east")) cells.add(row * columns + columns - 1);
  }
  for (let column = 0; column < columns; column++) {
    if (sides.includes("north")) cells.add(column);
    if (sides.includes("south")) cells.add((rows - 1) * columns + column);
  }
  return [...cells];
}

export function* riverWaterLevels(
  grid: FloodGrid,
  samples: LineSample[],
  profile: number[],
  halfWidth: number
): Generator<void, Float32Array> {
  const { columns, rows } = grid;
  const width =
    ((grid.east - grid.west) / columns) *
    metresPerDegreeLongitude((grid.south + grid.north) / 2);
  const height = ((grid.north - grid.south) / rows) * METRES_PER_DEGREE;
  const reachColumns = Math.ceil(halfWidth / width);
  const reachRows = Math.ceil(halfWidth / height);
  const weights = new Float64Array(columns * rows);
  const sums = new Float64Array(columns * rows);

  for (let k = 0; k < samples.length; k++) {
    const x =
      ((samples[k].longitude - grid.west) / (grid.east - grid.west)) * columns -
      0.5;
    const y =
      ((grid.north - samples[k].latitude) / (grid.north - grid.south)) * rows -
      0.5;
    const firstRow = Math.max(0, Math.round(y) - reachRows);
    const lastRow = Math.min(rows - 1, Math.round(y) + reachRows);
    const firstColumn = Math.max(0, Math.round(x) - reachColumns);
    const lastColumn = Math.min(columns - 1, Math.round(x) + reachColumns);
    for (let row = firstRow; row <= lastRow; row++) {
      const dy2 = ((row - y) * height) ** 2;
      for (let column = firstColumn; column <= lastColumn; column++) {
        const d2 = ((column - x) * width) ** 2 + dy2;
        if (d2 > halfWidth * halfWidth) continue;
        const weight = 1 / (d2 + width * height) ** 2;
        weights[row * columns + column] += weight;
        sums[row * columns + column] += weight * profile[k];
      }
    }
    yield;
  }
  const levels = new Float32Array(columns * rows);
  for (let cell = 0; cell < levels.length; cell++) {
    if (cell % 65536 === 0) yield;
    levels[cell] = sums[cell] / weights[cell];
  }
  return levels;
}

export function* floodCells(input: FloodInput): Generator<void, Flood> {
  const { columns, rows, terrain, water, seeds, maximumRise, carryLevel } =
    input;
  const size = columns * rows;
  const threshold = new Float32Array(size).fill(Infinity);
  const level = new Float32Array(size);
  const highestLevel = new Float32Array(size).fill(-Infinity);
  const queues = Array.from(
    { length: Math.round(Math.max(0, maximumRise) / THRESHOLD_STEP) + 1 },
    (): number[] => []
  );

  const reach = (cell: number, from: number, step: number) => {
    const cellLevel = carryLevel ? Math.min(from, water[cell]) : water[cell];
    if (!(cellLevel > highestLevel[cell] + LEVEL_TOLERANCE)) return;
    const needed = Math.max(
      step,
      Math.ceil((terrain[cell] - cellLevel) / THRESHOLD_STEP - 1e-3)
    );
    if (needed < queues.length) queues[needed].push(cell, cellLevel);
  };

  for (const seed of seeds) reach(seed, water[seed], 0);

  let visited = 0;
  for (let step = 0; step < queues.length; step++) {
    const queue = queues[step];
    for (let i = 0; i < queue.length; i += 2) {
      if (++visited % 8192 === 0) yield;
      const cell = queue[i];
      const cellLevel = queue[i + 1];
      if (!(cellLevel > highestLevel[cell] + LEVEL_TOLERANCE)) continue;
      highestLevel[cell] = cellLevel;
      const rise = Math.fround(step * THRESHOLD_STEP);
      if (threshold[cell] >= rise) {
        threshold[cell] = rise;
        level[cell] = cellLevel;
      }
      const column = cell % columns;
      if (column > 0) reach(cell - 1, cellLevel, step);
      if (column < columns - 1) reach(cell + 1, cellLevel, step);
      if (cell >= columns) reach(cell - columns, cellLevel, step);
      if (cell < size - columns) reach(cell + columns, cellLevel, step);
    }
    queues[step] = [];
  }
  return { threshold, level };
}

export function* floodPixels(
  { threshold, level }: Flood,
  terrain: ArrayLike<number>,
  maximumRise: number
): Generator<void, Uint8ClampedArray<ArrayBuffer>> {
  const pixels = new Uint8ClampedArray(threshold.length * 4);
  for (let cell = 0; cell < threshold.length; cell++) {
    if (cell % 65536 === 0) yield;
    const flooded = threshold[cell] <= maximumRise;
    const first = flooded
      ? Math.round((threshold[cell] / maximumRise) * (NEVER_FLOODED - 1)) || 0
      : NEVER_FLOODED;
    const depth = flooded
      ? Math.min(
          4095,
          Math.max(
            0,
            Math.round((maximumRise + level[cell] - terrain[cell]) / DEPTH_STEP)
          )
        )
      : 0;
    pixels[cell * 4] = first >> 4;
    pixels[cell * 4 + 1] = ((first & 15) << 4) | (depth >> 8);
    pixels[cell * 4 + 2] = depth & 255;
    pixels[cell * 4 + 3] = 255;
  }
  return pixels;
}

export async function runInSlices<T>(
  work: Generator<void, T>,
  isCancelled: () => boolean,
  sliceMilliseconds = 12
): Promise<T | undefined> {
  let start = performance.now();
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
    if (performance.now() - start > sliceMilliseconds) {
      await new Promise((resolve) => setTimeout(resolve));
      if (isCancelled()) return undefined;
      start = performance.now();
    }
  }
}
