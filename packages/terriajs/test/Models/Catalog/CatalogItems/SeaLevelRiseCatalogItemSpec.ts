import { http, passthrough } from "msw";
import SeaLevelRiseCatalogItem from "../../../../lib/Models/Catalog/CatalogItems/SeaLevelRiseCatalogItem";
import CommonStrata from "../../../../lib/Models/Definition/CommonStrata";
import updateModelFromJson from "../../../../lib/Models/Definition/updateModelFromJson";
import { SelectableDimensionNumeric } from "../../../../lib/Models/SelectableDimensions/SelectableDimensions";
import Terria from "../../../../lib/Models/Terria";
import {
  floodThreshold,
  terrainFromHeights
} from "../../../Helpers/floodTesting";
import { worker } from "../../../mocks/browser";

const SEA = 12.295;
const RECLAIMED_LAND = 12.283;
const WEST_EDGE = 12.2801;

function heightAt(longitude: number) {
  if (longitude > 12.293) return -5;
  return longitude > 12.29 ? 2 : -1;
}

describe("SeaLevelRiseCatalogItem", function () {
  let item: SeaLevelRiseCatalogItem;

  beforeEach(function () {
    worker.use(http.get("*.DAC", () => passthrough()));
    item = new SeaLevelRiseCatalogItem("sea", new Terria({ baseUrl: "./" }));
    updateModelFromJson(item, CommonStrata.definition, {
      rectangle: { west: 12.28, south: 44.4, east: 12.3, north: 44.405 },
      seaSides: ["east"],
      terrainHeightReference: "orthometric"
    }).throwIfError();
  });

  function useTerrain(seaLevel = 0) {
    spyOnProperty(item.terria, "cesium").and.returnValue({
      terrainProvider: terrainFromHeights(
        (longitude) => heightAt(longitude) + seaLevel
      ),
      isTerrainLoading: false
    } as Terria["cesium"]);
  }

  function threshold(longitude: number) {
    return floodThreshold(item.mapItems[0], item.rectangle, longitude, 44.4025);
  }

  it("leaves land below sea level dry until the sea rises over the dunes", async function () {
    useTerrain();
    (await item.loadMapItems()).throwIfError();
    expect(threshold(SEA)).toBe(0);
    expect(threshold(RECLAIMED_LAND)).toBeCloseTo(2, 2);
    expect(threshold(WEST_EDGE)).toBeCloseTo(2, 2);
  });

  it("lets the sea in from every side by default", async function () {
    useTerrain();
    item.setTrait(CommonStrata.definition, "seaSides", undefined);
    (await item.loadMapItems()).throwIfError();
    expect(threshold(RECLAIMED_LAND)).toBe(0);
  });

  it("uses the EGM96 geoid as mean sea level for ellipsoidal terrain", async function () {
    useTerrain(39.98);
    item.setTrait(
      CommonStrata.definition,
      "terrainHeightReference",
      "ellipsoid"
    );
    (await item.loadMapItems()).throwIfError();
    expect(threshold(SEA)).toBe(0);
    expect(threshold(RECLAIMED_LAND)).toBeGreaterThan(1.9);
    expect(threshold(RECLAIMED_LAND)).toBeLessThan(2.1);
  });

  it("lets the sea level be overridden", async function () {
    useTerrain(7);
    item.setTrait(CommonStrata.definition, "seaLevelHeight", 8);
    (await item.loadMapItems()).throwIfError();
    expect(threshold(RECLAIMED_LAND)).toBeCloseTo(1, 2);
  });

  it("shows no water, and says why, without 3D terrain", async function () {
    (await item.loadMapItems()).throwIfError();
    expect(item.mapItems).toEqual([]);
    expect(item.shortReport).toContain("models.waterSurface.noTerrain");
  });

  it("limits the rise to 5 m by default", function () {
    const dimension = item.selectableDimensions.find(
      (dim) => dim.id === "waterRise"
    ) as SelectableDimensionNumeric;
    expect(dimension.max).toBe(5);
  });

  it("raises a readable error without an area", async function () {
    const empty = new SeaLevelRiseCatalogItem("empty", new Terria());
    const result = await empty.loadMapItems();
    expect(result.error?.highestImportanceError.message).toContain(
      "models.waterSurface.noSeaArea"
    );
  });
});
