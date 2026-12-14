import Cesium3dTilesMixin, {
  ObservableCesium3DTileset
} from "../ModelMixins/Cesium3dTilesMixin";
import { isReadyTileset } from "../ModelMixins/RepositionableMixin";
import CompositeCatalogItem from "./Catalog/CatalogItems/CompositeCatalogItem";
import Cesium from "./Cesium";
import Repositionable3DTiles, {
  defaultTransformation,
  previewWholeTransformation,
  restoreTransformation,
  snapshotTransformation,
  TransformationSnapshot
} from "./Repositionable3DTiles";
import Cesium3DTileset from "terriajs-cesium/Source/Scene/Cesium3DTileset";
import BoundingSphere from "terriajs-cesium/Source/Core/BoundingSphere";
import Cartesian3 from "terriajs-cesium/Source/Core/Cartesian3";
import CesiumMath from "terriajs-cesium/Source/Core/Math";
import Matrix4 from "terriajs-cesium/Source/Core/Matrix4";
import Quaternion from "terriajs-cesium/Source/Core/Quaternion";
import ScreenSpaceEventHandler from "terriajs-cesium/Source/Core/ScreenSpaceEventHandler";
import ScreenSpaceEventType from "terriajs-cesium/Source/Core/ScreenSpaceEventType";
import Ellipsoid from "terriajs-cesium/Source/Core/Ellipsoid";
import HeadingPitchRoll from "terriajs-cesium/Source/Core/HeadingPitchRoll";
import Transforms from "terriajs-cesium/Source/Core/Transforms";
import createRepositionableBoxDrawing from "./createRepositionableBoxDrawing";
import RepositionableLayer, {
  RepositionableLayerAdapter
} from "./RepositionableLayer";

type RepositionableItem = Cesium3dTilesMixin.Instance;

function getMemberTilesets(member: RepositionableItem): Cesium3DTileset[] {
  return member.mapItems.filter(
    (mapItem): mapItem is ObservableCesium3DTileset => isReadyTileset(mapItem)
  );
}

function buildAggregateTransform(tilesets: Cesium3DTileset[]) {
  const aggregate = BoundingSphere.fromBoundingSpheres(
    tilesets.map((tileset) => tileset.boundingSphere)
  );
  const radius = Math.max(aggregate.radius, 1);
  return {
    center: Cartesian3.clone(aggregate.center),
    editorTransform: Matrix4.fromTranslationQuaternionRotationScale(
      aggregate.center,
      Quaternion.IDENTITY,
      new Cartesian3(radius, radius, radius)
    )
  };
}

export interface RepositionableCompositeSnapshot {
  item: RepositionableItem;
  snapshot: TransformationSnapshot;
  originPosition: Cartesian3;
}

export function getCompositeTransformation(
  transform: Matrix4
): TransformationSnapshot | undefined {
  const position = Matrix4.getTranslation(transform, new Cartesian3());
  const cartographic = Ellipsoid.WGS84.cartesianToCartographic(position);
  if (!cartographic) return;
  const rotation = Transforms.fixedFrameToHeadingPitchRoll(transform);
  return {
    latitude: CesiumMath.toDegrees(cartographic.latitude),
    longitude: CesiumMath.toDegrees(cartographic.longitude),
    height: cartographic.height,
    heading: CesiumMath.toDegrees(rotation.heading),
    pitch: CesiumMath.toDegrees(rotation.pitch),
    roll: CesiumMath.toDegrees(rotation.roll)
  };
}

export function createCompositeTransform(
  currentTransform: Matrix4,
  transformation: TransformationSnapshot
): Matrix4 {
  const position = Cartesian3.fromDegrees(
    transformation.longitude ?? 0,
    transformation.latitude ?? 0,
    transformation.height ?? 0
  );
  const transform = Transforms.headingPitchRollToFixedFrame(
    position,
    HeadingPitchRoll.fromDegrees(
      transformation.heading ?? 0,
      transformation.pitch ?? 0,
      transformation.roll ?? 0
    )
  );
  return Matrix4.setScale(
    transform,
    Matrix4.getScale(currentTransform, new Cartesian3()),
    transform
  );
}

