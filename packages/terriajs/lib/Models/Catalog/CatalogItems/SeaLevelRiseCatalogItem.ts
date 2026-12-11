import i18next from "i18next";
import { computed, makeObservable } from "mobx";
import Cartographic from "terriajs-cesium/Source/Core/Cartographic";
import TerriaError from "../../../Core/TerriaError";
import timeout from "../../../Core/timeout";
import {
  cellLatitude,
  cellLongitude,
  createFloodGrid,
  edgeCells
} from "../../../Core/water/floodGrid";
import WaterSurfaceMixin, {
  FloodSourceLoader
} from "../../../ModelMixins/WaterSurfaceMixin";
import SeaLevelRiseCatalogItemTraits from "../../../Traits/TraitsClasses/SeaLevelRiseCatalogItemTraits";
import CommonStrata from "../../Definition/CommonStrata";
import CreateModel from "../../Definition/CreateModel";
import { ModelConstructorParameters } from "../../Definition/Model";

const ROWS_AT_ONCE = 16;

export default class SeaLevelRiseCatalogItem extends WaterSurfaceMixin(
  CreateModel(SeaLevelRiseCatalogItemTraits)
) {
  static readonly type = "sea-level-rise";

  constructor(...args: ModelConstructorParameters) {
    super(...args);
    makeObservable(this);
    this.setTrait(CommonStrata.defaults, "maximumWaterRise", 5);
  }

  get type() {
    return SeaLevelRiseCatalogItem.type;
  }

  @computed
  private get area() {
    const { west, south, east, north } = this.rectangle;
    return west !== undefined &&
      south !== undefined &&
      east !== undefined &&
      north !== undefined
      ? { west, south, east, north }
      : undefined;
  }

  protected async loadFloodSource(): Promise<FloodSourceLoader> {
    const { area, cellSize, seaSides, seaLevelHeight } = this;
    if (area === undefined) {
      throw new TerriaError({
        title: i18next.t(($) => $.models.waterSurface.errorTitle),
        message: i18next.t(($) => $.models.waterSurface.noSeaArea),
        importance: 1
      });
    }

    const grid = createFloodGrid(area, cellSize);
    return async (_terrain, isCancelled) => {
      const water = new Float32Array(grid.columns * grid.rows);
      if (seaLevelHeight !== undefined) {
        water.fill(seaLevelHeight);
      } else {
        for (let row = 0; row < grid.rows; row++) {
          const latitude = cellLatitude(grid, row);
          const positions = Array.from({ length: grid.columns }, (_, column) =>
            Cartographic.fromDegrees(cellLongitude(grid, column), latitude)
          );
          water.set(
            await this.meanSeaLevelHeights(positions),
            row * grid.columns
          );
          if (row % ROWS_AT_ONCE === 0) await timeout(0);
          if (isCancelled()) return undefined;
        }
      }
      return { grid, water, seeds: edgeCells(grid, seaSides) };
    };
  }
}
