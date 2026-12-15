import { runInAction } from "mobx";
import SceneMode from "terriajs-cesium/Source/Scene/SceneMode";
import Terria from "../../lib/Models/Terria";
import ViewerMode, {
  getViewerType,
  isViewerMode,
  MAP_VIEW_MODES,
  setViewerMode
} from "../../lib/Models/ViewerMode";
import TerriaViewer from "../../lib/ViewModels/TerriaViewer";

describe("ViewerMode", function () {
  let terria: Terria;
  let viewer: TerriaViewer;

  beforeEach(function () {
    terria = new Terria({ baseUrl: "./" });
    viewer = terria.mainViewer;
  });

  describe("MAP_VIEW_MODES", function () {
    it("lists the supported view modes and cannot be changed", function () {
      expect(MAP_VIEW_MODES).toEqual(["3d", "3dsmooth", "2dcesium", "2d"]);
      expect(Object.isFrozen(MAP_VIEW_MODES)).toBe(true);
    });
  });

  describe("isViewerMode", function () {
    it("accepts each map view mode", function () {
      expect(MAP_VIEW_MODES.every(isViewerMode)).toBe(true);
    });

    it("rejects other names, including an object's own", function () {
      expect(isViewerMode("4d")).toBe(false);
      expect(isViewerMode("toString")).toBe(false);
      expect(isViewerMode("constructor")).toBe(false);
    });
  });

  describe("getViewerType", function () {
    it("maps view modes to Leaflet, Cesium or Cesium 2D", function () {
      expect(getViewerType("2d")).toBe(ViewerMode.Leaflet);
      expect(getViewerType("3d")).toBe(ViewerMode.Cesium);
      expect(getViewerType("3dsmooth")).toBe(ViewerMode.Cesium);
      expect(getViewerType("2dcesium")).toBe(ViewerMode.Cesium2D);
    });

    it("returns undefined for a name that isn't a view mode", function () {
      expect(getViewerType("toString")).toBeUndefined();
    });
  });

  describe("setViewerMode", function () {
    it("sets terrain for 3D and smooth 3D", function () {
      setViewerMode("3d", viewer);
      expect(viewer.viewerMode).toBe(ViewerMode.Cesium);
      expect(viewer.viewerOptions.useTerrain).toBe(true);

      setViewerMode("3dsmooth", viewer);
      expect(viewer.viewerMode).toBe(ViewerMode.Cesium);
      expect(viewer.viewerOptions.useTerrain).toBe(false);
    });

    it("switches between 3D and Cesium 2D", function () {
      const zoomIn = jasmine.createSpy("zoomIn");
      const scene = { mode: SceneMode.SCENE3D, camera: { zoomIn } };
      spyOnProperty(terria, "cesium", "get").and.returnValue({ scene } as any);

      setViewerMode("2dcesium", viewer);
      expect(viewer.viewerMode).toBe(ViewerMode.Cesium2D);
      expect(viewer.viewerOptions.useTerrain).toBe(false);
      expect(scene.mode).toBe(SceneMode.SCENE2D);
      expect(zoomIn).toHaveBeenCalledWith(0);

      setViewerMode("3dsmooth", viewer);
      expect(viewer.viewerMode).toBe(ViewerMode.Cesium);
      expect(scene.mode).toBe(SceneMode.SCENE3D);
    });

    it("switches to Leaflet while preserving the terrain choice", function () {
      setViewerMode("3d", viewer);
      setViewerMode("2d", viewer);

      expect(viewer.viewerMode).toBe(ViewerMode.Leaflet);
      expect(viewer.viewerOptions.useTerrain).toBe(true);
    });

    it("reports an invalid mode and changes nothing", function () {
      runInAction(() => {
        viewer.viewerMode = ViewerMode.Cesium;
      });
      const error = spyOn(console, "error");

      setViewerMode("toString" as never, viewer);

      expect(error).toHaveBeenCalled();
      expect(viewer.viewerMode).toBe(ViewerMode.Cesium);
    });
  });
});
