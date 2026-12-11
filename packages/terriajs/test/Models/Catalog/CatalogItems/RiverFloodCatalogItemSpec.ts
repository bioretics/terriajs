import { autorun, observable, runInAction, when } from "mobx";
import { http, passthrough } from "msw";
import TerrainProvider from "terriajs-cesium/Source/Core/TerrainProvider";
import GroundPrimitive from "terriajs-cesium/Source/Scene/GroundPrimitive";
import RiverFloodCatalogItem from "../../../../lib/Models/Catalog/CatalogItems/RiverFloodCatalogItem";
import CommonStrata from "../../../../lib/Models/Definition/CommonStrata";
import updateModelFromJson from "../../../../lib/Models/Definition/updateModelFromJson";
import {
  isNumeric,
  SelectableDimensionNumeric
} from "../../../../lib/Models/SelectableDimensions/SelectableDimensions";
import Terria from "../../../../lib/Models/Terria";
import {
  floodThreshold,
  floodUniforms,
  terrainFromHeights
} from "../../../Helpers/floodTesting";
import { worker } from "../../../mocks/browser";

const RIVER = 44;
const LEVEE = 44.001;
const PLAIN = 44.002;

function heightAt(longitude: number, latitude: number) {
  const bed = 40 - Math.min(0.01, Math.max(0, longitude - 11)) * 100;
  const offset = Math.abs(latitude - RIVER);
  if (offset < 0.0008) return bed;
  return offset < 0.0012 ? bed + 3 : bed - 2;
}

