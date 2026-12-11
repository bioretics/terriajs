import {
  cellAt,
  cellLatitude,
  cellLongitude,
  createFloodGrid,
  edgeCells,
  Flood,
  floodCells,
  FloodInput,
  floodPixels,
  riverWaterLevels,
  runInSlices
} from "../../../lib/Core/water/floodGrid";

function finish<T>(work: Generator<void, T>): T {
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}

function flood(
  terrain: number[][],
  options: Partial<FloodInput> & { seeds: number[] }
) {
  const columns = terrain[0].length;
  const cells = terrain.flat();
  return finish(
    floodCells({
      columns,
      rows: terrain.length,
      terrain: cells,
      water: cells.map(() => 0),
      maximumRise: 10,
      ...options
    })
  );
}

function floodedCells({ threshold }: Flood, rise: number) {
  return Array.from(threshold)
    .map((value, cell) => (value <= rise ? cell : -1))
    .filter((cell) => cell >= 0);
}

describe("floodGrid", function () {
  describe("floodCells", function () {
    it("keeps a hollow behind a levee dry until the water rises over the levee", function () {
      const result = flood([[-1, -1, 2, -3, -3, 5]], { seeds: [0] });
      expect(floodedCells(result, 0)).toEqual([0, 1]);
      expect(floodedCells(result, 1.99)).toEqual([0, 1]);
      expect(floodedCells(result, 2)).toEqual([0, 1, 2, 3, 4]);
    });

    it("finds a way round the end of a levee", function () {
      const result = flood(
        [
          [0, 4, 0],
          [0, 4, 0],
          [0, 1, 0]
        ],
        { seeds: [0] }
      );
      expect(floodedCells(result, 0.5)).toEqual([0, 3, 6]);
      expect(floodedCells(result, 1)).toEqual([0, 2, 3, 5, 6, 7, 8]);
    });

    it("doesn't leak through the corners of a diagonal levee", function () {
      const result = flood(
        [
          [0, 0, 3],
          [0, 3, -1],
          [3, -1, -1]
        ],
        { seeds: [0] }
      );
      expect(floodedCells(result, 2)).toEqual([0, 1, 3]);
      expect(floodedCells(result, 3).length).toBe(9);
    });

    it("leaves land below sea level dry when the sea can't reach it", function () {
      const result = flood(
        [
          [1, 1, 1, 0],
          [1, -4, 1, 0],
          [1, 1, 1, 0]
        ],
        { seeds: [3, 7, 11], maximumRise: 0.5 }
      );
      expect(floodedCells(result, 0.5)).toEqual([3, 7, 11]);
      expect(result.threshold[5]).toBe(Infinity);
    });

    it("doesn't cross cells without terrain", function () {
      const result = flood([[0, NaN, 0]], { seeds: [0] });
      expect(floodedCells(result, 10)).toEqual([0]);
    });

    it("measures the rise from each cell's own water level", function () {
      const result = flood([[40, 41.2, 42, 41]], {
        seeds: [0],
        water: [40, 40.5, 41, 41.5]
      });
      expect(result.threshold[1]).toBeCloseTo(0.7, 2);
      expect(result.threshold[2]).toBeCloseTo(1, 2);
      expect(result.threshold[3]).toBeCloseTo(1, 2);
    });

    it("carries the level of the place the water comes from", function () {
      const terrain = [[10, 13, 9, 9, 9, 13, 11.5]];
      const water = [10, 10, 10, 11, 12, 12, 12];
      const downstreamOnly = flood(terrain, {
        seeds: [0],
        water,
        carryLevel: true
      });
      expect(downstreamOnly.threshold[4]).toBeCloseTo(3, 2);
      expect(downstreamOnly.level[4]).toBe(10);

      const bothEnds = flood(terrain, {
        seeds: [0, 6],
        water,
        carryLevel: true
      });
      expect(bothEnds.threshold[4]).toBeCloseTo(1, 2);
      expect(bothEnds.level[4]).toBe(12);
      expect(bothEnds.level[2]).toBe(10);
    });

    it("never carries a level above the cell's own", function () {
      const result = flood([[20, 20, 9]], {
        seeds: [0],
        water: [20, 15, 10],
        carryLevel: true
      });
      expect(Array.from(result.level)).toEqual([20, 15, 10]);
      expect(result.threshold[1]).toBeCloseTo(5, 2);
    });

    it("lets a later, higher source flood beyond an earlier, lower one", function () {
      const result = flood([[0, 0.5, 0, 4, 1.5, 12]], {
        seeds: [0, 4],
        water: [0, 5, 5, 5, 3, 5],
        carryLevel: true
      });
      expect(result.threshold[2]).toBeCloseTo(0.5, 2);
      expect(result.threshold[3]).toBeCloseTo(1, 2);
      expect(result.threshold[5]).toBeCloseTo(9, 2);
    });
  });

  describe("createFloodGrid", function () {
    const extent = { west: 12, south: 44, east: 12.1, north: 44.05 };

    it("has cells of about the requested size", function () {
      const grid = createFloodGrid(extent, 20);
      expect(grid.rows).toBe(Math.round((0.05 * 111195.08) / 20));
      expect(grid.columns).toBeCloseTo(
        (0.1 * 111195.08 * Math.cos((44.025 * Math.PI) / 180)) / 20,
        -1
      );
    });

    it("uses larger cells rather than too many", function () {
      const grid = createFloodGrid({ ...extent, west: 2, south: 34 }, 1);
      expect(grid.rows * grid.columns).toBeLessThan(4100000);
    });

    it("finds the cell at a position", function () {
      const grid = createFloodGrid(extent, 100);
      const cell = cellAt(grid, 12.0333, 44.0321)!;
      expect(cellLongitude(grid, cell % grid.columns)).toBeCloseTo(12.0333, 2);
      expect(cellLatitude(grid, Math.floor(cell / grid.columns))).toBeCloseTo(
        44.0321,
        2
      );
      expect(cellAt(grid, 12.00001, 44.04999)).toBe(0);
      expect(cellAt(grid, 11.9, 44.03)).toBeUndefined();
    });
  });

  it("lists the cells on the chosen edges", function () {
    const size = { columns: 3, rows: 2 };
    expect(edgeCells(size, ["east"])).toEqual([2, 5]);
    expect(edgeCells(size, ["north", "west"])).toEqual([0, 3, 1, 2]);
  });

  describe("riverWaterLevels", function () {
    const samples = [0, 1, 2, 3, 4].map((i) => ({
      longitude: 11.001 + i * 0.0005,
      latitude: 44.002,
      distance: i * 40
    }));
    const extent = { west: 11, south: 44, east: 11.004, north: 44.004 };
    const grid = createFloodGrid(extent, 10);

    it("covers the area within the half width of the river", function () {
      const levels = finish(
        riverWaterLevels(grid, samples, [5, 4, 3, 2, 1], 100)
      );
      expect(levels[cellAt(grid, 11.002, 44.00285)!]).not.toBeNaN();
      expect(levels[cellAt(grid, 11.002, 44.00295)!]).toBeNaN();
    });

    it("falls downstream without steps", function () {
      const levels = finish(
        riverWaterLevels(grid, samples, [5, 4, 3, 2, 1], 100)
      );
      const row = cellAt(grid, 11.001, 44.002)!;
      expect(levels[row]).toBeCloseTo(5, 0);
      const along = Array.from(
        levels.slice(row, cellAt(grid, 11.003, 44.002)!)
      );
      along.slice(1).forEach((level, i) => {
        expect(level).toBeLessThanOrEqual(along[i]);
        expect(along[i] - level).toBeLessThan(0.7);
      });
    });
  });

  it("packs thresholds and depths into pixels", function () {
    const pixels = finish(
      floodPixels(
        {
          threshold: Float32Array.of(0, 5, 10, Infinity),
          level: Float32Array.of(1, 1, 1, 0)
        },
        [-2, 3, 11, 0],
        10
      )
    );
    const values = [0, 1, 2, 3].map((cell) => {
      const [r, g, b, a] = pixels.slice(cell * 4, cell * 4 + 4);
      expect(a).toBe(255);
      return [(r << 4) | (g >> 4), ((g & 15) << 8) | b];
    });
    expect(values).toEqual([
      [0, 1300],
      [2047, 800],
      [4094, 0],
      [4095, 0]
    ]);
  });

  describe("runInSlices", function () {
    function* work() {
      for (let i = 0; i < 5; i++) yield;
      return "done";
    }

    it("runs to the end", async function () {
      expect(await runInSlices(work(), () => false)).toBe("done");
    });

    it("stops when cancelled", async function () {
      expect(await runInSlices(work(), () => true, -1)).toBeUndefined();
    });
  });
});
