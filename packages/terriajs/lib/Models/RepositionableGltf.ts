import Matrix3 from "terriajs-cesium/Source/Core/Matrix3";
import Matrix4 from "terriajs-cesium/Source/Core/Matrix4";
import Cartesian3 from "terriajs-cesium/Source/Core/Cartesian3";
import Quaternion from "terriajs-cesium/Source/Core/Quaternion";
import Transforms from "terriajs-cesium/Source/Core/Transforms";
import GltfMixin from "../ModelMixins/GltfMixin";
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
type RepositionableItem = GltfMixin.Instance;

interface TransformationSnapshot {
  latitude?: number;
  longitude?: number;
  height?: number;
  heading?: number;
  pitch?: number;
  roll?: number;
  scale?: number;
}

interface GltfEditorState {
  initialEditorCenter: Cartesian3;
  initialWorldRotation: Quaternion;
  initialCornerOffsetLocal: Cartesian3;
  editorTransform: Matrix4;
  boxExtent: number;
}

function cornerOffsetInModelFrame(
  anchor: Cartesian3,
  center: Cartesian3,
  orientation: Quaternion
): Cartesian3 {
  const offsetWorld = Cartesian3.subtract(anchor, center, new Cartesian3());
  const inverseOrientation = Quaternion.inverse(orientation, new Quaternion());
  return Matrix3.multiplyByVector(
    Matrix3.fromQuaternion(inverseOrientation),
    offsetWorld,
    new Cartesian3()
  );
}

function buildGltfEditorState(
  item: RepositionableItem,
  cesium: Cesium
): GltfEditorState {
  const boundingSphere = item.getRepositioningBoundingSphere(cesium);
  const initialEditorCenter = Cartesian3.clone(boundingSphere.center);
  const catalogScale = Math.max(item.scale ?? 1, 1);
  // BoxDrawing `trs.scale` is the full width of the box along each axis (half-width = scale/2).
  const measuredExtent = boundingSphere.radius * 2 * 1.05;
  const boxExtent = Math.max(measuredExtent, catalogScale * 1.05, 1);
  const entityRotation = Quaternion.clone(item.cesiumRotation);
  const editorTransform = Matrix4.fromTranslationQuaternionRotationScale(
    initialEditorCenter,
    entityRotation,
    new Cartesian3(boxExtent, boxExtent, boxExtent)
  );
  return {
    initialEditorCenter,
    initialWorldRotation: entityRotation,
    initialCornerOffsetLocal: cornerOffsetInModelFrame(
      item.cesiumPosition,
      initialEditorCenter,
      entityRotation
    ),
    editorTransform,
    boxExtent
  };
}

function previewModelMatrix(
  item: RepositionableItem,
  modelMatrix: Matrix4,
  initialEditorCenter: Cartesian3,
  initialWorldRotation: Quaternion,
  initialCornerOffsetLocal: Cartesian3
) {
  const editorPosition = Matrix4.getTranslation(modelMatrix, new Cartesian3());
  const editorMove = Cartesian3.subtract(
    editorPosition,
    initialEditorCenter,
    new Cartesian3()
  );
  const newCenter = Cartesian3.add(
    initialEditorCenter,
    editorMove,
    new Cartesian3()
  );

  const worldRotation = Quaternion.fromRotationMatrix(
    Matrix4.getRotation(modelMatrix, new Matrix3()),
    new Quaternion()
  );
  const rotatedCornerOffset = Matrix3.multiplyByVector(
    Matrix3.fromQuaternion(worldRotation),
    initialCornerOffsetLocal,
    new Cartesian3()
  );
  const newCorner = Cartesian3.add(
    newCenter,
    rotatedCornerOffset,
    new Cartesian3()
  );

  LatLonHeightTraits.setFromCartesian(
    item.origin,
    CommonStrata.user,
    newCorner
  );

  if (
    !Quaternion.equalsEpsilon(worldRotation, initialWorldRotation, 0.000001)
  ) {
    const cornerMatrix = Matrix4.fromTranslationQuaternionRotationScale(
      newCorner,
      worldRotation,
      Cartesian3.ONE
    );
    const hpr = Transforms.fixedFrameToHeadingPitchRoll(cornerMatrix);
    HeadingPitchRollTraits.setFromHeadingPitchRoll(
      item.rotation,
      CommonStrata.user,
      hpr
    );
  }
}

