import {
  downstreamProfile,
  linesFromGeoJson,
  profilesFromLevels,
  resampleLine
} from "../../../lib/Core/water/waterSurface";

const METRES_PER_DEGREE = (6371008.8 * Math.PI) / 180;

function isNonIncreasing(values: number[]) {
  return values.every((value, i) => i === 0 || value <= values[i - 1]);
}

describe("waterSurface", function () {
  describe("linesFromGeoJson", function () {
    it("collects LineStrings and MultiLineStrings and ignores other geometries", function () {
      const lines = linesFromGeoJson({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            geometry: {
              type: "LineString",
              coordinates: [
                [0, 0],
                [1, 1]
              ]
            }
          },
          {
            type: "Feature",
            geometry: {
              type: "MultiLineString",
              coordinates: [
                [
                  [2, 2],
                  [3, 3]
                ],
                [
                  [4, 4],
                  [5, 5]
                ]
              ]
            }
          },
          { type: "Feature", geometry: { type: "Point", coordinates: [0, 0] } }
        ]
      });
      expect(lines.length).toBe(3);
      expect(lines[2]).toEqual([
        [4, 4],
        [5, 5]
      ]);
    });

    it("returns no lines for anything that isn't GeoJSON", function () {
      expect(linesFromGeoJson(undefined)).toEqual([]);
      expect(linesFromGeoJson("river")).toEqual([]);
      expect(linesFromGeoJson({ type: "Topology" })).toEqual([]);
    });
  });

  describe("resampleLine", function () {
    const line: [number, number][] = [
      [11, 44],
      [11.005, 44],
      [11.01, 44]
    ];
    const length = 0.01 * METRES_PER_DEGREE * Math.cos((44 * Math.PI) / 180);

    it("places samples at a fixed spacing and keeps the last point", function () {
      const samples = resampleLine(line, 100);
      expect(samples.length).toBe(Math.floor(length / 100) + 2);
      expect(samples[0]).toEqual({ longitude: 11, latitude: 44, distance: 0 });
      expect(samples[1].distance).toBe(100);
      const last = samples[samples.length - 1];
      expect(last.longitude).toBe(11.01);
      expect(last.distance).toBeCloseTo(length, 6);
    });

    it("handles a single point", function () {
      expect(resampleLine([[11, 44]], 100)).toEqual([
        { longitude: 11, latitude: 44, distance: 0 }
      ]);
    });
  });

  describe("downstreamProfile", function () {
    it("removes spikes and never rises downstream", function () {
      const profile = downstreamProfile([10, 10, 25, 9, 9, 8, 8, 30, 7, 7], 3);
      expect(isNonIncreasing(profile)).toBeTrue();
      expect(profile[0]).toBe(10);
      expect(Math.max(...profile)).toBeLessThan(25);
      expect(profile[profile.length - 1]).toBe(7);
    });

    it("works out the flow direction from the heights", function () {
      const profile = downstreamProfile([7, 7, 8, 9, 30, 9, 10, 10], 3);
      expect(isNonIncreasing([...profile].reverse())).toBeTrue();
      expect(profile[profile.length - 1]).toBe(10);
    });

    it("isn't lowered downstream by a low outlier", function () {
      const heights = Array.from({ length: 200 }, (_, i) => 40 - i * 0.02);
      const clean = downstreamProfile(heights);
      for (let i = 60; i < 68; i++) heights[i] -= 15;
      const profile = downstreamProfile(heights);
      profile.forEach((height, i) =>
        expect(Math.abs(height - clean[i])).toBeLessThan(0.5)
      );
      expect(profile[199]).toBeCloseTo(clean[199], 6);
    });

    it("isn't held down by a stretch that the terrain shows too low", function () {
      const heights = [
        [40, 60],
        [28, 100],
        [32, 100],
        [24, 60]
      ].flatMap(([height, count]) => new Array<number>(count).fill(height));
      const profile = downstreamProfile(heights);
      expect(isNonIncreasing(profile)).toBeTrue();
      expect(profile[0]).toBe(40);
      expect(profile[160]).toBeCloseTo(30, 0);
      expect(profile[319]).toBe(24);
    });

    it("keeps a profile at height 0", function () {
      expect(downstreamProfile([1, 0, 0, 0, 0], 1)).toEqual([1, 0, 0, 0, 0]);
    });

    it("fills in failed terrain samples", function () {
      const profile = downstreamProfile(
        [10, NaN, 9, undefined as unknown as number, 8],
        3
      );
      expect(profile.every(Number.isFinite)).toBeTrue();
      expect(isNonIncreasing(profile)).toBeTrue();
    });

    it("returns zero heights when there is no terrain at all", function () {
      expect(downstreamProfile([NaN, NaN])).toEqual([0, 0]);
    });
  });

  describe("profilesFromLevels", function () {
    const samples = [0, 1, 2, 3, 4].map((i) => ({
      longitude: 11 + i * 0.001,
      latitude: 44,
      distance: i * 80
    }));

    it("interpolates along the river between known levels", function () {
      const [profile] = profilesFromLevels(
        [samples],
        [
          { longitude: 11.003, latitude: 44.0001, height: 4 },
          { longitude: 11.001, latitude: 44, height: 8 }
        ]
      );
      expect(profile).toEqual([8, 8, 6, 4, 4]);
    });

    it("leaves out rivers without known levels", function () {
      const other = samples.map((s) => ({ ...s, latitude: 45 }));
      const profiles = profilesFromLevels(
        [samples, other],
        [{ longitude: 11, latitude: 45, height: 3 }]
      );
      expect(profiles[0]).toBeUndefined();
      expect(profiles[1]).toEqual([3, 3, 3, 3, 3]);
    });
  });
});
