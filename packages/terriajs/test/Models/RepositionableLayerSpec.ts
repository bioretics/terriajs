import Matrix4 from "terriajs-cesium/Source/Core/Matrix4";
import Cartesian3 from "terriajs-cesium/Source/Core/Cartesian3";
import Quaternion from "terriajs-cesium/Source/Core/Quaternion";
import RepositionableBoxDrawing, {
  RepositionableBoxDrawingChangeParams
} from "../../lib/Models/RepositionableBoxDrawing";
import Cesium from "../../lib/Models/Cesium";
import RepositionableLayer, {
  RepositionableLayerAdapter
} from "../../lib/Models/RepositionableLayer";
import { BaseModel } from "../../lib/Models/Definition/Model";
import RepositionableMixin from "../../lib/ModelMixins/RepositionableMixin";
import Terria from "../../lib/Models/Terria";
import Cesium3DTilesCatalogItem from "../../lib/Models/Catalog/CatalogItems/Cesium3DTilesCatalogItem";
import AssImpCatalogItem from "../../lib/Models/Catalog/Gltf/AssImpCatalogItem";
import GltfCatalogItem from "../../lib/Models/Catalog/Gltf/GltfCatalogItem";
import CommonStrata from "../../lib/Models/Definition/CommonStrata";
import I3SCatalogItem from "../../lib/Models/Catalog/CatalogItems/I3SCatalogItem";
import CompositeCatalogItem from "../../lib/Models/Catalog/CatalogItems/CompositeCatalogItem";
import {
  createCompositeTransform,
  getCompositeTransformation
} from "../../lib/Models/RepositionableComposite";
import { getRepositionableLayerReadiness } from "../../lib/Models/RepositionableLayerReadiness";
import {
  clearUserRepositionOverrides,
  defaultTransformation,
  hasUserRepositionOverrides,
  previewWholeTransformation
} from "../../lib/Models/Repositionable3DTiles";
import { exportRepositionableCatalog } from "../../lib/Models/RepositionableCatalogExport";

