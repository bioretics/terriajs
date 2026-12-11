import primitiveTrait from "../Decorators/primitiveTrait";
import mixTraits from "../mixTraits";
import CatalogMemberTraits from "./CatalogMemberTraits";
import LegendOwnerTraits from "./LegendOwnerTraits";
import MappableTraits from "./MappableTraits";
import OpacityTraits from "./OpacityTraits";

export default class WaterSurfaceTraits extends mixTraits(
  OpacityTraits,
  MappableTraits,
  CatalogMemberTraits,
  LegendOwnerTraits
) {
  @primitiveTrait({
    type: "number",
    name: "Water rise",
    description: "How much the water level is raised, in metres."
  })
  waterRise: number = 0;

  @primitiveTrait({
    type: "number",
    name: "Maximum water rise",
    description: "Upper limit of the water rise control, in metres."
  })
  maximumWaterRise: number = 10;

  @primitiveTrait({
    type: "number",
    name: "Cell size",
    description:
      "Size, in metres, of the grid cells that the flood is worked out on. The terrain is read at half this distance and each cell takes its highest point, so use a size close to the width of the levees. Areas that would need more than 4 million cells use larger ones."
  })
  cellSize: number = 10;

  @primitiveTrait({
    type: "string",
    name: "Terrain height reference",
    description:
      'What the heights of the terrain in use are relative to: `"ellipsoid"` or `"orthometric"` (mean sea level). Cesium World Terrain and the terrains hosted on Cesium ion, including the Emilia-Romagna DTM, are relative to the ellipsoid. Use `"orthometric"` for a terrain tileset made from a DTM whose heights were not converted.'
  })
  terrainHeightReference: "ellipsoid" | "orthometric" = "ellipsoid";
}
