import { runInAction } from "mobx";
import Result from "../../lib/Core/Result";
import { showShareRestoreAccessSummaryMessage } from "../../lib/Models/Authentication/CatalogAccessControl";
import WebMapServiceCatalogItem from "../../lib/Models/Catalog/Ows/WebMapServiceCatalogItem";
import CommonStrata from "../../lib/Models/Definition/CommonStrata";
import Terria, { LoginProfileServiceType } from "../../lib/Models/Terria";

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

  it("defers protected layers to login when Geoserver login is enabled", async function () {
    terria.configParameters.userProfileLoginServiceType =
      LoginProfileServiceType.Geoserver;

    await terria.applyInitData({
      fromShareRestore: true,
      initData: {
        workbench: [publicItem.uniqueId!, protectedItem.uniqueId!]
      }
    });

    expect(terria.workbench.contains(publicItem)).toBe(true);
    expect(terria.workbench.contains(protectedItem)).toBe(false);
    expect(terria.shareRestoreLoginPromptShown).toBe(1);
    expect(terria.shareRestorePendingLogin?.itemUniqueIds).toEqual([
      protectedItem.uniqueId!
    ]);
    expect(terria.shareRestoreAccessPromptShown).toBe(0);
  });

  it("shows summary modal without login defer when login service is not in-app", async function () {
    await terria.applyInitData({
      fromShareRestore: true,
      initData: {
        workbench: [publicItem.uniqueId!, protectedItem.uniqueId!]
      }
    });

    expect(terria.shareRestoreAccessPromptShown).toBe(1);
    expect(terria.shareRestorePendingLogin).toBeUndefined();
    showShareRestoreAccessSummaryMessage(terria.shareRestoreAccessSummary!);
    expect(terria.messageModal?.isVisible).toBe(true);
  });

  it("increments login prompt on each share restore while still anonymous", async function () {
    terria.configParameters.userProfileLoginServiceType =
      LoginProfileServiceType.Geoserver;

    await terria.applyInitData({
      fromShareRestore: true,
      initData: {
        workbench: [publicItem.uniqueId!, protectedItem.uniqueId!]
      }
    });
    expect(terria.shareRestoreLoginPromptShown).toBe(1);

    await terria.applyInitData({
      fromShareRestore: true,
      initData: {
        workbench: [publicItem.uniqueId!, protectedItem.uniqueId!]
      }
    });
    expect(terria.shareRestoreLoginPromptShown).toBe(2);
  });

  it("loads protected layers after login via resumeShareRestoreAfterLogin", async function () {
    terria.configParameters.userProfileLoginServiceType =
      LoginProfileServiceType.Geoserver;

    await terria.applyInitData({
      fromShareRestore: true,
      initData: {
        workbench: [publicItem.uniqueId!, protectedItem.uniqueId!]
      }
    });

    runInAction(() => {
      terria.userAuthToken = "test-token";
      terria.userProfile = "regione";
    });
    await terria.resumeShareRestoreAfterLogin();

    expect(terria.workbench.contains(protectedItem)).toBe(true);
    expect(terria.shareRestorePendingLogin).toBeUndefined();
    expect(terria.shareRestoreAccessPromptShown).toBe(0);
  });

  it("shows access denied summary when login group does not match protected layer", async function () {
    terria.configParameters.userProfileLoginServiceType =
      LoginProfileServiceType.Geoserver;

    await terria.applyInitData({
      fromShareRestore: true,
      initData: {
        workbench: [protectedItem.uniqueId!]
      }
    });

    runInAction(() => {
      terria.userAuthToken = "test-token";
      terria.userProfile = "basic";
    });
    await terria.resumeShareRestoreAfterLogin();

    expect(terria.workbench.contains(protectedItem)).toBe(false);
    expect(terria.shareRestoreAccessPromptShown).toBe(1);
    expect(terria.shareRestoreAccessSummary?.skipped[0].reason).toBe(
      "accessDenied"
    );
  });

  it("shows summary modal after dismissing pending login", async function () {
    terria.configParameters.userProfileLoginServiceType =
      LoginProfileServiceType.Geoserver;

    await terria.applyInitData({
      fromShareRestore: true,
      initData: {
        workbench: [protectedItem.uniqueId!]
      }
    });

    terria.dismissShareRestorePendingLogin();
    expect(terria.shareRestorePendingLogin).toBeUndefined();
    expect(terria.shareRestoreAccessPromptShown).toBe(1);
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

  it("shows modal when authenticated user lacks group access", async function () {
    runInAction(() => {
      terria.userAuthToken = "test-token";
      terria.userProfile = "basic";
    });

    await terria.applyInitData({
      fromShareRestore: true,
      initData: {
        workbench: [publicItem.uniqueId!, protectedItem.uniqueId!]
      }
    });

    expect(terria.workbench.contains(protectedItem)).toBe(false);
    expect(terria.shareRestoreLoginPromptShown).toBe(0);
    expect(terria.shareRestoreAccessPromptShown).toBe(1);
    expect(terria.shareRestorePendingLogin).toBeUndefined();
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
