import i18next from "i18next";
import { autorun, computed, makeObservable, override } from "mobx";
import Cartesian3 from "terriajs-cesium/Source/Core/Cartesian3";
import Matrix3 from "terriajs-cesium/Source/Core/Matrix3";
import Matrix4 from "terriajs-cesium/Source/Core/Matrix4";
import HeadingPitchRoll from "terriajs-cesium/Source/Core/HeadingPitchRoll";
import Quaternion from "terriajs-cesium/Source/Core/Quaternion";
import Transforms from "terriajs-cesium/Source/Core/Transforms";
import ConstantPositionProperty from "terriajs-cesium/Source/DataSources/ConstantPositionProperty";
import ConstantProperty from "terriajs-cesium/Source/DataSources/ConstantProperty";
import CustomDataSource from "terriajs-cesium/Source/DataSources/CustomDataSource";
import Entity from "terriajs-cesium/Source/DataSources/Entity";
import ModelGraphics from "terriajs-cesium/Source/DataSources/ModelGraphics";
import BoundingSphereState from "terriajs-cesium/Source/DataSources/BoundingSphereState";
import Axis from "terriajs-cesium/Source/Scene/Axis";
import HeightReference from "terriajs-cesium/Source/Scene/HeightReference";
import AbstractConstructor from "../Core/AbstractConstructor";
import pollToPromise from "../Core/pollToPromise";
import runLater from "../Core/runLater";
import proxyCatalogItemUrl from "../Models/Catalog/proxyCatalogItemUrl";
import Model from "../Models/Definition/Model";
import GltfTraits from "../Traits/TraitsClasses/GltfTraits";
import CatalogMemberMixin from "./CatalogMemberMixin";
import GlobeClippingMixin from "./GlobeClippingMixin";
import MappableMixin from "./MappableMixin";
import ShadowMixin from "./ShadowMixin";
import Resource from "terriajs-cesium/Source/Core/Resource";
import BoundingSphere from "terriajs-cesium/Source/Core/BoundingSphere";
import { SelectableDimension } from "../Models/SelectableDimensions/SelectableDimensions";
import RepositionableMixin, {
  RepositionReadiness
} from "./RepositionableMixin";

type BaseType = Model<GltfTraits>;

export interface GltfTransformationJson {
  origin: {
    latitude?: number;
    longitude?: number;
    height?: number;
  };
  rotation: {
    heading?: number;
    pitch?: number;
    roll?: number;
  };
  scale?: number;
}

function getEstimatedRepositioningBoundingSphere(
  item: InstanceType<ReturnType<typeof GltfMixin>>,
  anchor: Cartesian3
): BoundingSphere {
  const scale = Math.max(item.scale ?? 1, 1);
  const { heading = 0, pitch = 0, roll = 0 } = item.rotation;
  const hpr = HeadingPitchRoll.fromDegrees(heading, pitch, roll);
  const fixedFrame = Transforms.headingPitchRollToFixedFrame(anchor, hpr);
  const rotation = Matrix4.getRotation(fixedFrame, new Matrix3());
  const half = scale * 0.5;
  const localCenter = new Cartesian3(half, half, half);
  const worldOffset = Matrix3.multiplyByVector(
    rotation,
    localCenter,
    new Cartesian3()
  );
  const center = Cartesian3.add(anchor, worldOffset, new Cartesian3());
  const radius = scale * (Math.sqrt(3) * 0.5);
  return new BoundingSphere(center, radius);
}

function expandBoundingSphereForAnchor(
  sphere: BoundingSphere,
  anchor: Cartesian3
): BoundingSphere {
  const anchorOffset = Cartesian3.distance(anchor, sphere.center);
  const radius = Math.max(sphere.radius + anchorOffset, sphere.radius, 1);
  return new BoundingSphere(Cartesian3.clone(sphere.center), radius);
}

