import i18next from "i18next";
import { makeObservable, runInAction } from "mobx";
import Cartographic from "terriajs-cesium/Source/Core/Cartographic";
import sampleTerrainMostDetailed from "terriajs-cesium/Source/Core/sampleTerrainMostDetailed";
import filterOutUndefined from "../../../Core/filterOutUndefined";
import loadJson from "../../../Core/loadJson";
import TerriaError from "../../../Core/TerriaError";
import {
  cellAt,
  createFloodGrid,
  riverWaterLevels,
  runInSlices
} from "../../../Core/water/floodGrid";
import {
  downstreamProfile,
  linesFromGeoJson,
  METRES_PER_DEGREE,
  metresPerDegreeLongitude,
  profilesFromLevels,
  resampleLine
} from "../../../Core/water/waterSurface";
import UrlMixin from "../../../ModelMixins/UrlMixin";
import WaterSurfaceMixin, {
  FloodSourceLoader
} from "../../../ModelMixins/WaterSurfaceMixin";
import { RectangleTraits } from "../../../Traits/TraitsClasses/MappableTraits";
import RiverFloodCatalogItemTraits from "../../../Traits/TraitsClasses/RiverFloodCatalogItemTraits";
import CommonStrata from "../../Definition/CommonStrata";
import createStratumInstance from "../../Definition/createStratumInstance";
import CreateModel from "../../Definition/CreateModel";
import { ModelConstructorParameters } from "../../Definition/Model";
import proxyCatalogItemUrl from "../proxyCatalogItemUrl";

export default class RiverFloodCatalogItem extends UrlMixin(
  WaterSurfaceMixin(CreateModel(RiverFloodCatalogItemTraits))
) {
  static readonly type = "river-flood";

  constructor(...args: ModelConstructorParameters) {
    super(...args);
    makeObservable(this);
  }

  get type() {
    return RiverFloodCatalogItem.type;
  }

  protected async loadFloodSource(): Promise<FloodSourceLoader> {
    const { url, sampleSpacing, halfWidth, cellSize } = this;
    const levels = filterOutUndefined(
      this.waterLevels.map(({ longitude, latitude, height }) =>
        longitude !== undefined &&
        latitude !== undefined &&
        height !== undefined
          ? { longitude, latitude, height }
          : undefined
      )
    );
    const lines = url
      ? linesFromGeoJson(await loadJson(proxyCatalogItemUrl(this, url)))
          .filter((line) => line.length > 1)
          .map((line) => resampleLine(line, sampleSpacing))
      : [];
    if (lines.length === 0) {
      throw new TerriaError({
        title: i18next.t(($) => $.models.waterSurface.errorTitle),
        message: i18next.t(($) => $.models.waterSurface.noRiverLine),
        importance: 1
      });
    }

    const samples = lines.flat();
    const longitudes = samples.map((s) => s.longitude);
    const latitudes = samples.map((s) => s.latitude);
    const south = Math.min(...latitudes);
    const north = Math.max(...latitudes);
    const marginY = halfWidth / METRES_PER_DEGREE;
    const marginX = halfWidth / metresPerDegreeLongitude(north);
    const extent = {
      west: Math.min(...longitudes) - marginX,
      south: south - marginY,
      east: Math.max(...longitudes) + marginX,
      north: north + marginY
    };
    runInAction(() =>
      this.setTrait(
        CommonStrata.defaults,
        "rectangle",
        createStratumInstance(RectangleTraits, extent)
      )
    );

    return async (terrain, isCancelled) => {
      const toPositions = (points: { longitude: number; latitude: number }[]) =>
        points.map((p) => Cartographic.fromDegrees(p.longitude, p.latitude));
      const seaLevels = await this.meanSeaLevelHeights(toPositions(levels));
      const known = profilesFromLevels(
        lines,
        levels.map((l, i) => ({ ...l, height: l.height + seaLevels[i] }))
      );
      const profiles = await Promise.all(
        lines.map(
          async (line, i) =>
            known[i] ??
            downstreamProfile(
              (await sampleTerrainMostDetailed(terrain, toPositions(line))).map(
                (position) => position.height
              )
            )
        )
      );
      const grid = createFloodGrid(extent, cellSize);
      const water = await runInSlices(
        riverWaterLevels(grid, samples, profiles.flat(), halfWidth),
        isCancelled
      );
      return (
        water && {
          grid,
          water,
          seeds: filterOutUndefined(
            samples.map((s) => cellAt(grid, s.longitude, s.latitude))
          ),
          carryLevel: true
        }
      );
    };
  }
}
