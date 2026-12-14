import { action } from "mobx";
import { observer } from "mobx-react";
import { FC, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import Cartesian3 from "terriajs-cesium/Source/Core/Cartesian3";
import Cartographic from "terriajs-cesium/Source/Core/Cartographic";
import CesiumMath from "terriajs-cesium/Source/Core/Math";
import { runInAction } from "mobx";
import Cesium3dTilesMixin from "../../../ModelMixins/Cesium3dTilesMixin";
import GltfMixin from "../../../ModelMixins/GltfMixin";
import Repositionable3DTiles, {
  TransformationSnapshot,
  defaultTransformation,
  hasUserRepositionOverrides,
  transformationSnapshotFromModelMatrix
} from "../../../Models/Repositionable3DTiles";
import RepositionableGltf from "../../../Models/RepositionableGltf";
import RepositionableI3S from "../../../Models/RepositionableI3S";
import RepositionableComposite, {
  RepositionableCompositeSnapshot
} from "../../../Models/RepositionableComposite";
import I3SCatalogItem from "../../../Models/Catalog/CatalogItems/I3SCatalogItem";
import CompositeCatalogItem from "../../../Models/Catalog/CatalogItems/CompositeCatalogItem";
import Cesium from "../../../Models/Cesium";
import { BaseModel } from "../../../Models/Definition/Model";
import ViewState from "../../../ReactViewModels/ViewState";
import { StyledButton } from "../../../Styled/Button";
import Text from "../../../Styled/Text";
import Checkbox from "../../../Styled/Checkbox";
import FileSaver from "file-saver";
import { exportRepositionableCatalog } from "../../../Models/RepositionableCatalogExport";
import { REPOSITIONABLE_BOX_DRAWING_STYLE } from "../../../Models/createRepositionableBoxDrawing";
import {
  REPOSITIONABLE_ORIGIN_COLOR,
  REPOSITIONABLE_ORIGINAL_ORIGIN_COLOR
} from "../../../Models/RepositionableBoxDrawing";
import CommonStrata from "../../../Models/Definition/CommonStrata";
import updateModelFromJson from "../../../Models/Definition/updateModelFromJson";
import { StyledInput } from "../../../Styled/Input";
import TerriaError from "../../../Core/TerriaError";
import { getRepositionableLayerReadiness } from "../../../ModelMixins/RepositionableMixin";

type EditableTransformationItem = BaseModel & {
  origin: BaseModel & {
    latitude?: number;
    longitude?: number;
    height?: number;
  };
  rotation: BaseModel & {
    heading?: number;
    pitch?: number;
    roll?: number;
  };
  scale?: number;
};

function isEditableTransformationItem(
  item: BaseModel
): item is EditableTransformationItem {
  return (
    Cesium3dTilesMixin.isMixedInto(item) ||
    GltfMixin.isMixedInto(item) ||
    item instanceof I3SCatalogItem
  );
}

function formatInputValue(value: number | undefined): string {
  return value === undefined ? "0" : String(value);
}

function sameCoordinateValue(value: number, current: number | undefined) {
  return Math.abs(value - (current ?? 0)) < 1e-8;
}

function getEditableTransformation(item: EditableTransformationItem) {
  if (Cesium3dTilesMixin.isMixedInto(item)) {
    if (!hasUserRepositionOverrides(item)) {
      return defaultTransformation(item);
    }
    const modelTransformation = transformationSnapshotFromModelMatrix(
      item.modelMatrix
    );
    return {
      latitude: modelTransformation?.latitude ?? item.origin.latitude,
      longitude: modelTransformation?.longitude ?? item.origin.longitude,
      height: modelTransformation?.height ?? item.origin.height,
      heading: modelTransformation?.heading ?? item.rotation.heading,
      pitch: modelTransformation?.pitch ?? item.rotation.pitch,
      roll: modelTransformation?.roll ?? item.rotation.roll,
      scale: modelTransformation?.scale ?? item.scale
    };
  }

  if (item instanceof I3SCatalogItem) {
    const center = item.boundingSphere?.center;
    const cartographic = center
      ? Cartographic.fromCartesian(center)
      : undefined;
    return {
      latitude:
        item.origin.latitude ??
        (cartographic
          ? CesiumMath.toDegrees(cartographic.latitude)
          : undefined),
      longitude:
        item.origin.longitude ??
        (cartographic
          ? CesiumMath.toDegrees(cartographic.longitude)
          : undefined),
      height: item.origin.height ?? cartographic?.height,
      heading: item.rotation.heading ?? 0,
      pitch: item.rotation.pitch ?? 0,
      roll: item.rotation.roll ?? 0,
      scale: item.scale ?? 1
    };
  }

  return {
    latitude: item.origin.latitude,
    longitude: item.origin.longitude,
    height: item.origin.height,
    heading: item.rotation.heading,
    pitch: item.rotation.pitch,
    roll: item.rotation.roll,
    scale: item.scale
  };
}

interface Props {
  viewState: ViewState;
  item: BaseModel;
  cesium: Cesium;
}

interface RepositionController {
  save(): void;
  cancel(): void;
  reset(): void;
  restoreToDefault?(): void | Promise<void>;
  clampToGround?(): Promise<boolean>;
  getWholeTransformation?(): TransformationSnapshot | undefined;
  setWholeTransformation?(transformation: TransformationSnapshot): void;
  getOriginalOriginPosition?(): Cartesian3 | undefined;
  setOriginalOriginPosition?(position?: Cartesian3): void;
  changeSelectedPiece?(): void;
  refreshSelectedPiece?(): boolean;
}

const RepositionLayerTool: FC<Props> = observer(
  ({ viewState, item, cesium }) => {
    const { t } = useTranslation();
    const [compositeMode, setCompositeMode] = useState<"whole" | "pieces">(
      "whole"
    );
    const compositeModeRef = useRef(compositeMode);
    compositeModeRef.current = compositeMode;
    const [selectedCompositePart, setSelectedCompositePart] =
      useState<EditableTransformationItem>();
    const [wholeTransformVersion, setWholeTransformVersion] = useState(0);
    const compositeSessionRef = useRef<{
      item: BaseModel;
      snapshots?: RepositionableCompositeSnapshot[];
      initialOriginPosition?: Cartesian3;
    }>({ item });
    const originMarkerItemRef = useRef(item);
    const initialOriginPositionRef = useRef<Cartesian3>();
    const [clampStatus, setClampStatus] = useState<
      "idle" | "working" | "success" | "unavailable"
    >("idle");
    const [controllerGeneration, setControllerGeneration] = useState(0);
    const itemInWorkbench = viewState.terria.workbench.contains(item);
    const initialTransformation = isEditableTransformationItem(item)
      ? getEditableTransformation(item)
      : undefined;
    const [coordinateDraft, setCoordinateDraft] = useState({
      latitude: formatInputValue(initialTransformation?.latitude),
      longitude: formatInputValue(initialTransformation?.longitude),
      height: formatInputValue(initialTransformation?.height),
      heading: formatInputValue(initialTransformation?.heading),
      pitch: formatInputValue(initialTransformation?.pitch),
      roll: formatInputValue(initialTransformation?.roll),
      scale: formatInputValue(initialTransformation?.scale)
    });
    const [coordinateStatus, setCoordinateStatus] = useState<
      "idle" | "invalid" | "applied"
    >("idle");
    const editableItem = isEditableTransformationItem(item) ? item : undefined;
    const activeEditableItem =
      item instanceof CompositeCatalogItem && compositeMode === "pieces"
        ? selectedCompositePart
        : editableItem;
    const editableTransformation = activeEditableItem
      ? getEditableTransformation(activeEditableItem)
      : undefined;
    const editableLatitude = editableTransformation?.latitude;
    const editableLongitude = editableTransformation?.longitude;
    const editableHeight = editableTransformation?.height;
    const editableHeading = editableTransformation?.heading;
    const editablePitch = editableTransformation?.pitch;
    const editableRoll = editableTransformation?.roll;
    const editableScale = editableTransformation?.scale;
    const controllerRef = useRef<RepositionController | undefined>(undefined);
    const handlePieceSelected = useCallback((part?: BaseModel) => {
      setSelectedCompositePart(
        part && isEditableTransformationItem(part) ? part : undefined
      );
      setCoordinateStatus("idle");
    }, []);
    const handleWholeTransformationChange = useCallback(() => {
      setWholeTransformVersion((version) => version + 1);
    }, []);
    const wholeCompositeTransformation =
      item instanceof CompositeCatalogItem && compositeMode === "whole"
        ? controllerRef.current?.getWholeTransformation?.()
        : undefined;
    const wholeCompositeLatitude = wholeCompositeTransformation?.latitude;
    const wholeCompositeLongitude = wholeCompositeTransformation?.longitude;
    const wholeCompositeHeight = wholeCompositeTransformation?.height;
    const wholeCompositeHeading = wholeCompositeTransformation?.heading;
    const wholeCompositePitch = wholeCompositeTransformation?.pitch;
    const wholeCompositeRoll = wholeCompositeTransformation?.roll;

    const close = action((save: boolean) => {
      if (save) {
        controllerRef.current?.save();
      } else {
        controllerRef.current?.cancel();
      }
      // The effect cleanup cancels an active controller. Clear the ref after
      // explicitly saving/canceling so cleanup cannot roll a saved composite
      // pieces session back to its opening snapshots.
      controllerRef.current = undefined;
      compositeSessionRef.current = { item };
      initialOriginPositionRef.current = undefined;
      viewState.closeTool();
    });

    const reset = action(async () => {
      try {
        await controllerRef.current?.restoreToDefault?.();
      } catch (error) {
        viewState.terria.raiseErrorToUser(error);
        return;
      }
      setCoordinateStatus("idle");
      setClampStatus("idle");
      setSelectedCompositePart(undefined);
      setWholeTransformVersion((version) => version + 1);
    });

    const clampToGround = action(async () => {
      setClampStatus("working");
      const controller = controllerRef.current;
      const success =
        controller?.clampToGround !== undefined
          ? await controller.clampToGround()
          : false;
      setClampStatus(success ? "success" : "unavailable");
    });

    const exportCatalog = action(() => {
      try {
        const exported = exportRepositionableCatalog(item);
        FileSaver.saveAs(exported.blob, exported.filename);
      } catch (error) {
        viewState.terria.raiseErrorToUser(error);
      }
    });

    const applyCoordinates = action(() => {
      const isWholeComposite =
        item instanceof CompositeCatalogItem && compositeMode === "whole";
      if (!activeEditableItem && !isWholeComposite) return;
      const values = {
        latitude: Number(coordinateDraft.latitude),
        longitude: Number(coordinateDraft.longitude),
        height: Number(coordinateDraft.height),
        heading: Number(coordinateDraft.heading),
        pitch: Number(coordinateDraft.pitch),
        roll: Number(coordinateDraft.roll),
        scale:
          editableTransformation?.scale === undefined
            ? undefined
            : Number(coordinateDraft.scale)
      };
      if (
        Object.values(values).some(
          (value) => value !== undefined && !Number.isFinite(value)
        ) ||
        values.latitude < -90 ||
        values.latitude > 90 ||
        values.longitude < -180 ||
        values.longitude > 180 ||
        (values.scale !== undefined && values.scale <= 0)
      ) {
        setCoordinateStatus("invalid");
        return;
      }

      const currentTransformation = isWholeComposite
        ? wholeCompositeTransformation
        : editableTransformation;
      if (
        currentTransformation &&
        sameCoordinateValue(values.latitude, currentTransformation.latitude) &&
        sameCoordinateValue(
          values.longitude,
          currentTransformation.longitude
        ) &&
        sameCoordinateValue(values.height, currentTransformation.height) &&
        sameCoordinateValue(values.heading, currentTransformation.heading) &&
        sameCoordinateValue(values.pitch, currentTransformation.pitch) &&
        sameCoordinateValue(values.roll, currentTransformation.roll) &&
        (values.scale === undefined ||
          sameCoordinateValue(values.scale, currentTransformation.scale))
      ) {
        setCoordinateStatus("applied");
        return;
      }

      if (isWholeComposite) {
        controllerRef.current?.setWholeTransformation?.({
          latitude: values.latitude,
          longitude: values.longitude,
          height: values.height,
          heading: values.heading,
          pitch: values.pitch,
          roll: values.roll
        });
        setCoordinateStatus("applied");
        return;
      }

      if (!activeEditableItem) return;
      const isSelectedCompositePart =
        item instanceof CompositeCatalogItem && compositeMode === "pieces";
      if (!isSelectedCompositePart) {
        controllerRef.current?.save();
      }
      try {
        runInAction(() => {
          const originResult = updateModelFromJson(
            activeEditableItem.origin,
            CommonStrata.user,
            {
              latitude: values.latitude,
              longitude: values.longitude,
              height: values.height
            }
          );
          if (originResult.error) throw originResult.error;
          const rotationResult = updateModelFromJson(
            activeEditableItem.rotation,
            CommonStrata.user,
            {
              heading: values.heading,
              pitch: values.pitch,
              roll: values.roll
            }
          );
          if (rotationResult.error) throw rotationResult.error;
          if (values.scale !== undefined) {
            activeEditableItem.setTrait(
              CommonStrata.user,
              "scale",
              values.scale
            );
          }
        });
        if (
          isSelectedCompositePart &&
          !controllerRef.current?.refreshSelectedPiece?.()
        ) {
          throw new Error("Unable to refresh the selected composite part.");
        }
      } catch (error) {
        viewState.terria.raiseErrorToUser(error);
        if (!isSelectedCompositePart) {
          setControllerGeneration((generation) => generation + 1);
        }
        return;
      }
      setCoordinateStatus("applied");
      if (!isSelectedCompositePart) {
        setControllerGeneration((generation) => generation + 1);
      }
    });

    useEffect(() => {
      if (
        !activeEditableItem &&
        wholeCompositeLatitude === undefined &&
        wholeCompositeLongitude === undefined &&
        wholeCompositeHeight === undefined &&
        wholeCompositeHeading === undefined &&
        wholeCompositePitch === undefined &&
        wholeCompositeRoll === undefined
      ) {
        return;
      }
      const transformation = activeEditableItem
        ? {
            latitude: editableLatitude,
            longitude: editableLongitude,
            height: editableHeight,
            heading: editableHeading,
            pitch: editablePitch,
            roll: editableRoll,
            scale: editableScale
          }
        : {
            latitude: wholeCompositeLatitude,
            longitude: wholeCompositeLongitude,
            height: wholeCompositeHeight,
            heading: wholeCompositeHeading,
            pitch: wholeCompositePitch,
            roll: wholeCompositeRoll,
            scale: undefined
          };
      if (!transformation) return;
      setCoordinateDraft({
        latitude: formatInputValue(transformation.latitude),
        longitude: formatInputValue(transformation.longitude),
        height: formatInputValue(transformation.height),
        heading: formatInputValue(transformation.heading),
        pitch: formatInputValue(transformation.pitch),
        roll: formatInputValue(transformation.roll),
        scale: formatInputValue(transformation.scale)
      });
    }, [
      activeEditableItem,
      editableLatitude,
      editableLongitude,
      editableHeight,
      editableHeading,
      editablePitch,
      editableRoll,
      editableScale,
      wholeCompositeLatitude,
      wholeCompositeLongitude,
      wholeCompositeHeight,
      wholeCompositeHeading,
      wholeCompositePitch,
      wholeCompositeRoll,
      wholeTransformVersion,
      controllerGeneration
    ]);

    useEffect(() => {
      if (originMarkerItemRef.current !== item) {
        originMarkerItemRef.current = item;
        initialOriginPositionRef.current = undefined;
        compositeSessionRef.current = { item };
      }

      let controller: RepositionController | undefined;
      let readiness = getRepositionableLayerReadiness(item);
      if (readiness.ready && Cesium3dTilesMixin.isMixedInto(item)) {
        controller = Repositionable3DTiles.create(item, cesium);
      } else if (readiness.ready && GltfMixin.isMixedInto(item)) {
        controller = RepositionableGltf.create(item, cesium);
      } else if (readiness.ready && item instanceof I3SCatalogItem) {
        controller = RepositionableI3S.create(item, cesium);
      } else if (readiness.ready && item instanceof CompositeCatalogItem) {
        if (compositeSessionRef.current.item !== item) {
          compositeSessionRef.current = { item };
        }
        controller = RepositionableComposite.create(
          item,
          cesium,
          compositeMode,
          {
            onPieceSelected: handlePieceSelected,
            onWholeTransformationChange: handleWholeTransformationChange,
            initialSnapshots: compositeSessionRef.current.snapshots,
            initialOriginPosition:
              compositeSessionRef.current.initialOriginPosition
          }
        );
        if (
          controller instanceof RepositionableComposite &&
          compositeSessionRef.current.snapshots === undefined
        ) {
          compositeSessionRef.current.snapshots =
            controller.getInitialSnapshots();
        }
      }

      if (!controller) {
        readiness = readiness.ready
          ? getRepositionableLayerReadiness(item)
          : readiness;
        const reason = readiness.ready ? "missingMapItem" : readiness.reason;
        viewState.terria.raiseErrorToUser(
          new TerriaError({
            sender: item,
            title: t(($) => $.workbench.repositionLayer),
            message: t(($) => $.workbench.repositionReadiness[reason])
          })
        );
      }

      controllerRef.current = controller;
      if (controller) {
        const originalOriginPosition =
          initialOriginPositionRef.current ??
          controller.getOriginalOriginPosition?.();
        if (originalOriginPosition) {
          initialOriginPositionRef.current = Cartesian3.clone(
            originalOriginPosition
          );
          controller.setOriginalOriginPosition?.(originalOriginPosition);
          if (item instanceof CompositeCatalogItem) {
            compositeSessionRef.current.initialOriginPosition =
              Cartesian3.clone(originalOriginPosition);
          }
        }
      }
      if (item instanceof CompositeCatalogItem) {
        setWholeTransformVersion((version) => version + 1);
      }
      if (!controller) {
        viewState.closeTool();
      }

      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          controllerRef.current?.cancel();
          viewState.closeTool();
        }
      };
      document.addEventListener("keydown", onKeyDown);

      return () => {
        document.removeEventListener("keydown", onKeyDown);
        if (
          item instanceof CompositeCatalogItem &&
          compositeModeRef.current !== compositeMode
        ) {
          controllerRef.current?.save();
        } else {
          controllerRef.current?.cancel();
        }
        controllerRef.current = undefined;
      };
    }, [
      item,
      cesium,
      viewState,
      compositeMode,
      controllerGeneration,
      handlePieceSelected,
      handleWholeTransformationChange,
      t
    ]);

    useEffect(() => {
      if (itemInWorkbench) return;
      controllerRef.current?.cancel();
      compositeSessionRef.current = { item };
      initialOriginPositionRef.current = undefined;
      viewState.closeTool();
    }, [item, itemInWorkbench, viewState]);

    const showCoordinateEditor =
      activeEditableItem !== undefined ||
      wholeCompositeTransformation !== undefined;
    const selectingCompositePart =
      item instanceof CompositeCatalogItem &&
      compositeMode === "pieces" &&
      selectedCompositePart === undefined;

    return (
      <Panel>
        <Text medium bold textLight>
          Reposition layer
        </Text>
        <Text small textLight>
          Drag the box to move or rotate the layer. Press Escape to cancel.
        </Text>
        {item instanceof CompositeCatalogItem &&
          item.repositionableMembers.length > 1 && (
            <ModeControl>
              <Checkbox
                isSwitch
                isChecked={compositeMode === "pieces"}
                onChange={(event) =>
                  setCompositeMode(event.target.checked ? "pieces" : "whole")
                }
              >
                Edit components separately
              </Checkbox>
            </ModeControl>
          )}
        {item instanceof CompositeCatalogItem && compositeMode === "pieces" && (
          <PartSelection>
            {selectedCompositePart ? (
              <>
                <Text small textLight>
                  Part selected. Edit its transformation below.
                </Text>
                <StyledButton
                  primary
                  onClick={() => controllerRef.current?.changeSelectedPiece?.()}
                >
                  Change selected part
                </StyledButton>
              </>
            ) : (
              <Text small textLight>
                Click a 3D Tiles part in the scene to select it for editing.
              </Text>
            )}
          </PartSelection>
        )}
        {showCoordinateEditor && (
          <CoordinateEditor>
            <SectionTitle>Position and orientation</SectionTitle>
            <FieldGrid>
              <Field>
                <FieldLabel htmlFor="reposition-latitude">
                  Latitude (°)
                </FieldLabel>
                <StyledInput
                  id="reposition-latitude"
                  type="number"
                  min={-90}
                  max={90}
                  step="any"
                  value={coordinateDraft.latitude}
                  onChange={(event) => {
                    setCoordinateDraft({
                      ...coordinateDraft,
                      latitude: event.target.value
                    });
                    setCoordinateStatus("idle");
                  }}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="reposition-longitude">
                  Longitude (°)
                </FieldLabel>
                <StyledInput
                  id="reposition-longitude"
                  type="number"
                  min={-180}
                  max={180}
                  step="any"
                  value={coordinateDraft.longitude}
                  onChange={(event) => {
                    setCoordinateDraft({
                      ...coordinateDraft,
                      longitude: event.target.value
                    });
                    setCoordinateStatus("idle");
                  }}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="reposition-height">Height (m)</FieldLabel>
                <StyledInput
                  id="reposition-height"
                  type="number"
                  step="any"
                  value={coordinateDraft.height}
                  onChange={(event) => {
                    setCoordinateDraft({
                      ...coordinateDraft,
                      height: event.target.value
                    });
                    setCoordinateStatus("idle");
                  }}
                />
              </Field>
              {editableTransformation?.scale !== undefined && (
                <Field>
                  <FieldLabel htmlFor="reposition-scale">Scale</FieldLabel>
                  <StyledInput
                    id="reposition-scale"
                    type="number"
                    min="0"
                    step="any"
                    value={coordinateDraft.scale}
                    onChange={(event) => {
                      setCoordinateDraft({
                        ...coordinateDraft,
                        scale: event.target.value
                      });
                      setCoordinateStatus("idle");
                    }}
                  />
                </Field>
              )}
            </FieldGrid>
            <SectionTitle>Rotation</SectionTitle>
            <FieldGrid>
              <Field>
                <FieldLabel htmlFor="reposition-heading">
                  Heading (°)
                </FieldLabel>
                <StyledInput
                  id="reposition-heading"
                  type="number"
                  step="any"
                  value={coordinateDraft.heading}
                  onChange={(event) => {
                    setCoordinateDraft({
                      ...coordinateDraft,
                      heading: event.target.value
                    });
                    setCoordinateStatus("idle");
                  }}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="reposition-pitch">Pitch (°)</FieldLabel>
                <StyledInput
                  id="reposition-pitch"
                  type="number"
                  step="any"
                  value={coordinateDraft.pitch}
                  onChange={(event) => {
                    setCoordinateDraft({
                      ...coordinateDraft,
                      pitch: event.target.value
                    });
                    setCoordinateStatus("idle");
                  }}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="reposition-roll">Roll (°)</FieldLabel>
                <StyledInput
                  id="reposition-roll"
                  type="number"
                  step="any"
                  value={coordinateDraft.roll}
                  onChange={(event) => {
                    setCoordinateDraft({
                      ...coordinateDraft,
                      roll: event.target.value
                    });
                    setCoordinateStatus("idle");
                  }}
                />
              </Field>
            </FieldGrid>
            <ApplyButton primary onClick={applyCoordinates}>
              Apply values
            </ApplyButton>
            {coordinateStatus === "invalid" && (
              <ClampStatus>
                Enter valid coordinates and numeric transformation values.
              </ClampStatus>
            )}
            {coordinateStatus === "applied" && (
              <ClampStatus>Values applied to the layer.</ClampStatus>
            )}
          </CoordinateEditor>
        )}
        <InteractionHint>
          {selectingCompositePart
            ? "Select a composite part by clicking it in the scene."
            : "Drag white faces to move the layer and colored edges to rotate it."}
        </InteractionHint>
        <Legend>
          <LegendItem>
            <OriginSwatch />
            <span>Model origin (0, 0, 0)</span>
          </LegendItem>
          <LegendItem>
            <OriginalOriginSwatch />
            <span>Position when editing started</span>
          </LegendItem>
        </Legend>
        <Legend>
          <LegendItem>
            <FaceSwatch />
            <span>Side faces: move along the ground/surface</span>
          </LegendItem>
          <LegendItem>
            <FaceSwatch />
            <span>Top/bottom faces: move along box Z</span>
          </LegendItem>
          <LegendItem>
            <EdgeSwatch
              color={REPOSITIONABLE_BOX_DRAWING_STYLE.verticalEdgeColor.toCssColorString()}
            />
            <span>Vertical cyan edge: heading</span>
          </LegendItem>
          <LegendItem>
            <EdgeSwatch
              color={REPOSITIONABLE_BOX_DRAWING_STYLE.horizontalEdgeColor.toCssColorString()}
            />
            <span>Horizontal yellow edge: tilt</span>
          </LegendItem>
          <LegendItem>
            <EdgeSwatch
              color={REPOSITIONABLE_BOX_DRAWING_STYLE.freeEdgeColor.toCssColorString()}
              diagonal
            />
            <span>Diagonal orange edge: free 3D rotation</span>
          </LegendItem>
        </Legend>
        <Actions>
          <StyledButton
            primary
            disabled={clampStatus === "working"}
            onClick={clampToGround}
          >
            {clampStatus === "working"
              ? "Clamping..."
              : clampStatus === "success"
                ? "Ground clamped"
                : "Clamp to ground"}
          </StyledButton>
          <StyledButton primary onClick={reset}>
            Reset position
          </StyledButton>
          <StyledButton primary onClick={exportCatalog}>
            Export catalog
          </StyledButton>
          <StyledButton primary onClick={() => close(false)}>
            Cancel
          </StyledButton>
          <StyledButton primary onClick={() => close(true)}>
            Save
          </StyledButton>
        </Actions>
        {clampStatus === "unavailable" && (
          <ClampStatus>Ground height is unavailable</ClampStatus>
        )}
      </Panel>
    );
  }
);

