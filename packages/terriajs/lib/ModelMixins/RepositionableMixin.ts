import Cesium3DTileset from "terriajs-cesium/Source/Scene/Cesium3DTileset";
import AbstractConstructor from "../Core/AbstractConstructor";
import { BaseModel } from "../Models/Definition/Model";

type BaseType = BaseModel;

export type RepositionReadinessReason =
  | "loading"
  | "missingMapItem"
  | "missingOrigin"
  | "missingCompositeChildren";

export type RepositionReadiness =
  | { ready: true }
  | { ready: false; reason: RepositionReadinessReason };

export function isReadyTileset(tileset: unknown): tileset is Cesium3DTileset {
  return (
    tileset instanceof Cesium3DTileset &&
    !tileset.isDestroyed() &&
    Number.isFinite(tileset.boundingSphere?.radius) &&
    (tileset.boundingSphere?.radius ?? 0) > 0
  );
}

export function getRepositionableLayerReadiness(
  item: BaseModel
): RepositionReadiness {
  if (RepositionableMixin.isMixedInto(item))
    return item.getRepositioningReadiness();
  return { ready: false, reason: "missingMapItem" };
}

function RepositionableMixin<T extends AbstractConstructor<BaseType>>(Base: T) {
  abstract class RepositionableMixin extends Base {
    get hasRepositionableMixin() {
      return true;
    }

    getRepositioningReadiness(): RepositionReadiness {
      return { ready: false, reason: "missingMapItem" };
    }
  }

  return RepositionableMixin;
}

namespace RepositionableMixin {
  export interface Instance extends InstanceType<
    ReturnType<typeof RepositionableMixin>
  > {
    readonly hasRepositionableMixin: true;
    readonly isLoadingMapItems: boolean;
    readonly mapItems: unknown[];
    readonly isRepositionable: boolean;
    getRepositioningReadiness(): RepositionReadiness;
  }

  export function isMixedInto(model: any): model is Instance {
    return model?.hasRepositionableMixin === true;
  }
}

export default RepositionableMixin;