export default class RepositionableComposite {
  private readonly initialSnapshots: RepositionableCompositeSnapshot[];
  private activePieceController?: Repositionable3DTiles;
  private selectedPiece?: RepositionableItem;
  private selectionHandler?: ScreenSpaceEventHandler;
  private readonly previousFeaturePickingPaused: boolean;
  private initialCompositeOriginPosition?: Cartesian3;
  private readonly wholeController?: RepositionableLayer<
    RepositionableCompositeSnapshot[],
    CompositeCatalogItem
  >;

  private constructor(
    readonly item: CompositeCatalogItem,
    private readonly cesium: Cesium,
    private readonly memberItems: RepositionableItem[],
    private readonly mode: "whole" | "pieces",
    wholeController?: RepositionableLayer<
      RepositionableCompositeSnapshot[],
      CompositeCatalogItem
    >,
    private readonly onPieceSelected?: (
      item: RepositionableItem | undefined
    ) => void,
    private readonly onWholeTransformationChange?: () => void,
    initialSnapshots?: RepositionableCompositeSnapshot[],
    initialCompositeOriginPosition?: Cartesian3
  ) {
    this.wholeController = wholeController;
    this.previousFeaturePickingPaused = cesium.isFeaturePickingPaused;
    this.initialCompositeOriginPosition = initialCompositeOriginPosition;
    this.initialSnapshots =
      initialSnapshots ??
      memberItems.map((member) => ({
        item: member,
        snapshot: snapshotTransformation(member),
        originPosition: Matrix4.getTranslation(
          member.modelMatrix,
          new Cartesian3()
        )
      }));
    if (mode === "pieces") {
      this.beginPieceSelection();
    }
  }

  get selectedPieceItem(): RepositionableItem | undefined {
    return this.selectedPiece;
  }

