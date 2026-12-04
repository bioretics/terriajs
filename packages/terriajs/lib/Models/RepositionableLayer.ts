import { action } from "mobx";
import Cartesian3 from "terriajs-cesium/Source/Core/Cartesian3";
import Matrix4 from "terriajs-cesium/Source/Core/Matrix4";
import RepositionableBoxDrawing from "./RepositionableBoxDrawing";
import Cesium from "./Cesium";
import { BaseModel } from "./Definition/Model";

export interface RepositionableLayerAdapter<
  TSnapshot,
  TItem extends BaseModel = BaseModel
> {
  readonly item: TItem;
  snapshot(): TSnapshot;
  defaultSnapshot(): TSnapshot;
  preview(modelMatrix: Matrix4): void;
  restore(snapshot: TSnapshot): void;
  restoreToDefault?(): void;
  /** Re-align the editing box after traits are restored to defaults. */
  syncEditorToRestoredState?(): void | Promise<void>;
  /** Persist session preview changes before the editor closes on save. */
  commitReposition?(): void;
  originPosition?(): Cartesian3 | undefined;
  activate?(boxDrawing: RepositionableBoxDrawing): void;
  deactivate?(): void;
}

export function getDefaultTrait<T>(
  item: BaseModel,
  trait: string
): T | undefined {
  for (const [stratumId, stratum] of item.strataTopToBottom) {
    if (
      stratumId !== "user" &&
      stratumId !== "edit" &&
      stratum[trait as keyof typeof stratum] !== undefined
    ) {
      return stratum[trait as keyof typeof stratum] as T;
    }
  }
  return undefined;
}

/**
 * Shared lifecycle for temporary repositioning tools.
 *
 * Provider-specific snapshot and preview behavior belongs in an adapter.
 * This class owns the editor lifecycle, feature-picking pause and cleanup.
 */
export default class RepositionableLayer<
  TSnapshot,
  TItem extends BaseModel = BaseModel
> {
  readonly snapshot: TSnapshot;
  private originalOriginPosition?: Cartesian3;
  private readonly previousFeaturePickingPaused: boolean;
  private finished = false;
  private disposed = false;
  private dataSourceAdded = false;
  private cancelPendingEditorSync?: () => void;

  constructor(
    readonly adapter: RepositionableLayerAdapter<TSnapshot, TItem>,
    readonly cesium: Cesium,
    readonly boxDrawing: RepositionableBoxDrawing
  ) {
    this.snapshot = adapter.snapshot();
    this.originalOriginPosition = adapter.originPosition?.();
    this.previousFeaturePickingPaused = cesium.isFeaturePickingPaused;
    cesium.isFeaturePickingPaused = true;

    this.boxDrawing.onChange = action(({ modelMatrix }) => {
      adapter.preview(modelMatrix);
      this.boxDrawing.setOriginMarkerPosition(adapter.originPosition?.());
    });
    this.boxDrawing.setOriginMarkerPosition(adapter.originPosition?.());
    this.boxDrawing.setOriginalOriginMarkerPosition(
      this.originalOriginPosition
    );
    adapter.activate?.(this.boxDrawing);
    const itemMapItems = (
      this.adapter.item as unknown as { mapItems?: unknown[] }
    ).mapItems;
    if (
      !itemMapItems?.some((mapItem) => mapItem === this.boxDrawing.dataSource)
    ) {
      void this.cesium.dataSources.add(this.boxDrawing.dataSource).then(() => {
        if (this.disposed) {
          void this.cesium.dataSources.remove(this.boxDrawing.dataSource);
          return;
        }
        this.dataSourceAdded = true;
        this.boxDrawing.dataSource.show = true;
      });
    } else {
      this.boxDrawing.dataSource.show = true;
    }
  }

  get item(): TItem {
    return this.adapter.item;
  }

  getOriginalOriginPosition(): Cartesian3 | undefined {
    return this.originalOriginPosition
      ? Cartesian3.clone(this.originalOriginPosition)
      : undefined;
  }

  setOriginalOriginPosition(position?: Cartesian3) {
    this.originalOriginPosition = position
      ? Cartesian3.clone(position)
      : undefined;
    this.boxDrawing.setOriginalOriginMarkerPosition(
      this.originalOriginPosition
    );
  }

  save() {
    if (this.finished) return;
    this.finished = true;
    this.adapter.commitReposition?.();
    this.dispose();
  }

  cancel() {
    if (this.finished) return;
    this.finished = true;
    this.adapter.restore(this.snapshot);
    this.dispose();
  }

  reset() {
    if (this.finished) return;
    this.finished = true;
    this.restoreDefault();
    this.dispose();
  }

  async restoreToDefault(): Promise<void> {
    if (this.finished) return;
    this.restoreDefault();
    const syncEditor = async () => {
      if (this.disposed || this.finished) return;
      await this.adapter.syncEditorToRestoredState?.();
      if (this.disposed || this.finished) return;
      this.boxDrawing.setOriginMarkerPosition(this.adapter.originPosition?.());
    };
    if (!this.adapter.syncEditorToRestoredState) {
      await syncEditor();
      return;
    }

    await new Promise<void>((resolve, reject) => {
      const { scene } = this.cesium;
      let completed = false;
      const finish = (error?: unknown) => {
        if (completed) return;
        completed = true;
        scene.postRender.removeEventListener(onPostRender);
        this.cancelPendingEditorSync = undefined;
        if (error === undefined) resolve();
        else reject(error);
      };
      const onPostRender = () => {
        scene.postRender.removeEventListener(onPostRender);
        this.cancelPendingEditorSync = undefined;
        void syncEditor().then(() => finish(), finish);
      };
      this.cancelPendingEditorSync = () => finish();
      scene.postRender.addEventListener(onPostRender);
      scene.requestRender();
    });
  }

  private restoreDefault() {
    if (this.adapter.restoreToDefault) {
      this.adapter.restoreToDefault();
    } else {
      this.adapter.restore(this.adapter.defaultSnapshot());
    }
  }

  async clampToGround(): Promise<boolean> {
    if (this.finished) return false;
    return this.boxDrawing.clampToGroundOnce();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;

    this.boxDrawing.enableScaling = false;
    this.boxDrawing.enableRotation = false;
    (
      this.boxDrawing as unknown as { stopInteractions(): void }
    ).stopInteractions();
    this.boxDrawing.dataSource.show = false;
    this.adapter.deactivate?.();
    this.cancelPendingEditorSync?.();
    if (this.dataSourceAdded) {
      this.dataSourceAdded = false;
      void this.cesium.dataSources.remove(this.boxDrawing.dataSource);
    }
    this.cesium.isFeaturePickingPaused = this.previousFeaturePickingPaused;
  }
}
