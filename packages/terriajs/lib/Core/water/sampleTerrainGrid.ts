import CesiumMath from "terriajs-cesium/Source/Core/Math";
import Cartographic from "terriajs-cesium/Source/Core/Cartographic";
import Rectangle from "terriajs-cesium/Source/Core/Rectangle";
import sampleTerrainMostDetailed from "terriajs-cesium/Source/Core/sampleTerrainMostDetailed";
import TerrainData from "terriajs-cesium/Source/Core/TerrainData";
import TerrainProvider from "terriajs-cesium/Source/Core/TerrainProvider";
import { cellLatitude, cellLongitude, FloodGrid } from "./floodGrid";

const BLOCK = 32;
const CONCURRENT_BLOCKS = 8;
const BUCKETS = 16;
const QUANTIZED_MAXIMUM = 32767;
const SAMPLE_OFFSETS = [-0.25, 0.25];

interface QuantizedMesh {
  _uValues?: ArrayLike<number>;
  _vValues?: ArrayLike<number>;
  _indices?: ArrayLike<number>;
}

function indexTriangles(tile: TerrainData): TerrainData {
  const {
    _uValues: u,
    _vValues: v,
    _indices: indices
  } = tile as unknown as QuantizedMesh;
  if (!u || !v || !indices) return tile;

  const toBucket = (fraction: number) =>
    CesiumMath.clamp(Math.floor(fraction * BUCKETS), 0, BUCKETS - 1);
  const buckets = Array.from({ length: BUCKETS * BUCKETS }, (): number[] => []);
  for (let i = 0; i < indices.length; i += 3) {
    const [p, q, r] = [indices[i], indices[i + 1], indices[i + 2]];
    const west = toBucket(Math.min(u[p], u[q], u[r]) / QUANTIZED_MAXIMUM);
    const east = toBucket(Math.max(u[p], u[q], u[r]) / QUANTIZED_MAXIMUM);
    const south = toBucket(Math.min(v[p], v[q], v[r]) / QUANTIZED_MAXIMUM);
    const north = toBucket(Math.max(v[p], v[q], v[r]) / QUANTIZED_MAXIMUM);
    for (let y = south; y <= north; y++) {
      for (let x = west; x <= east; x++) {
        buckets[y * BUCKETS + x].push(p, q, r);
      }
    }
  }
  const parts: TerrainData[] = buckets.map((_indices) =>
    Object.assign(Object.create(tile), { _indices })
  );
  return Object.assign(Object.create(tile), {
    interpolateHeight: (
      rectangle: Rectangle,
      longitude: number,
      latitude: number
    ) => {
      const x = toBucket((longitude - rectangle.west) / rectangle.width);
      const y = toBucket((latitude - rectangle.south) / rectangle.height);
      return parts[y * BUCKETS + x].interpolateHeight(
        rectangle,
        longitude,
        latitude
      );
    }
  });
}

function withIndexedTiles(provider: TerrainProvider): TerrainProvider {
  return Object.assign(Object.create(provider), {
    requestTileGeometry: (x: number, y: number, level: number) =>
      provider.requestTileGeometry(x, y, level)?.then(indexTriangles)
  });
}

export default async function sampleTerrainGrid(
  provider: TerrainProvider,
  grid: FloodGrid,
  isWanted: (cell: number) => boolean,
  isCancelled: () => boolean,
  onProgress: (fraction: number) => void
): Promise<Float32Array | undefined> {
  const { columns, rows } = grid;
  const tiles = withIndexedTiles(provider);
  const heights = new Float32Array(columns * rows).fill(NaN);
  const width = CesiumMath.toRadians((grid.east - grid.west) / columns);
  const height = CesiumMath.toRadians((grid.north - grid.south) / rows);
  const acrossBlocks = Math.ceil(columns / BLOCK);
  const blocks = acrossBlocks * Math.ceil(rows / BLOCK);
  let next = 0;
  let finished = 0;

  const sampleBlock = async (block: number) => {
    const firstColumn = (block % acrossBlocks) * BLOCK;
    const firstRow = Math.floor(block / acrossBlocks) * BLOCK;
    const cells: number[] = [];
    const positions: Cartographic[] = [];
    for (let row = firstRow; row < Math.min(rows, firstRow + BLOCK); row++) {
      const latitude = CesiumMath.toRadians(cellLatitude(grid, row));
      for (
        let column = firstColumn;
        column < Math.min(columns, firstColumn + BLOCK);
        column++
      ) {
        const cell = row * columns + column;
        if (!isWanted(cell)) continue;
        cells.push(cell);
        const longitude = CesiumMath.toRadians(cellLongitude(grid, column));
        for (const x of SAMPLE_OFFSETS) {
          for (const y of SAMPLE_OFFSETS) {
            positions.push(
              new Cartographic(longitude + x * width, latitude + y * height)
            );
          }
        }
      }
    }
    if (positions.length === 0) return;

    const samples = await sampleTerrainMostDetailed(tiles, positions);
    const each = SAMPLE_OFFSETS.length ** 2;
    cells.forEach((cell, i) => {
      let highest = -Infinity;
      for (let k = i * each; k < (i + 1) * each; k++) {
        if (samples[k].height > highest) highest = samples[k].height;
      }
      if (Number.isFinite(highest)) heights[cell] = highest;
    });
  };

  await Promise.all(
    Array.from({ length: CONCURRENT_BLOCKS }, async () => {
      while (next < blocks && !isCancelled()) {
        await sampleBlock(next++);
        onProgress(++finished / blocks);
      }
    })
  );
  return isCancelled() ? undefined : heights;
}
