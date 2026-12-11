import objectArrayTrait from "../Decorators/objectArrayTrait";
import primitiveTrait from "../Decorators/primitiveTrait";
import ModelTraits from "../ModelTraits";
import { traitClass } from "../Trait";
import mixTraits from "../mixTraits";
import UrlTraits from "./UrlTraits";
import WaterSurfaceTraits from "./WaterSurfaceTraits";

export class RiverWaterLevelTraits extends ModelTraits {
  @primitiveTrait({
    type: "number",
    name: "Longitude",
    description: "Longitude of the gauge or cross section, in degrees."
  })
  longitude?: number;

  @primitiveTrait({
    type: "number",
    name: "Latitude",
    description: "Latitude of the gauge or cross section, in degrees."
  })
  latitude?: number;

  @primitiveTrait({
    type: "number",
    name: "Height",
    description:
      "Height of the water surface before any rise, in metres above mean sea level."
  })
  height?: number;
}

@traitClass({
  description: `Simulates a river rising: the water starts from the river, at the height of its terrain profile raised by \`waterRise\` metres, and floods the land within \`halfWidth\` that it can reach. Levees and other high ground stop it until the water rises over them.

This is a simulation of levels, not a hydraulic model: it doesn't take into account how much water there is, how fast it flows, or levees giving way. It needs 3D terrain, and is only as good as the terrain's detail.`,
  example: {
    type: "river-flood",
    name: "river-flood example",
    url: "https://example.com/river.geojson",
    halfWidth: 400,
    waterRise: 2,
    id: "some unique id"
  }
})
export default class RiverFloodCatalogItemTraits extends mixTraits(
  UrlTraits,
  WaterSurfaceTraits
) {
  @primitiveTrait({
    type: "number",
    name: "Half width",
    description:
      "Distance from the river line, in metres, that the water can reach on each side."
  })
  halfWidth: number = 400;

  @primitiveTrait({
    type: "number",
    name: "Sample spacing",
    description:
      "Distance between terrain height samples along the river, in metres."
  })
  sampleSpacing: number = 25;

  @objectArrayTrait({
    type: RiverWaterLevelTraits,
    idProperty: "index",
    name: "Water levels",
    description:
      "Known heights of the water surface, for example at gauges or cross sections. The river's profile is interpolated between them instead of being read from the terrain."
  })
  waterLevels: RiverWaterLevelTraits[] = [];
}
