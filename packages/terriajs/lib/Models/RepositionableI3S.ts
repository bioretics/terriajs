import Matrix3 from "terriajs-cesium/Source/Core/Matrix3";
import Matrix4 from "terriajs-cesium/Source/Core/Matrix4";
import Cartesian3 from "terriajs-cesium/Source/Core/Cartesian3";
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

function commitMatrixToTraits(item: I3SCatalogItem, matrix: Matrix4) {
  let position = Matrix4.getTranslation(matrix, new Cartesian3());
  if (Cartesian3.magnitude(position) < 1) {
    const center = item.boundingSphere?.center;
    if (center) {
      position = Cartesian3.clone(center);
    }
  }
  LatLonHeightTraits.setFromCartesian(item.origin, CommonStrata.user, position);
  const hpr = Transforms.fixedFrameToHeadingPitchRoll(matrix);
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
    const initialEditorCenter = Cartesian3.clone(center);
    const initialMatrices = tilesets.map((tileset) =>
      Matrix4.clone(tileset.modelMatrix)
    );
    const initialTilesetRotation = Quaternion.fromRotationMatrix(
      Matrix4.getRotation(initialMatrices[0], new Matrix3()),
      new Quaternion()
    );
    const radius = Math.max(item.boundingSphere?.radius ?? 1, 1);
    const editorTransform = Matrix4.fromTranslationQuaternionRotationScale(
      center,
      initialTilesetRotation,
      new Cartesian3(radius, radius, radius)
    );
    const boxDrawing = createRepositionableBoxDrawing(cesium, editorTransform);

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

      tilesets.forEach((tileset, index) => {
        const initialMatrix = initialMatrices[index];
        const translation = Matrix4.getTranslation(
          initialMatrix,
          new Cartesian3()
        );
        const scale = Matrix4.getScale(initialMatrix, new Cartesian3());
        const initialRotation = Quaternion.fromRotationMatrix(
          Matrix4.getRotation(initialMatrix, new Matrix3()),
          new Quaternion()
        );
        const newRotation = Quaternion.multiply(
          relativeRotation,
          initialRotation,
          new Quaternion()
        );
        const newTranslation = Cartesian3.add(
          translation,
          editorMove,
          new Cartesian3()
        );
        tileset.modelMatrix = Matrix4.fromTranslationQuaternionRotationScale(
          newTranslation,
          newRotation,
          scale
        );
      });
    };

    const syncEditorToItem = () => {
      const nextCenter = item.boundingSphere?.center;
      if (!nextCenter) return;
      const nextRadius = Math.max(item.boundingSphere?.radius ?? 1, 1);
      const editor = Matrix4.fromTranslationQuaternionRotationScale(
        nextCenter,
        Quaternion.fromRotationMatrix(
          Matrix4.getRotation(tilesets[0].modelMatrix, new Matrix3()),
          new Quaternion()
        ),
        new Cartesian3(nextRadius, nextRadius, nextRadius)
      );
      boxDrawing.setTransformAndNotify(editor);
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
        restoreTilesetMatrices(initialMatrices);
      },
      activate: () => {
        item.setRepositioningEditActive(true);
      },
      deactivate: () => {
        item.setRepositioningEditActive(false);
      },
      commitReposition: () => {
        commitMatrixToTraits(item, tilesets[0].modelMatrix);
        item.setRepositioningEditActive(false);
      },
      syncEditorToRestoredState: () => {
        restoreTilesetMatrices(initialMatrices);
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
    if (item.isLoadingMapItems || item.boundingSphere === undefined) return;

    const provider = item.mapItems.find(
      (mapItem) => mapItem instanceof I3SDataProvider
    );
    if (!(provider instanceof I3SDataProvider) || provider.isDestroyed()) {
      return;
    }

    const tilesets = provider.layers
      .map((layer) => layer.tileset)
      .filter((tileset): tileset is Cesium3DTileset => tileset !== undefined);
    if (tilesets.length === 0) return;

    const center = item.boundingSphere.center;
    return new RepositionableI3S(item, cesium, tilesets, center);
  }
}
