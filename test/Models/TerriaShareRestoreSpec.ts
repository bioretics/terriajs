import { runInAction } from "mobx";
import Result from "../../lib/Core/Result";
import { showShareRestoreAccessSummaryMessage } from "../../lib/Models/Authentication/CatalogAccessControl";
import WebMapServiceCatalogItem from "../../lib/Models/Catalog/Ows/WebMapServiceCatalogItem";
import CommonStrata from "../../lib/Models/Definition/CommonStrata";
import Terria from "../../lib/Models/Terria";

describe("Terria share restore", function () {
  let terria: Terria;
  let publicItem: WebMapServiceCatalogItem;
  let protectedItem: WebMapServiceCatalogItem;

  beforeEach(function () {
    terria = new Terria({ baseUrl: "./" });
    publicItem = new WebMapServiceCatalogItem("public-item", terria);
    protectedItem = new WebMapServiceCatalogItem("protected-item", terria);
    protectedItem.setTrait(CommonStrata.definition, "allowedGroups", [
      "regione"
    ]);
    terria.addModel(publicItem);
    terria.addModel(protectedItem);

    spyOn(publicItem, "loadMapItems").and.returnValue(
      Promise.resolve(Result.none())
    );
    spyOn(protectedItem, "loadMapItems").and.returnValue(
      Promise.resolve(Result.none())
    );
  });

  it("skips protected workbench items without login and shows a summary", async function () {
    await terria.applyInitData({
      fromShareRestore: true,
      initData: {
        workbench: [publicItem.uniqueId!, protectedItem.uniqueId!]
      }
    });

    expect(terria.workbench.contains(publicItem)).toBe(true);
    expect(terria.workbench.contains(protectedItem)).toBe(false);
    expect(terria.shareRestoreAccessPromptShown).toBe(1);
    expect(terria.shareRestoreAccessSummary?.skipped.length).toBe(1);
    showShareRestoreAccessSummaryMessage(terria.shareRestoreAccessSummary!);
    expect(terria.messageModal?.isVisible).toBe(true);
  });

  it("shows the summary again after a second share restore while still unauthorised", async function () {
    await terria.applyInitData({
      fromShareRestore: true,
      initData: {
        workbench: [publicItem.uniqueId!, protectedItem.uniqueId!]
      }
    });
    expect(terria.shareRestoreAccessPromptShown).toBe(1);

    await terria.applyInitData({
      fromShareRestore: true,
      initData: {
        workbench: [publicItem.uniqueId!, protectedItem.uniqueId!]
      }
    });
    expect(terria.shareRestoreAccessPromptShown).toBe(2);
    showShareRestoreAccessSummaryMessage(terria.shareRestoreAccessSummary!);
    expect(terria.messageModal?.isVisible).toBe(true);
  });

  it("loads all workbench items when the user is authorised", async function () {
    runInAction(() => {
      terria.userAuthToken = "test-token";
      terria.userProfile = "regione";
    });

    await terria.applyInitData({
      fromShareRestore: true,
      initData: {
        workbench: [publicItem.uniqueId!, protectedItem.uniqueId!]
      }
    });

    expect(terria.workbench.contains(publicItem)).toBe(true);
    expect(terria.workbench.contains(protectedItem)).toBe(true);
    expect(terria.shareRestoreAccessPromptShown).toBe(0);
    expect(terria.shareRestoreAccessSummary).toBeUndefined();
    expect(terria.messageModal).toBeUndefined();
  });

  it("does not filter workbench when fromShareRestore is false", async function () {
    await terria.applyInitData({
      initData: {
        workbench: [publicItem.uniqueId!, protectedItem.uniqueId!]
      }
    });

    expect(terria.workbench.contains(publicItem)).toBe(true);
    expect(terria.workbench.contains(protectedItem)).toBe(true);
    expect(terria.messageModal).toBeUndefined();
  });
});