function GltfMixin<T extends AbstractConstructor<BaseType>>(Base: T) {
  abstract class GltfMixin extends RepositionableMixin(
    GlobeClippingMixin(ShadowMixin(CatalogMemberMixin(MappableMixin(Base))))
  ) {
    // Create stable instances of DataSource and Entity instead
    // of generating a new one each time the traits change and mobx recomputes.
    // This vastly improves the performance.
    //
    // Note that these are private instances and must not be modified outside the Mixin
    private readonly _dataSource = new CustomDataSource("glTF Model");
    private readonly _modelEntity = new Entity({ name: "glTF Model Entity" });
    private _globeClippingMeasurementToken = 0;
    private _globeClippingMeasurementDisposer: (() => void) | undefined;
    private _disposed = false;
    constructor(...args: any[]) {
      super(...args);
      makeObservable(this);
      runLater(() => {
        if (this._disposed) {
          return;
        }
        this._globeClippingMeasurementDisposer = autorun(() =>
          this.measureGlobeClippingBoundingSphere()
        );
      });
    }

    dispose() {
      super.dispose();
      this._disposed = true;
      this._globeClippingMeasurementToken++;
      this._globeClippingMeasurementDisposer?.();
      this._globeClippingMeasurementDisposer = undefined;
    }

    get hasGltfMixin() {
      return true;
    }

    @override
    get disableZoomTo() {
      const { latitude, longitude, height } = this.origin;
      return (
        latitude === undefined ||
        longitude === undefined ||
        height === undefined
      );
    }

    @computed
    get cesiumUpAxis() {
      if (this.upAxis === undefined) {
        return Axis.Y;
      }
      return Axis.fromName(this.upAxis);
    }

    @computed
    get cesiumForwardAxis() {
      if (this.forwardAxis === undefined) {
        return Axis.Z;
      }
      return Axis.fromName(this.forwardAxis);
    }

    @computed
    private get cesiumHeightReference() {
      const heightReference: HeightReference =
        HeightReference[this.heightReference as keyof typeof HeightReference] ||
        HeightReference.NONE;
      return heightReference;
    }

    @computed
    get cesiumPosition(): Cartesian3 {
      if (
        this.origin !== undefined &&
        this.origin.longitude !== undefined &&
        this.origin.latitude !== undefined &&
        this.origin.height !== undefined
      ) {
        return Cartesian3.fromDegrees(
          this.origin.longitude,
          this.origin.latitude,
          this.origin.height
        );
      } else {
        return Cartesian3.ZERO;
      }
    }

    /**
     * Returns the orientation of the model in the ECEF frame
     */
    @computed
    get cesiumRotation(): Quaternion {
      const { heading = 0, pitch = 0, roll = 0 } = this.rotation;
      const hpr = HeadingPitchRoll.fromDegrees(heading, pitch, roll);
      const rotation = Transforms.headingPitchRollQuaternion(
        this.cesiumPosition,
        hpr
      );
      return rotation;
    }

    @computed
    get transformationJson(): GltfTransformationJson {
      return {
        origin: {
          latitude: this.origin.latitude,
          longitude: this.origin.longitude,
          height: this.origin.height
        },
        rotation: {
          heading: this.rotation.heading,
          pitch: this.rotation.pitch,
          roll: this.rotation.roll
        },
        scale: this.scale
      };
    }

    protected abstract get gltfModelUrl(): string | Resource | undefined;

    @computed
    private get modelGraphics() {
      if (this.gltfModelUrl === undefined) {
        return undefined;
      }

      const url = this.gltfModelUrl;

      const options = {
        uri: new ConstantProperty(
          typeof url === "string" ? proxyCatalogItemUrl(this, url) : url
        ),
        upAxis: new ConstantProperty(this.cesiumUpAxis),
        forwardAxis: new ConstantProperty(this.cesiumForwardAxis),
        scale: new ConstantProperty(this.scale !== undefined ? this.scale : 1),
        shadows: new ConstantProperty(this.cesiumShadows),
        heightReference: new ConstantProperty(this.cesiumHeightReference)
      };
      return new ModelGraphics(options);
    }

    protected forceLoadMetadata(): Promise<void> {
      return Promise.resolve();
    }

    protected forceLoadMapItems(): Promise<void> {
      return Promise.resolve();
    }

    @override
    get shortReport(): string | undefined {
      if (this.terria.currentViewer.type === "Leaflet") {
        return i18next.t(($) => $.models.commonModelErrors["3dTypeIn2dMode"]);
      }
      return super.shortReport;
    }

    get globeClippingBoundingSphere(): BoundingSphere | undefined {
      return this.measuredGlobeClippingBoundingSphere;
    }

    private measureGlobeClippingBoundingSphere() {
      const token = ++this._globeClippingMeasurementToken;
      this.setMeasuredGlobeClippingBoundingSphere(undefined);
      if (
        !this.globeClippingEnabled ||
        !this.show ||
        !this.terria.workbench.contains(this)
      ) {
        return;
      }

      const modelGraphics = this.modelGraphics;
      const position = this.cesiumPosition;
      const cesium = this.terria.cesium;
      if (
        cesium === undefined ||
        modelGraphics === undefined ||
        position.equals(Cartesian3.ZERO)
      ) {
        return;
      }

      const entity = this.modelEntity;
      const measured = new BoundingSphere();
      pollToPromise(
        () => {
          if (token !== this._globeClippingMeasurementToken) {
            return true;
          }
          let state: BoundingSphereState;
          try {
            state = (cesium.dataSourceDisplay as any).getBoundingSphere(
              entity,
              false,
              measured
            );
          } catch {
            return false;
          }
          if (state !== BoundingSphereState.DONE) {
            return false;
          }
          if (measured.radius > 0) {
            this.setMeasuredGlobeClippingBoundingSphere(
              BoundingSphere.clone(measured)
            );
          }
          return true;
        },
        { pollInterval: 200, timeout: 60000 }
      );
    }

    @computed
    get modelEntity(): Entity {
      const entity = this._modelEntity;
      entity.position = new ConstantPositionProperty(this.cesiumPosition);
      entity.orientation = new ConstantProperty(this.cesiumRotation);
      entity.model = this.modelGraphics;
      return entity;
    }

    /**
     * Returns a bounding sphere suitable for positioning a repositioning
     * editor around this model. Falls back to an origin-centered sphere while
     * Cesium is still loading the model asset.
     */
    getRepositioningBoundingSphere(
      cesium: import("../Models/Cesium").default
    ): BoundingSphere {
      const anchor = this.cesiumPosition;
      const estimated = getEstimatedRepositioningBoundingSphere(this, anchor);

      const globeClippingSphere = this.globeClippingBoundingSphere;
      if (globeClippingSphere && globeClippingSphere.radius > 0) {
        return expandBoundingSphereForAnchor(globeClippingSphere, anchor);
      }

      try {
        const measured = new BoundingSphere();
        const state = (cesium.dataSourceDisplay as any).getBoundingSphere(
          this.modelEntity,
          false,
          measured
        );
        if (state === BoundingSphereState.DONE && measured.radius > 0) {
          return expandBoundingSphereForAnchor(measured, anchor);
        }
        if (
          measured.radius > 0 &&
          Cartesian3.distance(measured.center, anchor) <
            Math.max(this.scale ?? 1, 1) * 0.05
        ) {
          return estimated;
        }
      } catch {
        // The model is still loading or its visualizer is unavailable.
      }
      return estimated;
    }

    getRepositioningReadiness(): RepositionReadiness {
      if (this.isLoadingMapItems) return { ready: false, reason: "loading" };
      const { latitude, longitude, height } = this.origin;
      if (
        latitude === undefined ||
        longitude === undefined ||
        height === undefined
      ) {
        return { ready: false, reason: "missingOrigin" };
      }
      const hasMapItem = this.mapItems.some(
        (mapItem) => mapItem.entities.values.length > 0
      );
      return hasMapItem
        ? { ready: true }
        : { ready: false, reason: "missingMapItem" };
    }

    @computed
    get mapItems() {
      const modelEntity = this.modelEntity;
      const modelGraphics = this.modelGraphics;
      const dataSource = this._dataSource;
      if (modelGraphics === undefined) {
        return [];
      }

      dataSource.show = this.show;
      if (modelGraphics) modelGraphics.show = new ConstantProperty(this.show);
      if (this.name) {
        dataSource.name = this.name;
        modelEntity.name = this.name;
      }
      if (!dataSource.entities.contains(modelEntity)) {
        dataSource.entities.add(modelEntity);
      }
      return [dataSource];
    }

    @override
    get selectableDimensions(): SelectableDimension[] {
      return [
        ...super.selectableDimensions,
        ...super.shadowDimensions,
        ...this.globeClippingSelectableDimensions
      ];
    }
  }

  return GltfMixin;
}

namespace GltfMixin {
  export interface Instance extends InstanceType<
    ReturnType<typeof GltfMixin>
  > {}
  export function isMixedInto(model: any): model is Instance {
    return model && model.hasGltfMixin;
  }
}

export default GltfMixin;
