import i18next from "i18next";
import {
  autorun,
  computed,
  makeObservable,
  observable,
  onBecomeObserved,
  onBecomeUnobserved,
  override,
  reaction,
  runInAction,
  when
} from "mobx";
import Cartographic from "terriajs-cesium/Source/Core/Cartographic";
import TerrainProvider from "terriajs-cesium/Source/Core/TerrainProvider";
import GroundPrimitive from "terriajs-cesium/Source/Scene/GroundPrimitive";
import AbstractConstructor from "../Core/AbstractConstructor";
import filterOutUndefined from "../Core/filterOutUndefined";
import {
  floodCells,
  FloodGrid,
  floodPixels,
  runInSlices
} from "../Core/water/floodGrid";
import sampleTerrainGrid from "../Core/water/sampleTerrainGrid";
import createFloodPrimitive, {
  FloodImage
} from "../Map/Cesium/createFloodPrimitive";
import EarthGravityModel1996 from "../Map/Vector/EarthGravityModel1996";
import Model from "../Models/Definition/Model";
import { SelectableDimension } from "../Models/SelectableDimensions/SelectableDimensions";
import WaterSurfaceTraits from "../Traits/TraitsClasses/WaterSurfaceTraits";
import CatalogMemberMixin from "./CatalogMemberMixin";
import MappableMixin, { MapItem } from "./MappableMixin";
import geoidFile from "../../wwwroot/data/WW15MGH.DAC";

type BaseType = Model<WaterSurfaceTraits>;

const geoid = new EarthGravityModel1996(geoidFile);

export interface FloodSource {
  grid: FloodGrid;
  water: Float32Array;
  seeds: number[];
  carryLevel?: boolean;
}

export type FloodSourceLoader = (
  terrain: TerrainProvider,
  isCancelled: () => boolean
) => Promise<FloodSource | undefined>;

function drawFloodImage(
  { columns, rows }: FloodGrid,
  pixels: Uint8ClampedArray<ArrayBuffer>
) {
  const canvas = document.createElement("canvas");
  canvas.width = columns;
  canvas.height = rows;
  canvas
    .getContext("2d")!
    .putImageData(new ImageData(pixels, columns, rows), 0, 0);
  return canvas;
}