describe("RiverFloodCatalogItem", function () {
  let terria: Terria;
  let item: RiverFloodCatalogItem;

  beforeEach(function () {
    worker.use(http.get("*.DAC", () => passthrough()));
    terria = new Terria({ baseUrl: "./" });
    item = new RiverFloodCatalogItem("river", terria);
    item.setTrait(CommonStrata.definition, "url", "test/flood/river.geojson");
  });

  function useTerrain(
    terrain: () => TerrainProvider,
    isTerrainLoading = () => false
  ) {
    spyOnProperty(terria, "cesium").and.callFake(
      () =>
        ({
          terrainProvider: terrain(),
          isTerrainLoading: isTerrainLoading()
        }) as Terria["cesium"]
    );
  }

  function threshold(latitude: number, longitude = 11.005) {
    return floodThreshold(
      item.mapItems[0],
      item.rectangle,
      longitude,
      latitude
    );
  }

  function riseDimension() {
    return item.selectableDimensions.find(
      (dim) => dim.id === "waterRise"
    ) as SelectableDimensionNumeric;
  }

  it("sets its rectangle around the area it can flood, so it can be zoomed to", async function () {
    (await item.loadMapItems()).throwIfError();
    const { west, south, east, north } = item.rectangle;
    expect(west!).toBeLessThan(11);
    expect(east!).toBeGreaterThan(11.01);
    expect(south!).toBeLessThan(44);
    expect(north!).toBeGreaterThan(44);
    expect(east! - west!).toBeLessThan(0.03);
  });

  it("raises a readable error when the data has no lines", async function () {
    item.setTrait(
      CommonStrata.definition,
      "url",
      "test/flood/no-lines.geojson"
    );
    const result = await item.loadMapItems();
    expect(result.error?.highestImportanceError.message).toContain(
      "models.waterSurface.noRiverLine"
    );
  });

  it("shows no water, and says why, without 3D terrain", async function () {
    (await item.loadMapItems()).throwIfError();
    expect(item.mapItems).toEqual([]);
    expect(item.shortReport).toContain("models.waterSurface.noTerrain");
  });

  it("shows the 2D message in Leaflet", async function () {
    spyOnProperty(terria, "currentViewer").and.returnValue({
      type: "Leaflet"
    } as Terria["currentViewer"]);
    expect(item.shortReport).toContain("3dTypeIn2dMode");
  });

  it("exposes the water rise in the workbench, within its limits", function () {
    const dimension = riseDimension();
    expect(isNumeric(dimension)).toBeTrue();
    expect(dimension.max).toBe(10);
    dimension.setDimensionValue(CommonStrata.user, 4.5);
    expect(item.waterRise).toBe(4.5);
    riseDimension().setDimensionValue(CommonStrata.user, 50);
    expect(item.waterRise).toBe(10);
    riseDimension().setDimensionValue(CommonStrata.user, -2);
    expect(item.waterRise).toBe(0);
  });

  describe("with 3D terrain", function () {
    const terrain = terrainFromHeights(heightAt);

    it("floods the plain behind the levees only once the river rises over them", async function () {
      useTerrain(() => terrain);
      (await item.loadMapItems()).throwIfError();
      expect(item.mapItems.length).toBe(1);
      expect(item.shortReport).toBeUndefined();
      expect(threshold(RIVER)).toBeLessThan(0.5);
      expect(threshold(LEVEE)).toBeCloseTo(3, 0);
      expect(threshold(PLAIN)).toBeGreaterThan(2.5);
      expect(threshold(PLAIN)).toBeLessThan(3.5);
    });

    it("keeps the water within the half width", async function () {
      useTerrain(() => terrainFromHeights(() => 10));
      item.setTrait(CommonStrata.definition, "halfWidth", 200);
      (await item.loadMapItems()).throwIfError();
      expect(threshold(44.0015)).toBe(0);
      expect(threshold(44.0015, item.rectangle.west! + 0.0001)).toBeUndefined();
    });

    it("uses known water levels instead of the terrain's profile", async function () {
      useTerrain(() => terrain);
      updateModelFromJson(item, CommonStrata.definition, {
        terrainHeightReference: "orthometric",
        waterLevels: [
          { longitude: 11, latitude: 44, height: 41 },
          { longitude: 11.01, latitude: 44, height: 40 }
        ]
      }).throwIfError();
      (await item.loadMapItems()).throwIfError();
      expect(threshold(RIVER)).toBe(0);
      expect(threshold(PLAIN)).toBeCloseTo(2, 0);
    });

    it("changes the water rise without working out the flood again", async function () {
      useTerrain(() => terrain);
      const stop = autorun(() => item.mapItems);
      (await item.loadMapItems()).throwIfError();
      const before = item.mapItems[0];
      item.setTrait(CommonStrata.user, "waterRise", 3);
      item.setTrait(CommonStrata.user, "opacity", 0.4);
      item.setTrait(CommonStrata.user, "show", false);
      expect(item.mapItems[0]).toBe(before);
      expect(floodUniforms(before).waterRise).toBe(3);
      expect(floodUniforms(before).opacity).toBe(0.4);
      expect((before as unknown as GroundPrimitive).show).toBeFalse();
      stop();
    });

    it("waits for the terrain to load", async function () {
      const loading = observable.box(true);
      useTerrain(
        () => terrain,
        () => loading.get()
      );
      const loaded = item.loadMapItems();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(item.mapItems).toEqual([]);
      runInAction(() => loading.set(false));
      (await loaded).throwIfError();
      expect(item.mapItems.length).toBe(1);
    });

    it("simulates the flood again when the terrain changes", async function () {
      const current = observable.box(terrain, { deep: false });
      useTerrain(() => current.get());
      const stop = autorun(() => item.mapItems);
      (await item.loadMapItems()).throwIfError();
      const before = item.mapItems[0];
      expect(threshold(PLAIN)).toBeGreaterThan(2.5);

      runInAction(() => current.set(terrainFromHeights(() => 10)));
      (await item.loadMapItems()).throwIfError();
      expect(item.mapItems[0]).not.toBe(before);
      expect(threshold(PLAIN)).toBe(0);
      stop();
    });

    it("stops when it's removed from the map, and starts again when it's added back", async function () {
      useTerrain(() => terrain);
      const stop = autorun(() => item.mapItems);
      const loaded = item.loadMapItems();
      await when(() => !!item.shortReport?.includes("simulating"));
      stop();
      await loaded;
      expect(item.mapItems).toEqual([]);

      const stopAgain = autorun(() => item.mapItems);
      (await item.loadMapItems()).throwIfError();
      expect(item.mapItems.length).toBe(1);
      stopAgain();
    });

    it("makes a new primitive for a new viewer, as the old viewer destroys its own", async function () {
      const viewer = observable.box<unknown>(
        { terrainProvider: terrain, isTerrainLoading: false },
        { deep: false }
      );
      spyOnProperty(terria, "cesium").and.callFake(
        () => viewer.get() as Terria["cesium"]
      );
      const stop = autorun(() => item.mapItems);
      (await item.loadMapItems()).throwIfError();
      const before = item.mapItems[0];
      runInAction(() => viewer.set(undefined));
      expect(item.mapItems).toEqual([]);
      runInAction(() =>
        viewer.set({ terrainProvider: terrain, isTerrainLoading: false })
      );
      expect(item.mapItems.length).toBe(1);
      expect(item.mapItems[0]).not.toBe(before);
      stop();
    });
  });
});
