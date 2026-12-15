import { runInAction } from "mobx";
import SceneMode from "terriajs-cesium/Source/Scene/SceneMode";
import TerriaViewer from "../ViewModels/TerriaViewer";

enum ViewerMode {
  Cesium = "cesium",
  Cesium2D = "cesium2d",
  Leaflet = "leaflet"
}

/** The map's view modes: 3D with terrain, smooth 3D, Cesium 2D and Leaflet */
export const MAP_VIEW_MODES = Object.freeze([
  "3d",
  "3dsmooth",
  "2dcesium",
  "2d"
] as const);

export type MapViewMode = (typeof MAP_VIEW_MODES)[number];

export const isViewerMode = (mode: string): mode is MapViewMode =>
  (MAP_VIEW_MODES as readonly string[]).includes(mode);

/**
 * Returns the viewer type for the given viewer mode
 *
 * @param viewerMode A map view mode
 */
export function getViewerType(viewerMode: string): ViewerMode | undefined {
  // ViewerMode can either mean Leaflet|Cesium, the viewer's type, or
  // 3d|3dsmooth|2d, the view mode APIs use, for example to store the
  // preference in localStorage
  if (!isViewerMode(viewerMode)) {
    return undefined;
  }
  switch (viewerMode) {
    case "2d":
      return ViewerMode.Leaflet;
    case "2dcesium":
      return ViewerMode.Cesium2D;
    default:
      return ViewerMode.Cesium;
  }
}

export function setViewerMode(
  viewerMode: MapViewMode,
  viewer: TerriaViewer
): void {
  // Callers outside terriajs may not have the types to stop a wrong mode
  const viewerType = getViewerType(viewerMode);
  if (!viewerType) {
    console.error(
      `Trying to select ViewerMode ${viewerMode} that doesn't exist`
    );
    return;
  }
  runInAction(() => {
    viewer.viewerMode = viewerType;
    if (viewerType === ViewerMode.Cesium) {
      viewer.viewerOptions.useTerrain = viewerMode === "3d";
      if (viewer.terria.cesium) {
        viewer.terria.cesium.scene.mode = SceneMode.SCENE3D;
      }
    } else if (viewerType === ViewerMode.Cesium2D) {
      viewer.viewerOptions.useTerrain = false;
      if (viewer.terria.cesium) {
        viewer.terria.cesium.scene.mode = SceneMode.SCENE2D;
        // A zero zoom applies Cesium's existing 2D max-zoom clamp.
        viewer.terria.cesium.scene.camera.zoomIn(0);
      }
    }
  });
}

export default ViewerMode;
