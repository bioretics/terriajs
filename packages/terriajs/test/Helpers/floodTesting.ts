import GeographicTilingScheme from "terriajs-cesium/Source/Core/GeographicTilingScheme";
import CesiumMath from "terriajs-cesium/Source/Core/Math";
import TerrainProvider from "terriajs-cesium/Source/Core/TerrainProvider";
import GroundPrimitive from "terriajs-cesium/Source/Scene/GroundPrimitive";
import { cellAt } from "../../lib/Core/water/floodGrid";
import { MapItem } from "../../lib/ModelMixins/MappableMixin";

export function terrainFromHeights(
  heightAt: (longitude: number, latitude: number) => number
): TerrainProvider {
  return {
    availability: { computeMaximumLevelAtPosition: () => 10 },
    tilingScheme: new GeographicTilingScheme(),
    requestTileGeometry: () =>
      Promise.resolve({
        interpolateHeight: (
          _rectangle: unknown,
          longitude: number,
          latitude: number
        ) =>
          heightAt(
            CesiumMath.toDegrees(longitude),
            CesiumMath.toDegrees(latitude)
          )
      })
  } as unknown as TerrainProvider;
}

export function floodUniforms(mapItem: MapItem) {
  return (mapItem as unknown as GroundPrimitive).appearance.material.uniforms;
}

export function floodThreshold(
  mapItem: MapItem,
  rectangle: { west?: number; south?: number; east?: number; north?: number },
  longitude: number,
  latitude: number
): number | undefined {
  const { floodImage, gridSize, maximumRise } = floodUniforms(mapItem);
  const { x: columns, y: rows } = gridSize;
  const { west, south, east, north } = rectangle as Record<string, number>;
  const cell = cellAt(
    { west, south, east, north, columns, rows },
    longitude,
    latitude
  )!;
  const [r, g] = (floodImage as HTMLCanvasElement)
    .getContext("2d")!
    .getImageData(cell % columns, Math.floor(cell / columns), 1, 1).data;
  const packed = (r << 4) | (g >> 4);
  return packed === 4095 ? undefined : (packed / 4094) * maximumRise;
}