  static create(
    item: CompositeCatalogItem,
    cesium: Cesium,
    mode: "whole" | "pieces" = "whole",
    callbacks?: {
      onPieceSelected?: (item: RepositionableItem | undefined) => void;
      onWholeTransformationChange?: () => void;
      initialSnapshots?: RepositionableCompositeSnapshot[];
      initialOriginPosition?: Cartesian3;
    }
  ): RepositionableComposite | undefined {
    if (!item.getRepositioningReadiness().ready) return;

    const memberItems = item.repositionableMembers.filter(
      (member) => member.getRepositioningReadiness().ready
    );
    const tilesets = memberItems.flatMap(getMemberTilesets);
    if (tilesets.length === 0) return;

    const initialAggregate = buildAggregateTransform(tilesets);
    let aggregateCenter = initialAggregate.center;
    const initialCompositeOriginPosition =
      callbacks?.initialOriginPosition ?? Cartesian3.clone(aggregateCenter);
    if (mode === "pieces") {
      return new RepositionableComposite(
        item,
        cesium,
        memberItems,
        mode,
        undefined,
        callbacks?.onPieceSelected,
        callbacks?.onWholeTransformationChange,
        callbacks?.initialSnapshots,
        initialCompositeOriginPosition
      );
    }

    const boxDrawing = createRepositionableBoxDrawing(
      cesium,
      initialAggregate.editorTransform
    );
    boxDrawing.enableRotation = true;

    const initialItemMatrices = new Map(
      memberItems.map(
        (member) => [member, Matrix4.clone(member.modelMatrix)] as const
      )
    );
    const refreshEditorToRestoredState = () => {
      const currentTilesets = memberItems.flatMap(getMemberTilesets);
      if (currentTilesets.length === 0) return;
      const next = buildAggregateTransform(currentTilesets);
      aggregateCenter = next.center;
      memberItems.forEach((member) => {
        initialItemMatrices.set(member, Matrix4.clone(member.modelMatrix));
      });
      boxDrawing.setTransform(next.editorTransform);
      callbacks?.onWholeTransformationChange?.();
    };
    const adapter: RepositionableLayerAdapter<
      RepositionableCompositeSnapshot[],
      CompositeCatalogItem
    > = {
      item,
      snapshot: () =>
        memberItems.map((member) => ({
          item: member,
          snapshot: snapshotTransformation(member),
          originPosition: Matrix4.getTranslation(
            member.modelMatrix,
            new Cartesian3()
          )
        })),
      defaultSnapshot: () =>
        memberItems.map((member) => ({
          item: member,
          snapshot: defaultTransformation(member),
          originPosition: Matrix4.getTranslation(
            member.modelMatrix,
            new Cartesian3()
          )
        })),
      restoreToDefault: () => {
        memberItems.forEach((member) => restoreTransformation(member, {}));
      },
      syncEditorToRestoredState: refreshEditorToRestoredState,
      originPosition: () =>
        Matrix4.getTranslation(boxDrawing.getTransform(), new Cartesian3()),
      activate: (drawing) => {
        item.repositionBoxDrawing = drawing;
      },
      deactivate: () => {
        item.repositionBoxDrawing = undefined;
      },
      preview: (modelMatrix) => {
        memberItems.forEach((member) => {
          const initialItemMatrix = initialItemMatrices.get(member);
          if (initialItemMatrix) {
            previewWholeTransformation(
              member,
              modelMatrix,
              aggregateCenter,
              initialItemMatrix
            );
          }
        });
        callbacks?.onWholeTransformationChange?.();
      },
      restore: (snapshots) => {
        snapshots.forEach(({ item: member, snapshot }) =>
          restoreTransformation(member, snapshot)
        );
      }
    };
    const wholeController = new RepositionableLayer(
      adapter,
      cesium,
      boxDrawing
    );
    wholeController.setOriginalOriginPosition(initialCompositeOriginPosition);
    return new RepositionableComposite(
      item,
      cesium,
      memberItems,
      mode,
      wholeController,
      callbacks?.onPieceSelected,
      callbacks?.onWholeTransformationChange,
      callbacks?.initialSnapshots,
      initialCompositeOriginPosition
    );
  }

  getInitialSnapshots(): RepositionableCompositeSnapshot[] {
    return this.initialSnapshots;
  }

  getOriginalOriginPosition(): Cartesian3 | undefined {
    if (this.activePieceController) {
      return this.activePieceController.getOriginalOriginPosition();
    }
    return this.initialCompositeOriginPosition
      ? Cartesian3.clone(this.initialCompositeOriginPosition)
      : undefined;
  }

  setOriginalOriginPosition(position?: Cartesian3) {
    if (this.activePieceController) {
      this.activePieceController.setOriginalOriginPosition(position);
      return;
    }
    this.initialCompositeOriginPosition = position
      ? Cartesian3.clone(position)
      : undefined;
    if (this.mode === "whole") {
      this.wholeController?.setOriginalOriginPosition(position);
    }
  }

  getWholeTransformation(): TransformationSnapshot | undefined {
    if (!this.wholeController) return;
    return getCompositeTransformation(
      this.wholeController.boxDrawing.getTransform()
    );
  }

  setWholeTransformation(transformation: TransformationSnapshot) {
    if (!this.wholeController) return;
    this.wholeController.boxDrawing.setTransformAndNotify(
      createCompositeTransform(
        this.wholeController.boxDrawing.getTransform(),
        transformation
      )
    );
  }

  changeSelectedPiece() {
    if (this.mode !== "pieces") return;
    this.activePieceController?.save();
    this.activePieceController = undefined;
    this.beginPieceSelection();
  }