describe("RepositionableLayer", function () {
  it("marks 3D Tiles catalog items as repositionable", function () {
    const terria = new Terria();
    const item = new Cesium3DTilesCatalogItem("test", terria);

    expect(RepositionableMixin.isMixedInto(item)).toBeTrue();
  });

  it("marks glTF catalog items as repositionable", function () {
    const terria = new Terria();
    const item = new GltfCatalogItem("test", terria);

    expect(RepositionableMixin.isMixedInto(item)).toBeTrue();
  });

  it("marks AssImp catalog items as repositionable through the glTF mixin", function () {
    const terria = new Terria();
    const item = new AssImpCatalogItem("test", terria);

    expect(RepositionableMixin.isMixedInto(item)).toBeTrue();
  });

  it("marks I3S catalog items as repositionable", function () {
    const terria = new Terria();
    const item = new I3SCatalogItem("test", terria);

    expect(RepositionableMixin.isMixedInto(item)).toBeTrue();
  });

  it("marks composite catalog items as repositionable", function () {
    const terria = new Terria();
    const item = new CompositeCatalogItem("test", terria);

    expect(RepositionableMixin.isMixedInto(item)).toBeTrue();
  });

  it("reports provider readiness for the supported model layer types", function () {
    const terria = new Terria();

    expect(
      getRepositionableLayerReadiness(
        new Cesium3DTilesCatalogItem("tiles", terria)
      )
    ).toEqual({ ready: false, reason: "missingMapItem" });
    expect(
      getRepositionableLayerReadiness(new GltfCatalogItem("gltf", terria))
    ).toEqual({ ready: false, reason: "missingOrigin" });
    expect(
      getRepositionableLayerReadiness(new AssImpCatalogItem("assimp", terria))
    ).toEqual({ ready: false, reason: "missingOrigin" });
    expect(
      getRepositionableLayerReadiness(new I3SCatalogItem("i3s", terria))
    ).toEqual({ ready: false, reason: "missingMapItem" });
    expect(
      getRepositionableLayerReadiness(
        new CompositeCatalogItem("composite", terria)
      )
    ).toEqual({ ready: false, reason: "missingCompositeChildren" });
  });

  it("round-trips editable whole-composite coordinates and rotation", function () {
    const initial = Matrix4.fromTranslationQuaternionRotationScale(
      Cartesian3.fromDegrees(-122.3, 37.8, 41),
      Quaternion.IDENTITY,
      new Cartesian3(250, 250, 250)
    );
    const requested = {
      latitude: 47.6,
      longitude: -122.3,
      height: 85,
      heading: 23,
      pitch: -8,
      roll: 12
    };

    const updated = createCompositeTransform(initial, requested);
    const actual = getCompositeTransformation(updated);

    expect(actual).toBeDefined();
    expect(actual?.latitude).toBeCloseTo(requested.latitude, 6);
    expect(actual?.longitude).toBeCloseTo(requested.longitude, 6);
    expect(actual?.height).toBeCloseTo(requested.height, 3);
    expect(actual?.heading).toBeCloseTo(requested.heading, 6);
    expect(actual?.pitch).toBeCloseTo(requested.pitch, 6);
    expect(actual?.roll).toBeCloseTo(requested.roll, 6);
    expect(Matrix4.getScale(updated, new Cartesian3()).x).toBeCloseTo(250);
  });

  it("requires the catalog reposition flag", function () {
    const terria = new Terria();
    const item = new GltfCatalogItem("test", terria);

    expect(item.isRepositionable).toBeFalse();
    item.setTrait(CommonStrata.definition, "isRepositionable", true);

    expect(item.isRepositionable).toBeTrue();
  });

  it("uses definition traits as the 3D Tiles reset baseline", function () {
    const item = new Cesium3DTilesCatalogItem("test", new Terria());
    item.setTrait(CommonStrata.definition, "origin", {
      latitude: 37.8,
      longitude: -122.3,
      height: 41
    });
    item.setTrait(CommonStrata.definition, "rotation", {
      heading: 12,
      pitch: 3,
      roll: 4
    });
    item.setTrait(CommonStrata.definition, "scale", 2);
    item.setTrait(CommonStrata.user, "origin", {
      latitude: 45,
      longitude: 10,
      height: 100
    });

    const baseline = defaultTransformation(item);

    expect(baseline.latitude).toBeCloseTo(37.8, 5);
    expect(baseline.longitude).toBeCloseTo(-122.3, 5);
    expect(baseline.height).toBeCloseTo(41, 3);
    expect(baseline.heading).toBeCloseTo(12, 4);
    expect(baseline.pitch).toBeCloseTo(3, 4);
    expect(baseline.roll).toBeCloseTo(4, 4);
    expect(baseline.scale).toBeCloseTo(2, 5);
    expect(hasUserRepositionOverrides(item)).toBeTrue();

    clearUserRepositionOverrides(item);

    expect(hasUserRepositionOverrides(item)).toBeFalse();
    expect(item.origin.latitude).toBeCloseTo(37.8, 5);
    expect(item.origin.longitude).toBeCloseTo(-122.3, 5);
  });

  it("moves composite members by the same world-space delta", function () {
    const item = new Cesium3DTilesCatalogItem("member", new Terria());
    const aggregateCenter = Cartesian3.fromDegrees(-122.3, 37.8, 0);
    const memberPosition = Cartesian3.fromDegrees(-122.299, 37.801, 25);
    const delta = new Cartesian3(120, -40, 15);
    const initialItemMatrix = Matrix4.fromTranslationQuaternionRotationScale(
      memberPosition,
      Quaternion.IDENTITY,
      Cartesian3.ONE
    );
    const editedCenter = Cartesian3.add(
      aggregateCenter,
      delta,
      new Cartesian3()
    );
    const editedBox = Matrix4.fromTranslationQuaternionRotationScale(
      editedCenter,
      Quaternion.IDENTITY,
      new Cartesian3(100, 100, 100)
    );

    previewWholeTransformation(
      item,
      editedBox,
      aggregateCenter,
      initialItemMatrix
    );

    const actualPosition = Cartesian3.fromDegrees(
      item.origin.longitude!,
      item.origin.latitude!,
      item.origin.height!
    );
    const expectedPosition = Cartesian3.add(
      memberPosition,
      delta,
      new Cartesian3()
    );
    expect(Cartesian3.distance(actualPosition, expectedPosition)).toBeLessThan(
      0.02
    );
  });

  function createHarness(
    addDataSource: (dataSource: unknown) => Promise<unknown> = () =>
      Promise.resolve(true),
    removeDataSource: (dataSource: unknown) => boolean = () => true
  ) {
    let restoredSnapshot: unknown;
    let previewCount = 0;
    let activated = false;
    let deactivated = false;
    const originPosition = Cartesian3.fromDegrees(-122.3, 37.8, 41);

    const item = {} as BaseModel;
    const boxDrawing = {
      enableScaling: true,
      enableRotation: true,
      dataSource: { show: false },
      clampToGroundOnce: jasmine
        .createSpy("clampToGroundOnce")
        .and.returnValue(Promise.resolve(true)),
      setOriginMarkerPosition: jasmine.createSpy("setOriginMarkerPosition"),
      setOriginalOriginMarkerPosition: jasmine.createSpy(
        "setOriginalOriginMarkerPosition"
      ),
      stopInteractions: jasmine.createSpy("stopInteractions")
    } as unknown as RepositionableBoxDrawing;

    const addDataSourceSpy = jasmine
      .createSpy("add")
      .and.callFake(addDataSource);
    const cesium = {
      isFeaturePickingPaused: false,
      dataSources: {
        add: addDataSourceSpy,
        remove: jasmine.createSpy("remove").and.callFake(removeDataSource)
      }
    } as unknown as Cesium;

    const adapter: RepositionableLayerAdapter<string, BaseModel> = {
      item,
      snapshot: () => "original",
      defaultSnapshot: () => "default",
      originPosition: () => originPosition,
      preview: () => {
        previewCount++;
      },
      restore: (snapshot) => {
        restoredSnapshot = snapshot;
      },
      activate: () => {
        activated = true;
      },
      deactivate: () => {
        deactivated = true;
      }
    };

    const controller = new RepositionableLayer(adapter, cesium, boxDrawing);
    return {
      controller,
      adapter,
      boxDrawing,
      addDataSourceSpy,
      originPosition,
      cesium,
      get restoredSnapshot() {
        return restoredSnapshot;
      },
      get previewCount() {
        return previewCount;
      },
      get activated() {
        return activated;
      },
      get deactivated() {
        return deactivated;
      }
    };
  }

  it("captures the adapter snapshot and previews matrix changes", async function () {
    const harness = createHarness();
    await Promise.resolve();

    expect(harness.controller.snapshot).toBe("original");
    expect(harness.activated).toBeTrue();
    expect(harness.cesium.isFeaturePickingPaused).toBeTrue();
    expect(harness.boxDrawing.dataSource.show).toBeTrue();
    expect(harness.boxDrawing.setOriginMarkerPosition).toHaveBeenCalledWith(
      harness.originPosition
    );
    expect(
      harness.boxDrawing.setOriginalOriginMarkerPosition
    ).toHaveBeenCalledWith(harness.originPosition);

    harness.boxDrawing.onChange?.({
      modelMatrix: Matrix4.IDENTITY,
      isFinished: false
    } as RepositionableBoxDrawingChangeParams);

    expect(harness.previewCount).toBe(1);
    expect(harness.boxDrawing.setOriginMarkerPosition).toHaveBeenCalledTimes(2);
  });

  it("preserves and updates the original origin marker", function () {
    const harness = createHarness();
    const updatedOrigin = Cartesian3.fromDegrees(-122.31, 37.81, 42);

    expect(harness.controller.getOriginalOriginPosition()).toEqual(
      harness.originPosition
    );

    harness.controller.setOriginalOriginPosition(updatedOrigin);

    expect(harness.controller.getOriginalOriginPosition()).toEqual(
      updatedOrigin
    );
    expect(
      harness.boxDrawing.setOriginalOriginMarkerPosition
    ).toHaveBeenCalledWith(updatedOrigin);
  });

  it("restore on cancel and cleanly disposes", function () {
    const harness = createHarness();

    harness.controller.cancel();

    expect(harness.restoredSnapshot).toBe("original");
    expect(harness.deactivated).toBeTrue();
    expect(harness.boxDrawing.enableScaling).toBeFalse();
    expect(harness.boxDrawing.enableRotation).toBeFalse();
    expect(harness.boxDrawing.dataSource.show).toBeFalse();
    expect(harness.cesium.isFeaturePickingPaused).toBeFalse();
  });

  it("does not restore on save", function () {
    const harness = createHarness();

    harness.controller.save();

    expect(harness.restoredSnapshot).toBeUndefined();
    expect(harness.deactivated).toBeTrue();
  });

  it("restores the default snapshot on reset", function () {
    const harness = createHarness();

    harness.controller.reset();

    expect(harness.restoredSnapshot).toBe("default");
    expect(harness.deactivated).toBeTrue();
  });

  it("restores defaults in place without ending the session", async function () {
    const harness = createHarness();
    await Promise.resolve();

    harness.controller.restoreToDefault();

    expect(harness.restoredSnapshot).toBe("default");
    expect(harness.deactivated).toBeFalse();
    expect(harness.boxDrawing.dataSource.show).toBeTrue();
    expect(harness.cesium.isFeaturePickingPaused).toBeTrue();
  });

  it("delegates ground clamping to BoxDrawing", async function () {
    const harness = createHarness();

    const result = await harness.controller.clampToGround();

    expect(result).toBeTrue();
    expect(harness.boxDrawing.clampToGroundOnce).toHaveBeenCalledTimes(1);
  });

  it("is safe to dispose more than once", async function () {
    const harness = createHarness();
    await Promise.resolve();

    harness.controller.dispose();
    harness.controller.dispose();

    expect(harness.cesium.dataSources.remove).toHaveBeenCalledTimes(1);
  });

  it("removes its data source if disposed before the add finishes", async function () {
    let resolveAdd!: () => void;
    const addedDataSources = new Set<unknown>();
    const addPromise = new Promise<void>((resolve) => {
      resolveAdd = resolve;
    });
    const harness = createHarness(
      (dataSource) =>
        addPromise.then(() => {
          addedDataSources.add(dataSource);
          return dataSource;
        }),
      (dataSource) => addedDataSources.delete(dataSource)
    );

    harness.controller.dispose();
    expect(harness.cesium.dataSources.remove).not.toHaveBeenCalled();

    resolveAdd();
    await harness.addDataSourceSpy.calls.mostRecent().returnValue;

    expect(addedDataSources.has(harness.boxDrawing.dataSource)).toBeFalse();
    expect(harness.cesium.dataSources.remove).toHaveBeenCalledTimes(1);
    expect(harness.cesium.dataSources.remove).toHaveBeenCalledWith(
      harness.boxDrawing.dataSource
    );
  });

  it("exports definition and user strata in a reloadable init source", async function () {
    const terria = new Terria();
    const item = new GltfCatalogItem("repositioned-layer", terria);
    item.setTrait(CommonStrata.definition, "name", "Repositioned Layer");
    item.setTrait(CommonStrata.user, "isRepositionable", true);

    const exported = exportRepositionableCatalog(item);
    const json = JSON.parse(await exported.blob.text());

    expect(exported.filename).toBe("repositioned-layer.json");
    expect(json.workbench).toEqual(["repositioned-layer"]);
    expect(json.models["repositioned-layer"].definition.name).toBe(
      "Repositioned Layer"
    );
    expect(json.models["repositioned-layer"].user.isRepositionable).toBe(true);
  });
});
