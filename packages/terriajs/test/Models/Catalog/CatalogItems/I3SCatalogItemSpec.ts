import i18next from "i18next";
import { reaction, runInAction } from "mobx";
import BoundingSphere from "terriajs-cesium/Source/Core/BoundingSphere";
import Cartesian2 from "terriajs-cesium/Source/Core/Cartesian2";
import Cartesian3 from "terriajs-cesium/Source/Core/Cartesian3";
import CesiumMath from "terriajs-cesium/Source/Core/Math";
import HeadingPitchRoll from "terriajs-cesium/Source/Core/HeadingPitchRoll";
import Matrix4 from "terriajs-cesium/Source/Core/Matrix4";
import Resource from "terriajs-cesium/Source/Core/Resource";
import Transforms from "terriajs-cesium/Source/Core/Transforms";
import Cesium3DTileColorBlendMode from "terriajs-cesium/Source/Scene/Cesium3DTileColorBlendMode";
import Cesium3DTileContent from "terriajs-cesium/Source/Scene/Cesium3DTileContent";
import Cesium3DTileFeature from "terriajs-cesium/Source/Scene/Cesium3DTileFeature";
import Cesium3DTileset from "terriajs-cesium/Source/Scene/Cesium3DTileset";
import I3SDataProvider from "terriajs-cesium/Source/Scene/I3SDataProvider";
import ShadowMode from "terriajs-cesium/Source/Scene/ShadowMode";
import I3SCatalogItem from "../../../../lib/Models/Catalog/CatalogItems/I3SCatalogItem";
import CommonStrata from "../../../../lib/Models/Definition/CommonStrata";
import { refreshI3SModelMatrixFromTraits } from "../../../../lib/Models/RepositionableI3S";
import Terria from "../../../../lib/Models/Terria";
import "../../../SpecMain";

const mockLayerData = {
  href: "layers/0/",
  layerType: "3DObject",
  attributeStorageInfo: [],
  store: { rootNode: "mockRootNodeUrl", version: "1.6" },
  fullExtent: { xmin: 0, ymin: 1, xmax: 2, ymax: 3 },
  spatialReference: { wkid: 4326 },
  id: 0
};

const mockProviderData = {
  name: "mockProviderName",
  serviceVersion: "1.6",
  layers: [mockLayerData]
};

function getProvider(item: I3SCatalogItem): I3SDataProvider {
  const provider = item.mapItems.find(
    (mapItem): mapItem is I3SDataProvider => mapItem instanceof I3SDataProvider
  );
  if (!provider) throw new Error("Expected the I3S data provider");
  return provider;
}

function expectedI3SModelMatrix(
  sourceCenter: Cartesian3,
  targetCenter: Cartesian3,
  rotation: HeadingPitchRoll
) {
  const sourceFrameInverse = Matrix4.inverse(
    Transforms.eastNorthUpToFixedFrame(sourceCenter),
    new Matrix4()
  );
  return Matrix4.multiply(
    Transforms.headingPitchRollToFixedFrame(targetCenter, rotation),
    sourceFrameInverse,
    new Matrix4()
  );
}

