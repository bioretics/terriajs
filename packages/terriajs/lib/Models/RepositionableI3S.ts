import Matrix3 from "terriajs-cesium/Source/Core/Matrix3";
import Matrix4 from "terriajs-cesium/Source/Core/Matrix4";
import Cartesian3 from "terriajs-cesium/Source/Core/Cartesian3";
import HeadingPitchRoll from "terriajs-cesium/Source/Core/HeadingPitchRoll";
import Quaternion from "terriajs-cesium/Source/Core/Quaternion";
import Transforms from "terriajs-cesium/Source/Core/Transforms";
import I3SDataProvider from "terriajs-cesium/Source/Scene/I3SDataProvider";
import Cesium3DTileset from "terriajs-cesium/Source/Scene/Cesium3DTileset";
import I3SCatalogItem from "./Catalog/CatalogItems/I3SCatalogItem";
import HeadingPitchRollTraits from "../Traits/TraitsClasses/HeadingPitchRollTraits";
import LatLonHeightTraits from "../Traits/TraitsClasses/LatLonHeightTraits";
import createRepositionableBoxDrawing from "./createRepositionableBoxDrawing";
import Cesium from "./Cesium";
import CommonStrata from "./Definition/CommonStrata";
import updateModelFromJson from "./Definition/updateModelFromJson";
import RepositionableLayer, {
  RepositionableLayerAdapter,
  getDefaultTrait
} from "./RepositionableLayer";
interface TransformationSnapshot {
  latitude?: number;
  longitude?: number;
  height?: number;
  heading?: number;
  pitch?: number;
  roll?: number;
  scale?: number;
}

export function refreshI3SModelMatrixFromTraits(item: I3SCatalogItem) {
  const wasEditing = item.isRepositioningEditActive;
  try {
    if (wasEditing) item.setRepositioningEditActive(false);
    // I3SCatalogItem applies the effective origin, rotation, and scale traits
    // to provider matrices while repositioning is inactive.
    void item.mapItems;
  } finally {
    if (wasEditing) item.setRepositioningEditActive(true);
  }
}

function editorRotation(item: I3SCatalogItem, center: Cartesian3) {
  return Transforms.headingPitchRollQuaternion(
    center,
    HeadingPitchRoll.fromDegrees(
      item.rotation.heading ?? 0,
      item.rotation.pitch ?? 0,
      item.rotation.roll ?? 0
    )
  );
}

function commitEditorTransformToTraits(
  item: I3SCatalogItem,
  editorTransform: Matrix4
) {
  const position = Matrix4.getTranslation(editorTransform, new Cartesian3());
  LatLonHeightTraits.setFromCartesian(item.origin, CommonStrata.user, position);
  const hpr = Transforms.fixedFrameToHeadingPitchRoll(editorTransform);
  HeadingPitchRollTraits.setFromHeadingPitchRoll(
    item.rotation,
    CommonStrata.user,
    hpr
  );
}

export default class RepositionableI3S extends RepositionableLayer<
  TransformationSnapshot,
  I3SCatalogItem