const Panel = styled.div`
  position: fixed;
  right: 16px;
  top: 72px;
  z-index: 1000;
  width: min(360px, calc(100vw - 32px));
  max-height: calc(100vh - 88px);
  overflow: auto;
  padding: 16px;
  border-radius: 4px;
  background: ${(props) => props.theme.darkWithOverlay};
  pointer-events: auto;
`;

const CoordinateEditor = styled.div`
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid ${(props) => props.theme.grey};
`;

const SectionTitle = styled.div`
  margin: 10px 0 8px;
  color: ${(props) => props.theme.textLight};
  font-size: 13px;
  font-weight: 600;
`;

const FieldGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
`;

const Field = styled.div`
  min-width: 0;
`;

const FieldLabel = styled.label`
  display: block;
  margin-bottom: 4px;
  color: ${(props) => props.theme.textLight};
  font-size: 12px;
`;

const ApplyButton = styled(StyledButton)`
  margin-top: 10px;
`;

const Actions = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin-top: 10px;
`;

const Legend = styled.div`
  display: grid;
  gap: 4px;
  margin-top: 8px;
`;

const ModeControl = styled.div`
  margin-top: 10px;
`;

const PartSelection = styled.div`
  display: grid;
  gap: 8px;
  margin-top: 10px;
`;

