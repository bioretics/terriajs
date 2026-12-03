import anyTrait from "../Decorators/anyTrait";
import ModelTraits from "../ModelTraits";
import { JsonObject } from "../../Core/Json";

export default class GltfFeatureInfoTraits extends ModelTraits {
  @anyTrait({
    name: "Feature info properties",
    description:
      "Key-value properties shown in Feature Info when the model is picked. Only these values are exposed to templates and the property table (not auto-derived from origin, url, etc.)."
  })
  featureInfoProperties?: JsonObject;
}