export default class RepositionableGltf extends RepositionableLayer<
  TransformationSnapshot,
  RepositionableItem
> {
  private readonly removeBoundsRefreshListener?: () => void;

  private constructor(item: RepositionableItem, cesium: Cesium) {
    const editorState = buildGltfEditorState(item, cesium);
    const boxDrawing = createRepositionableBoxDrawing(
      cesium,
      editorState.editorTransform
    );

    const previewContext = {
      initialEditorCenter: editorState.initialEditorCenter,
      initialWorldRotation: editorState.initialWorldRotation,
      initialCornerOffsetLocal: editorState.initialCornerOffsetLocal,
      boxExtent: editorState.boxExtent
    };

    const syncEditorToItem = () => {
      const next = buildGltfEditorState(item, cesium);
      previewContext.initialEditorCenter = next.initialEditorCenter;
      previewContext.initialWorldRotation = next.initialWorldRotation;
      previewContext.initialCornerOffsetLocal = next.initialCornerOffsetLocal;
      previewContext.boxExtent = next.boxExtent;
      boxDrawing.setTransformAndNotify(next.editorTransform);
    };

    const adapter: RepositionableLayerAdapter<
      TransformationSnapshot,
      RepositionableItem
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
      originPosition: () => Cartesian3.clone(item.cesiumPosition),
      preview: (modelMatrix) => {
        previewModelMatrix(
          item,
          modelMatrix,
          previewContext.initialEditorCenter,
          previewContext.initialWorldRotation,
          previewContext.initialCornerOffsetLocal
        );
      },
      restore: (snapshot) => {
        updateModelFromJson(item.origin, CommonStrata.user, {
          latitude: snapshot.latitude,
          longitude: snapshot.longitude,
          height: snapshot.height
        }).logError("Failed to restore glTF origin");
        updateModelFromJson(item.rotation, CommonStrata.user, {
          heading: snapshot.heading,
          pitch: snapshot.pitch,
          roll: snapshot.roll
        }).logError("Failed to restore glTF rotation");
        if (snapshot.scale !== undefined) {
          item.setTrait(CommonStrata.user, "scale", snapshot.scale);
        } else {
          item.setTrait(CommonStrata.user, "scale", undefined);
        }
      },
      syncEditorToRestoredState: syncEditorToItem
    };

    super(adapter, cesium, boxDrawing);

    boxDrawing.enableRotation = true;

    const fallbackExtent = Math.max(item.scale ?? 1, 1);
    let frames = 0;
    const onPostRender = () => {
      frames += 1;
      const next = buildGltfEditorState(item, cesium);
      const centerShift = Cartesian3.distance(
        next.initialEditorCenter,
        previewContext.initialEditorCenter
      );
      if (
        next.boxExtent > previewContext.boxExtent * 1.02 ||
        centerShift > 0.05 ||
        next.boxExtent > fallbackExtent * 1.2
      ) {
        syncEditorToItem();
      }
      if (frames >= 300) {
        cesium.scene.postRender.removeEventListener(onPostRender);
      }
    };
    cesium.scene.postRender.addEventListener(onPostRender);
    this.removeBoundsRefreshListener = () => {
      cesium.scene.postRender.removeEventListener(onPostRender);
    };
  }

  dispose(): void {
    this.removeBoundsRefreshListener?.();
    super.dispose();
  }

  static create(
    item: RepositionableItem,
    cesium: Cesium
  ): RepositionableGltf | undefined {
    if (item.isLoadingMapItems) return;

    const { latitude, longitude, height } = item.origin;
    if (
      latitude === undefined ||
      longitude === undefined ||
      height === undefined
    ) {
      return;
    }

    const hasMapItem = item.mapItems.some(
      (mapItem) => mapItem.entities.values.length > 0
    );
    if (!hasMapItem) return;

    return new RepositionableGltf(item, cesium);
  }
}