const ClampStatus = styled.div`
  margin-top: 8px;
  color: ${(props) => props.theme.textLight};
  font-size: 12px;
`;

const LegendItem = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  color: ${(props) => props.theme.textLight};
  font-size: 12px;
`;

const InteractionHint = styled.div`
  margin-top: 10px;
  color: ${(props) => props.theme.textLight};
  font-size: 12px;
`;

const FaceSwatch = styled.span`
  width: 18px;
  height: 14px;
  flex: 0 0 auto;
  border: ${REPOSITIONABLE_BOX_DRAWING_STYLE.sideOutlineWidth}px solid
    ${REPOSITIONABLE_BOX_DRAWING_STYLE.sideOutlineColor.toCssColorString()};
  background: ${REPOSITIONABLE_BOX_DRAWING_STYLE.sideFillColor.toCssColorString()};
`;

const OriginSwatch = styled.span`
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  border: 2px solid white;
  border-radius: 50%;
  background: ${REPOSITIONABLE_ORIGIN_COLOR.toCssColorString()};
`;

const OriginalOriginSwatch = styled.span`
  width: 18px;
  height: 18px;
  flex: 0 0 auto;
  border: 3px solid ${REPOSITIONABLE_ORIGINAL_ORIGIN_COLOR.toCssColorString()};
  border-radius: 50%;
  background: transparent;
`;

const EdgeSwatch = styled.span<{ color: string; diagonal?: boolean }>`
  width: 20px;
  height: 0;
  flex: 0 0 auto;
  border-top: 3px solid ${(props) => props.color};
  transform: ${(props) => (props.diagonal ? "rotate(-35deg)" : "none")};
`;

export default RepositionLayerTool;
