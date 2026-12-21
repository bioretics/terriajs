import { createRef } from "react";
import { runInAction } from "mobx";
import { act, screen, waitFor } from "@testing-library/react";
import TerriaError from "../../../../../lib/Core/TerriaError";
import addUserCatalogMember from "../../../../../lib/Models/Catalog/addUserCatalogMember";
import GeoJsonCatalogItem from "../../../../../lib/Models/Catalog/CatalogItems/GeoJsonCatalogItem";
import CommonStrata from "../../../../../lib/Models/Definition/CommonStrata";
import ShareDataService from "../../../../../lib/Models/ShareDataService";
import Terria from "../../../../../lib/Models/Terria";
import ViewState from "../../../../../lib/ReactViewModels/ViewState";
import { ShareUrlWarning } from "../../../../../lib/ReactViews/Map/Panels/SharePanel/ShareUrl/ShareUrlWarning";
import {
  IShareUrlRef,
  ShareUrl
} from "../../../../../lib/ReactViews/Map/Panels/SharePanel/ShareUrl/ShareUrl";
import { renderWithContexts } from "../../../withContext";
import bikeRacksGeoJson from "../../../../../wwwroot/test/GeoJSON/bike_racks.geojson" with { type: "json" };

describe("ShareUrl", function () {
  let terria: Terria;
  let viewState: ViewState;
  let shareDataService: ShareDataService;

  beforeEach(function () {
    terria = new Terria({
      baseUrl: "./"
    });
    viewState = new ViewState({
      terria
    });
    shareDataService = new ShareDataService({ terria });
    shareDataService.init({ sharePrefix: "g" });
    spyOn(shareDataService, "getShareToken").and.callFake(() =>
      Promise.reject(
        TerriaError.from(
          Object.assign(new Error("fail"), { statusCode: 500 }),
          {
            title: "Error",
            message: "Something went wrong (500)",
            importance: 1
          }
        )
      )
    );
    runInAction(() => {
      terria.shareDataService = shareDataService;
    });
  });

  it("renders a long share link when shortening is disabled", async function () {
    const shareUrlRef = createRef<IShareUrlRef>();

    renderWithContexts(
      <ShareUrl
        ref={shareUrlRef}
        terria={terria}
        viewState={viewState}
        includeStories={false}
        shouldShorten={false}
      />,
      viewState
    );

    await waitFor(() => {
      expect(shareUrlRef.current?.url).toContain("start=");
    });
  });

  it("falls back to a long share link when getShareToken fails", async function () {
    const shareUrlRef = createRef<IShareUrlRef>();
    const raiseErrorToUser = spyOn(terria, "raiseErrorToUser");

    renderWithContexts(
      <ShareUrl
        ref={shareUrlRef}
        terria={terria}
        viewState={viewState}
        includeStories={false}
        shouldShorten
      />,
      viewState
    );

    await waitFor(
      () => {
        expect(shareUrlRef.current?.url).toContain("start=");
        expect(shareUrlRef.current?.url).not.toContain("Something went wrong");
        expect(raiseErrorToUser).toHaveBeenCalled();
      },
      { timeout: 5000 }
    );
  });

  it("only warns about local data that is still in the workbench", async function () {
    const model = new GeoJsonCatalogItem("local-layer", terria);
    const modelId = model.uniqueId;
    if (!modelId) {
      throw new Error("Expected the local GeoJSON model to have an id");
    }
    model.setTrait(CommonStrata.user, "name", "temp_layer_polygon.geojson");
    model.setFileInput(
      new Blob([JSON.stringify(bikeRacksGeoJson)], {
        type: "application/json"
      }) as File
    );
    terria.addModel(model);
    await addUserCatalogMember(terria, model);

    renderWithContexts(
      <ShareUrlWarning
        terria={terria}
        viewState={viewState}
        callback={() => {}}
      />,
      viewState
    );

    expect(await screen.findByText("temp_layer_polygon.geojson")).toBeVisible();

    act(() => runInAction(() => terria.workbench.remove(model)));
    expect(terria.workbench.itemIds).not.toContain(modelId);

    await waitFor(() => {
      expect(
        screen.queryByText("temp_layer_polygon.geojson")
      ).not.toBeInTheDocument();
    });
  });
});
