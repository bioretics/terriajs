import Cartesian3 from "terriajs-cesium/Source/Core/Cartesian3";
import BoundingSphere from "terriajs-cesium/Source/Core/BoundingSphere";
import GeographicTilingScheme from "terriajs-cesium/Source/Core/GeographicTilingScheme";
import CesiumMath from "terriajs-cesium/Source/Core/Math";
import QuantizedMeshTerrainData from "terriajs-cesium/Source/Core/QuantizedMeshTerrainData";
import TerrainProvider from "terriajs-cesium/Source/Core/TerrainProvider";
import {
  cellLatitude,
  cellLongitude,
  createFloodGrid
} from "../../../lib/Core/water/floodGrid";
import sampleTerrainGrid from "../../../lib/Core/water/sampleTerrainGrid";

const LEVEL = 14;
const VERTICES = 9;

function bumpyTile() {
  const u: number[] = [];
  const v: number[] = [];
  const heights: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row < VERTICES; row++) {
    for (let column = 0; column < VERTICES; column++) {
      u.push(Math.round((column / (VERTICES - 1)) * 32767));
      v.push(Math.round((row / (VERTICES - 1)) * 32767));
      heights.push((row * 7919 + column * 104729) % 32768);
      if (row === VERTICES - 1 || column === VERTICES - 1) continue;
      const corner = row * VERTICES + column;
      indices.push(corner, corner + 1, corner + VERTICES);
      indices.push(corner + 1, corner + VERTICES + 1, corner + VERTICES);
    }
  }
  return new QuantizedMeshTerrainData({
    quantizedVertices: Uint16Array.from([...u, ...v, ...heights]),
    indices: Uint16Array.from(indices),
    minimumHeight: 0,
    maximumHeight: 100,
    boundingSphere: new BoundingSphere(),
    horizonOcclusionPoint: new Cartesian3(),
    westIndices: [],
    southIndices: [],
    eastIndices: [],
    northIndices: [],
    westSkirtHeight: 0,
    southSkirtHeight: 0,
    eastSkirtHeight: 0,
    northSkirtHeight: 0
  });
}

describe("sampleTerrainGrid", function () {
  const tilingScheme = new GeographicTilingScheme();
  const tile = bumpyTile();
  const terrain = {
    availability: { computeMaximumLevelAtPosition: () => LEVEL },
    tilingScheme,
    requestTileGeometry: () => Promise.resolve(tile)
  } as unknown as TerrainProvider;
  const rectangle = tilingScheme.tileXYToRectangle(17384, 4095, LEVEL);
  const grid = createFloodGrid(
    {
      west: CesiumMath.toDegrees(rectangle.west),
      south: CesiumMath.toDegrees(rectangle.south),
      east: CesiumMath.toDegrees(rectangle.east),
      north: CesiumMath.toDegrees(rectangle.north)
    },
    25
  );

  it("gives each cell the highest of the terrain's heights inside it", async function () {
    const heights = await sampleTerrainGrid(
      terrain,
      grid,
      () => true,
      () => false,
      () => {}
    );
    const width = rectangle.width / grid.columns;
    const height = rectangle.height / grid.rows;
    const expected = Array.from(heights!, (_, cell) => {
      const longitude = CesiumMath.toRadians(
        cellLongitude(grid, cell % grid.columns)
      );
      const latitude = CesiumMath.toRadians(
        cellLatitude(grid, Math.floor(cell / grid.columns))
      );
      return Math.fround(
        Math.max(
          ...[-0.25, 0.25].flatMap((x) =>
            [-0.25, 0.25].map((y) =>
              tile.interpolateHeight(
                rectangle,
                longitude + x * width,
                latitude + y * height
              )
            )
          )
        )
      );
    });
    expect(Array.from(heights!)).toEqual(expected);
    expect(Math.max(...expected)).toBeGreaterThan(Math.min(...expected) + 50);
  });

  it("leaves out the cells that aren't wanted, and reports its progress", async function () {
    const progress: number[] = [];
    const heights = await sampleTerrainGrid(
      terrain,
      grid,
      (cell) => cell % 2 === 0,
      () => false,
      (fraction) => progress.push(fraction)
    );
    expect(heights![0]).toBeGreaterThan(0);
    expect(heights![1]).toBeNaN();
    expect(progress[progress.length - 1]).toBe(1);
  });

  it("stops when it's cancelled", async function () {
    expect(
      await sampleTerrainGrid(
        terrain,
        grid,
        () => true,
        () => true,
        () => {}
      )
    ).toBeUndefined();
  });
});
