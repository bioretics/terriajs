import { Side } from "../../Core/water/floodGrid";
import primitiveArrayTrait from "../Decorators/primitiveArrayTrait";
import primitiveTrait from "../Decorators/primitiveTrait";
import { traitClass } from "../Trait";
import mixTraits from "../mixTraits";
import WaterSurfaceTraits from "./WaterSurfaceTraits";

@traitClass({
  description: `Simulates a sea level rise over \`rectangle\`: the sea rises by \`waterRise\` metres and floods the land that it can reach from the sides of the rectangle in \`seaSides\`. Dunes, levees and other high ground stop it until the sea rises over them.

Mean sea level is taken from the EGM96 geoid, unless the terrain's heights are already relative to it (see \`terrainHeightReference\`). This is a simulation of levels, not a hydraulic model. It needs 3D terrain, and is only as good as the terrain's detail.`,
  example: {
    type: "sea-level-rise",
    name: "sea-level-rise example",
    rectangle: { west: 12.15, south: 44.35, east: 12.4, north: 44.75 },
    seaSides: ["east"],
    waterRise: 1,
    id: "some unique id"
  }
})
export default class SeaLevelRiseCatalogItemTraits extends mixTraits(
  WaterSurfaceTraits
) {
  @primitiveArrayTrait({
    type: "string",
    name: "Sea sides",
    description:
      'Sides of the rectangle that the sea comes in from: `"west"`, `"south"`, `"east"` or `"north"`. Leave out the sides that are on land, or the land below sea level along them would flood too.'
  })
  seaSides: Side[] = ["west", "south", "east", "north"];

  @primitiveTrait({
    type: "number",
    name: "Sea level height",
    description:
      "Height of mean sea level in the terrain's heights, in metres. Overrides the height worked out from `terrainHeightReference`."
  })
  seaLevelHeight?: number;
}
