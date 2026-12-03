import { override } from "mobx";
import Cartesian2 from "terriajs-cesium/Source/Core/Cartesian2";
import Entity from "terriajs-cesium/Source/DataSources/Entity";
import isDefined from "../Core/isDefined";
import Model from "../Models/Definition/Model";
import TerriaFeature from "../Models/Feature/Feature";
import GltfCatalogItemTraits from "../Traits/TraitsClasses/GltfCatalogItemTraits";
import AbstractConstructor from "../Core/AbstractConstructor";
import GltfMixin from "./GltfMixin";

type BaseType = Model<GltfCatalogItemTraits> & GltfMixin.Instance;

function resolveEntityFromPick(pickResult: unknown): Entity | undefined {
  if (pickResult instanceof Entity) {
    return pickResult;
  }
  const id = (pickResult as { id?: unknown })?.id;
  if (id instanceof Entity) {
    return id;
  }
  return undefined;
}

function GltfFeatureInfoMixin<T extends AbstractConstructor<BaseType>>(
  Base: T
) {
  abstract class GltfFeatureInfoMixin extends Base {
    get hasGltfFeatureInfoMixin() {
      return true;
    }

    @override
    get mapItems() {
      const items = super.mapItems;
      if (items.length > 0) {
        (this.modelEntity as Entity & { _catalogItem?: unknown })._catalogItem =
          this;
      }
      return items;
    }

    /**
     * Property bag for Feature Info: only `featureInfoProperties` when set in the catalog.
     */
    protected gltfFeatureInfoProperties(): Record<string, unknown> {
      const configured = this.featureInfoProperties;
      if (!isDefined(configured) || typeof configured !== "object") {
        return {};
      }
      return { ...(configured as Record<string, unknown>) };
    }

    buildFeatureFromPickResult(
      _screenPosition: Cartesian2 | undefined,
      pickResult: unknown
    ): TerriaFeature | undefined {
      if (this.allowFeaturePicking === false) {
        return undefined;
      }
      const entity = resolveEntityFromPick(pickResult);
      if (!isDefined(entity)) {
        return undefined;
      }
      const dataSource = this.mapItems[0];
      if (!dataSource?.entities.contains(entity)) {
        return undefined;
      }

      return new TerriaFeature({
        name: this.name ?? "glTF model",
        properties: this.gltfFeatureInfoProperties()
      });
    }
  }

  return GltfFeatureInfoMixin;
}

export default GltfFeatureInfoMixin;