function WaterSurfaceMixin<T extends AbstractConstructor<BaseType>>(Base: T) {
  abstract class WaterSurfaceMixin extends CatalogMemberMixin(
    MappableMixin(Base)
  ) {
    @observable.ref
    private floodImage: FloodImage | undefined;

    @observable
    private progress: number | undefined;

    @observable
    private needsTerrain = false;

    private simulation = 0;
    private simulatedTerrain: TerrainProvider | undefined;
    private isSimulating = false;
    private wasInterrupted = false;
    private stopSyncing: (() => void) | undefined;

    constructor(...args: any[]) {
      super(...args);
      makeObservable(this);
      onBecomeObserved(this, "mapItems", () => this.startSyncing());
      onBecomeUnobserved(this, "mapItems", () => this.interrupt());
    }

    get hasWaterSurfaceMixin() {
      return true;
    }

    protected abstract loadFloodSource(): Promise<FloodSourceLoader>;

    private startSyncing() {
      if (this.stopSyncing) return;
      const stopTerrain = reaction(
        () => this.terrainInUse,
        (terrain) => {
          if (terrain && terrain !== this.simulatedTerrain) this.simulate();
        }
      );
      const stopPrimitive = autorun(() => this.updatePrimitive());
      this.stopSyncing = () => {
        stopTerrain();
        stopPrimitive();
      };
      if (this.wasInterrupted) this.simulate();
    }

    private interrupt() {
      this.stopSyncing?.();
      this.stopSyncing = undefined;
      this.wasInterrupted = this.isSimulating;
      this.simulation++;
    }

    private simulate() {
      this.wasInterrupted = false;
      this.loadMapItems(true).then((result) => result.raiseError(this.terria));
    }

    @computed
    private get terrainInUse(): TerrainProvider | undefined {
      const cesium = this.terria.cesium;
      return cesium && !cesium.isTerrainLoading
        ? cesium.terrainProvider
        : undefined;
    }

    protected async forceLoadMapItems(): Promise<void> {
      const simulation = ++this.simulation;
      const isCancelled = () => simulation !== this.simulation;
      this.isSimulating = true;
      try {
        await this.simulateFlood(
          Math.max(0.01, this.maximumWaterRise),
          await this.loadFloodSource(),
          isCancelled
        );
      } finally {
        if (!isCancelled()) {
          this.isSimulating = false;
          runInAction(() => (this.progress = undefined));
        }
      }
    }

    private async simulateFlood(
      maximumRise: number,
      loadSource: FloodSourceLoader,
      isCancelled: () => boolean
    ): Promise<void> {
      await when(() => !this.terria.cesium?.isTerrainLoading);
      if (isCancelled()) return;

      const terrain = this.terria.cesium?.terrainProvider;
      const hasTerrain = terrain?.availability !== undefined;
      this.simulatedTerrain = terrain;
      runInAction(() => {
        this.floodImage = undefined;
        this.needsTerrain = !hasTerrain;
        this.progress = hasTerrain ? 0 : undefined;
      });
      if (!hasTerrain) return;

      const source = await loadSource(terrain, isCancelled);
      if (!source || isCancelled()) return;
      const { grid, water, seeds, carryLevel } = source;
      const ground = await sampleTerrainGrid(
        terrain,
        grid,
        (cell) => !Number.isNaN(water[cell]),
        isCancelled,
        (fraction) =>
          runInAction(() => {
            if (!isCancelled()) this.progress = Math.floor(fraction * 100);
          })
      );
      if (!ground) return;

      const { columns, rows } = grid;
      const flood = await runInSlices(
        floodCells({
          columns,
          rows,
          terrain: ground,
          water,
          seeds,
          maximumRise,
          carryLevel
        }),
        isCancelled
      );
      const pixels =
        flood &&
        (await runInSlices(
          floodPixels(flood, ground, maximumRise),
          isCancelled
        ));
      if (!pixels || isCancelled()) return;
      const image = drawFloodImage(grid, pixels);
      runInAction(() => {
        this.floodImage = { grid, image, maximumRise };
      });
    }

    protected meanSeaLevelHeights(
      positions: Cartographic[]
    ): Promise<number[]> {
      return this.terrainHeightReference === "orthometric"
        ? Promise.resolve(positions.map(() => 0))
        : geoid
            .getHeights(positions)
            .then((heights) => heights.map(({ height }) => height));
    }

    @computed
    private get floodPrimitive(): GroundPrimitive | undefined {
      return this.floodImage && this.terria.cesium
        ? createFloodPrimitive(this.floodImage)
        : undefined;
    }

    private updatePrimitive() {
      const primitive = this.floodPrimitive;
      if (primitive === undefined) return;
      const { uniforms } = primitive.appearance.material;
      primitive.show = this.show;
      uniforms.opacity = this.opacity;
      uniforms.waterRise = this.waterRise;
      this.terria.currentViewer.notifyRepaintRequired();
    }

    @computed
    get mapItems(): MapItem[] {
      return filterOutUndefined([this.floodPrimitive]);
    }

    protected forceLoadMetadata(): Promise<void> {
      return Promise.resolve();
    }

    @override
    get shortReport(): string | undefined {
      if (this.terria.currentViewer.type === "Leaflet") {
        return i18next.t(($) => $.models.commonModelErrors["3dTypeIn2dMode"]);
      }
      if (this.needsTerrain) {
        return i18next.t(($) => $.models.waterSurface.noTerrain);
      }
      if (this.progress !== undefined) {
        return i18next.t(($) => $.models.waterSurface.simulating, {
          percent: this.progress
        });
      }
      return super.shortReport;
    }

    @override
    get selectableDimensions(): SelectableDimension[] {
      return [
        ...super.selectableDimensions,
        {
          type: "numeric",
          id: "waterRise",
          name: i18next.t(($) => $.models.waterSurface.waterRise),
          value: this.waterRise,
          min: 0,
          max: this.maximumWaterRise,
          setDimensionValue: (stratumId, value) => {
            if (value === undefined || !Number.isFinite(value)) return;
            runInAction(() =>
              this.setTrait(
                stratumId,
                "waterRise",
                Math.min(this.maximumWaterRise, Math.max(0, value))
              )
            );
          }
        }
      ];
    }
  }

  return WaterSurfaceMixin;
}

namespace WaterSurfaceMixin {
  export interface Instance extends InstanceType<
    ReturnType<typeof WaterSurfaceMixin>
  > {}
  export function isMixedInto(model: any): model is Instance {
    return model && model.hasWaterSurfaceMixin;
  }
}

export default WaterSurfaceMixin;