describe("I3SCatalogItemSpec", function () {
  let item: I3SCatalogItem;
  const testUrl = "/test/Cesium3DTiles/tileset.json";

  beforeAll(function () {
    spyOn(Resource.prototype, "fetchJson").and.callFake(() => {
      return Promise.resolve(mockProviderData);
    });
    spyOn(Cesium3DTileset, "fromUrl").and.callFake(async () => {
      const tileset = new Cesium3DTileset({});
      const sourceSphere = new BoundingSphere(
        Cartesian3.fromDegrees(-122.4, 37.7, 45),
        100
      );
      /* @ts-expect-error Mock the root tile so that i3s property can be appended */
      tileset._root = {
        boundingSphere: BoundingSphere.clone(sourceSphere),
        updateTransform(modelMatrix: Matrix4) {
          this.boundingSphere = BoundingSphere.transform(
            sourceSphere,
            modelMatrix,
            this.boundingSphere
          );
        }
      };
      return tileset;
    });
  });

  beforeEach(function () {
    item = new I3SCatalogItem("test", new Terria());
    runInAction(() => {
      item.setTrait("definition", "url", testUrl);
      item.setTrait("definition", "allowFeaturePicking", true);
    });
  });

  it("should have a type and a typeName", function () {
    expect(I3SCatalogItem.type).toBe("i3s");
    expect(item.type).toBe("i3s");
    expect(item.typeName).toBe(i18next.t(($) => $.core.dataType.i3s));
  });

  it("supports zooming", function () {
    expect(item.disableZoomTo).toBeFalsy();
  });

  it("supports show info", function () {
    expect(item.disableAboutData).toBeFalsy();
  });

  it("is mappable", function () {
    expect(item.isMappable).toBeTruthy();
  });

  it("adds token to i3s provider resource", async function () {
    item.setTrait("definition", "token", "test-token");
    await item.loadMapItems();
    expect(getProvider(item).resource.url).toContain("token=test-token");
  });

  describe("after loading", function () {
    let dispose: () => void;
    beforeEach(async function () {
      try {
        await item.loadMapItems();
      } catch {}
      dispose = reaction(
        () => item.mapItems,
        () => {}
      );
    });

    afterEach(function () {
      dispose();
    });

    describe("mapItems", function () {
      it("has exactly 1 mapItem", function () {
        expect(item.mapItems.length).toBe(1);
      });

      describe("the mapItem", function () {
        it("should be a I3SDataProvider", function () {
          expect(item.mapItems[0] instanceof I3SDataProvider).toBeTruthy();
        });

        describe("the tileset", function () {
          it("sets `show`", function () {
            runInAction(() => item.setTrait("definition", "show", false));
            expect(getProvider(item).show).toBe(false);
          });

          it("sets the shadow mode", function () {
            runInAction(() => item.setTrait("definition", "shadows", "CAST"));
            const tileset = getProvider(item).layers[0].tileset;
            expect(tileset?.shadows).toBe(ShadowMode.CAST_ONLY);
          });

          it("sets the color blend mode", function () {
            runInAction(() => {
              item.setTrait("definition", "colorBlendMode", "REPLACE");
              const tileset = getProvider(item).layers[0].tileset;
              expect(tileset?.colorBlendMode).toBe(
                Cesium3DTileColorBlendMode.REPLACE
              );
            });
          });

          it("sets the color blend amount", function () {
            runInAction(() => {
              item.setTrait("user", "colorBlendAmount", 0.42);
              const tileset = getProvider(item).layers[0].tileset;
              expect(tileset?.colorBlendAmount).toBe(0.42);
            });
          });

          it("sets the shadow mode after blend", function () {
            runInAction(() => item.setTrait("definition", "shadows", "CAST"));
            const tileset = getProvider(item).layers[0].tileset;
            expect(tileset?.shadows).toBe(ShadowMode.CAST_ONLY);
          });

          it("sets the style", function () {
            runInAction(() =>
              item.setTrait("definition", "style", {
                show: "${ZipCode} === '19341'"
              })
            );
            const tileset = getProvider(item).layers[0].tileset;
            expect(tileset?.style).toBe(item.cesiumTileStyle);
          });
        });
      });
    });

    it("applies saved transforms and preserves live matrices during repositioning", function () {
      const provider = getProvider(item);
      const tileset = provider.layers[0].tileset;
      if (!tileset) throw new Error("Expected the mocked I3S tileset");
      const sourceCenter = Cartesian3.clone(tileset.boundingSphere.center);

      const firstOrigin = {
        longitude: -122.4,
        latitude: 37.7,
        height: 45
      };
      const rotation = { heading: 25, pitch: -4, roll: 3 };
      item.setTrait(CommonStrata.user, "origin", firstOrigin);
      item.setTrait(CommonStrata.user, "rotation", rotation);

      const firstPosition = Cartesian3.fromDegrees(
        firstOrigin.longitude,
        firstOrigin.latitude,
        firstOrigin.height
      );
      const firstRotation = HeadingPitchRoll.fromDegrees(
        rotation.heading,
        rotation.pitch,
        rotation.roll
      );
      const expectedFirstMatrix = expectedI3SModelMatrix(
        sourceCenter,
        firstPosition,
        firstRotation
      );
      expect(
        tileset.modelMatrix.equalsEpsilon(
          expectedFirstMatrix,
          CesiumMath.EPSILON6
        )
      ).toBeTrue();

      const previewMatrix = Matrix4.fromTranslationQuaternionRotationScale(
        Cartesian3.fromDegrees(-122.41, 37.71, 50),
        Transforms.headingPitchRollQuaternion(
          Cartesian3.fromDegrees(-122.41, 37.71, 50),
          HeadingPitchRoll.fromDegrees(40, 0, 0)
        ),
        Cartesian3.ONE
      );
      item.setRepositioningEditActive(true);
      tileset.modelMatrix = Matrix4.clone(previewMatrix);
      item.setTrait(CommonStrata.user, "origin", {
        longitude: -122.42,
        latitude: 37.72,
        height: 55
      });
      void item.mapItems;
      const secondPosition = Cartesian3.fromDegrees(-122.42, 37.72, 55);
      const expectedSecondMatrix = expectedI3SModelMatrix(
        sourceCenter,
        secondPosition,
        firstRotation
      );
      expect(
        tileset.modelMatrix.equalsEpsilon(previewMatrix, CesiumMath.EPSILON6)
      ).toBeTrue();

      item.setRepositioningEditActive(false);
      void item.mapItems;
      expect(
        tileset.modelMatrix.equalsEpsilon(
          expectedSecondMatrix,
          CesiumMath.EPSILON6
        )
      ).toBeTrue();
    });

    it("reapplies default traits after a reset while keeping the editor active", function () {
      const provider = getProvider(item);
      const tileset = provider.layers[0].tileset;
      if (!tileset) throw new Error("Expected the mocked I3S tileset");

      item.setTrait(CommonStrata.definition, "origin", {
        longitude: -122.4,
        latitude: 37.7,
        height: 45
      });
      item.setTrait(CommonStrata.definition, "rotation", {
        heading: 25,
        pitch: -4,
        roll: 3
      });
      void item.mapItems;
      const defaultMatrix = Matrix4.clone(tileset.modelMatrix);

      item.setRepositioningEditActive(true);
      tileset.modelMatrix = Matrix4.fromTranslation(
        Cartesian3.fromDegrees(-122.5, 37.8, 80)
      );
      item.setTrait(CommonStrata.user, "origin", {
        longitude: -122.5,
        latitude: 37.8,
        height: 80
      });
      item.setTrait(CommonStrata.user, "origin", undefined);
      item.setTrait(CommonStrata.user, "rotation", undefined);
      item.setTrait(CommonStrata.user, "scale", undefined);

      refreshI3SModelMatrixFromTraits(item);

      expect(item.isRepositioningEditActive).toBeTrue();
      expect(
        tileset.modelMatrix.equalsEpsilon(defaultMatrix, CesiumMath.EPSILON6)
      ).toBeTrue();
    });

    it("correctly builds `Feature` from picked Cesium3DTileFeature", async function () {
      const picked = new Cesium3DTileFeature(
        {} as unknown as Cesium3DTileContent,
        0
      );
      /* @ts-expect-error - mock i3sNode */
      picked._content = {
        tile: {
          i3sNode: {
            parent: undefined,
            loadFields: () => new Promise((f) => f(null)),
            getFieldsForFeature: () => ({})
          }
        }
      };
      /* @ts-expect-error - mock featureId */
      picked._batchId = 0;

      const feature = await item.buildFeatureFromPickResult(
        Cartesian2.ZERO,
        picked
      );
      expect(feature).toBeDefined();
      if (feature) {
        expect(feature._cesium3DTileFeature).toBe(picked);
      }
    });
  });
});