> {
  private constructor(
    item: I3SCatalogItem,
    cesium: Cesium,
    tilesets: Cesium3DTileset[],
    center: Cartesian3
  ) {
    const buildEditorState = (editorCenter: Cartesian3) => {
      const rotation = editorRotation(item, editorCenter);
      const radius = Math.max(item.boundingSphere?.radius ?? 1, 1);
      return {
        initialEditorCenter: Cartesian3.clone(editorCenter),
        initialTilesetRotation: rotation,
        editorTransform: Matrix4.fromTranslationQuaternionRotationScale(
          editorCenter,
          rotation,
          new Cartesian3(radius, radius, radius)
        )
      };
    };

    const sessionStartMatrices = tilesets.map((tileset) =>
      Matrix4.clone(tileset.modelMatrix)
    );
    let previewBaselineMatrices = sessionStartMatrices.map((matrix) =>
      Matrix4.clone(matrix)
    );
    const initialEditor = buildEditorState(center);
    let initialEditorCenter = initialEditor.initialEditorCenter;
    let initialTilesetRotation = initialEditor.initialTilesetRotation;
    const boxDrawing = createRepositionableBoxDrawing(
      cesium,
      initialEditor.editorTransform
    );

    const restoreTilesetMatrices = (matrices: Matrix4[]) => {
      tilesets.forEach((tileset, index) => {
        tileset.modelMatrix = Matrix4.clone(matrices[index]);
      });
    };

    const preview = (modelMatrix: Matrix4) => {
      const editorPosition = Matrix4.getTranslation(
        modelMatrix,
        new Cartesian3()
      );
      const editorMove = Cartesian3.subtract(
        editorPosition,
        initialEditorCenter,
        new Cartesian3()
      );
      const worldRotation = Quaternion.fromRotationMatrix(
        Matrix4.getRotation(modelMatrix, new Matrix3()),
        new Quaternion()
      );
      const inverseInitial = Quaternion.inverse(
        initialTilesetRotation,
        new Quaternion()
      );
      const relativeRotation = Quaternion.multiply(
        worldRotation,
        inverseInitial,
        new Quaternion()
      );

      const centerOrigin = Matrix4.fromTranslation(
        Cartesian3.negate(initialEditorCenter, new Cartesian3())
      );
      const centerRotation = Matrix4.fromTranslationQuaternionRotationScale(
        initialEditorCenter,
        relativeRotation,
        Cartesian3.ONE
      );
      const moveTranslation = Matrix4.fromTranslation(editorMove);
      const previewTransform = Matrix4.multiply(
        moveTranslation,
        Matrix4.multiply(centerRotation, centerOrigin, new Matrix4()),
        new Matrix4()
      );

      tilesets.forEach((tileset, index) => {
        tileset.modelMatrix = Matrix4.multiply(
          previewTransform,
          previewBaselineMatrices[index],
          new Matrix4()
        );
      });
      commitEditorTransformToTraits(item, modelMatrix);
    };

    const syncEditorToItem = () => {
      refreshI3SModelMatrixFromTraits(item);

      const nextCenter = item.boundingSphere?.center;
      if (!nextCenter) return;
      previewBaselineMatrices = tilesets.map((tileset) =>
        Matrix4.clone(tileset.modelMatrix)
      );
      const next = buildEditorState(nextCenter);
      initialEditorCenter = next.initialEditorCenter;
      initialTilesetRotation = next.initialTilesetRotation;
      boxDrawing.setTransform(next.editorTransform);
    };

    const adapter: RepositionableLayerAdapter<
      TransformationSnapshot,
      I3SCatalogItem
    > = {
      item,
      snapshot: () => ({
        latitude: item.origin.latitude,
        longitude: item.origin.longitude,
        height: item.origin.height,
        heading: item.rotation.heading,
        pitch: item.rotation.pitch,
        roll: item.rotation.roll,
        scale: item.scale
      }),
      defaultSnapshot: () => {
        const origin = getDefaultTrait<LatLonHeightTraits>(item, "origin");
        const rotation = getDefaultTrait<HeadingPitchRollTraits>(
          item,
          "rotation"
        );
        return {
          latitude: origin?.latitude,
          longitude: origin?.longitude,
          height: origin?.height,
          heading: rotation?.heading,
          pitch: rotation?.pitch,
          roll: rotation?.roll,
          scale: getDefaultTrait<number>(item, "scale")
        };
      },
      originPosition: () => item.boundingSphere?.center,
      preview,
      restore: (snapshot) => {
        updateModelFromJson(item.origin, CommonStrata.user, {
          latitude: snapshot.latitude,
          longitude: snapshot.longitude,
          height: snapshot.height
        }).logError("Failed to restore I3S origin");
        updateModelFromJson(item.rotation, CommonStrata.user, {
          heading: snapshot.heading,
          pitch: snapshot.pitch,
          roll: snapshot.roll
        }).logError("Failed to restore I3S rotation");
        if (snapshot.scale !== undefined) {
          item.setTrait(CommonStrata.user, "scale", snapshot.scale);
        } else {
          item.setTrait(CommonStrata.user, "scale", undefined);
        }
        restoreTilesetMatrices(sessionStartMatrices);
      },
      activate: (drawing) => {
        item.repositionBoxDrawing = drawing;
        item.setRepositioningEditActive(true);
      },
      deactivate: () => {
        item.repositionBoxDrawing = undefined;
        item.setRepositioningEditActive(false);
      },
      commitReposition: () => {
        commitEditorTransformToTraits(item, boxDrawing.getTransform());
        item.setRepositioningEditActive(false);
      },
      syncEditorToRestoredState: () => {
        syncEditorToItem();
      }
    };

    super(adapter, cesium, boxDrawing);
    boxDrawing.enableRotation = true;
  }

  static create(
    item: I3SCatalogItem,
    cesium: Cesium
  ): RepositionableI3S | undefined {
    if (!item.getRepositioningReadiness().ready) return;

    const provider = item.mapItems.find(
      (mapItem) => mapItem instanceof I3SDataProvider
    );
    if (!(provider instanceof I3SDataProvider)) return;

    const tilesets = provider.layers
      .map((layer) => layer.tileset)
      .filter((tileset): tileset is Cesium3DTileset => tileset !== undefined);
    if (tilesets.length === 0) return;

    const boundingSphere = item.boundingSphere;
    if (!boundingSphere) return;
    const center = boundingSphere.center;
    return new RepositionableI3S(item, cesium, tilesets, center);
  }
}