  refreshSelectedPiece(): boolean {
    if (this.mode !== "pieces" || !this.selectedPiece) return false;
    this.activePieceController?.save();
    const controller = Repositionable3DTiles.create(
      this.selectedPiece,
      this.cesium
    );
    if (!controller) return false;
    const initialOriginPosition = this.initialSnapshots.find(
      ({ item }) => item === this.selectedPiece
    )?.originPosition;
    controller.setOriginalOriginPosition(initialOriginPosition);
    this.activePieceController = controller;
    return true;
  }

  save() {
    if (this.wholeController) {
      this.wholeController.save();
    } else {
      this.activePieceController?.save();
      this.finishPieceSelection();
    }
  }

  cancel() {
    if (this.wholeController) {
      this.wholeController.cancel();
    } else {
      this.activePieceController?.save();
      this.restoreSnapshots(this.initialSnapshots);
      this.finishPieceSelection();
    }
  }

  reset() {
    if (this.wholeController) {
      this.wholeController.reset();
    } else {
      this.activePieceController?.save();
      this.restoreMemberDefaults();
      this.finishPieceSelection();
    }
  }

  restoreToDefault() {
    if (this.wholeController) {
      return this.wholeController.restoreToDefault();
    } else {
      this.activePieceController?.cancel();
      this.activePieceController = undefined;
      this.restoreMemberDefaults();
      this.beginPieceSelection();
      return Promise.resolve();
    }
  }

  async clampToGround(): Promise<boolean> {
    if (this.wholeController) {
      return this.wholeController.clampToGround();
    }
    return this.activePieceController?.clampToGround() ?? false;
  }

  private beginPieceSelection() {
    this.selectionHandler?.destroy();
    this.onPieceSelected?.(undefined);
    this.selectedPiece = undefined;
    this.cesium.isFeaturePickingPaused = true;
    const handler = new ScreenSpaceEventHandler(this.cesium.scene.canvas);
    this.selectionHandler = handler;
    handler.setInputAction(
      ({ position }: ScreenSpaceEventHandler.PositionedEvent) => {
        const picked = this.cesium.scene.pick(position) as
          | {
              primitive?: unknown;
              content?: { tileset?: unknown };
              tileset?: unknown;
            }
          | undefined;
        const pickedTileset =
          picked?.primitive instanceof Cesium3DTileset
            ? picked.primitive
            : picked?.content?.tileset instanceof Cesium3DTileset
              ? picked.content.tileset
              : picked?.tileset instanceof Cesium3DTileset
                ? picked.tileset
                : undefined;
        if (!pickedTileset) return;
        const member = this.memberItems.find((candidate) =>
          candidate.mapItems.some(
            (mapItem) =>
              mapItem instanceof Cesium3DTileset && mapItem === pickedTileset
          )
        );
        if (!member) return;
        const controller = Repositionable3DTiles.create(member, this.cesium);
        if (!controller) return;
        this.selectionHandler?.destroy();
        this.selectionHandler = undefined;
        this.selectedPiece = member;
        this.activePieceController = controller;
        const initialOriginPosition = this.initialSnapshots.find(
          ({ item: candidate }) => candidate === member
        )?.originPosition;
        controller.setOriginalOriginPosition(initialOriginPosition);
        this.onPieceSelected?.(member);
      },
      ScreenSpaceEventType.LEFT_CLICK
    );
  }

  private finishPieceSelection() {
    this.selectionHandler?.destroy();
    this.selectionHandler = undefined;
    this.selectedPiece = undefined;
    this.onPieceSelected?.(undefined);
    this.cesium.isFeaturePickingPaused = this.previousFeaturePickingPaused;
  }

  private restoreSnapshots(snapshots: RepositionableCompositeSnapshot[]) {
    snapshots.forEach(({ item, snapshot }) =>
      restoreTransformation(item, snapshot)
    );
  }

  private restoreMemberDefaults() {
    this.memberItems.forEach((member) => restoreTransformation(member, {}));
  }
}
