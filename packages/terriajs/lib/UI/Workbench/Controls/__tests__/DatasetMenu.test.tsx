import { runInAction } from "mobx";
import SplitDirection from "terriajs-cesium/Source/Scene/SplitDirection";
import { describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import CatalogMemberMixin from "../../../../ModelMixins/CatalogMemberMixin";
import { ConfigStrata } from "../../../../Models/Config/TerriaConfig";
import { addDatasets } from "../../../test/datasets";
import { renderOnMap } from "../../../test/renderOnMap";
import { Workbench } from "../../Workbench";

const openMenu = async (
  screen: Awaited<ReturnType<typeof renderOnMap>>["screen"]
) => {
  await userEvent.click(
    screen.getByRole("button", { name: "Show more actions" })
  );
};

describe("A dataset's menu", () => {
  it("compares the dataset without creating a copy", async () => {
    const { terria, screen } = await renderOnMap(<Workbench />);
    const [streets] = await addDatasets(terria, ["Streets"]);

    await openMenu(screen);
    await userEvent.click(screen.getByRole("menuitem", { name: "Compare" }));

    expect(terria.workbench.items).toHaveLength(1);
    expect(streets.splitDirection).toBe(SplitDirection.RIGHT);
    expect(terria.showSplitter).toBe(true);
  });

  it("can compare with a copy when configured", async () => {
    const { terria, screen } = await renderOnMap(<Workbench />);
    const [streets] = await addDatasets(terria, ["Streets"]);
    runInAction(() =>
      terria.configParameters.update(ConfigStrata.definition, {
        enableCompareLayerCopy: true
      })
    );

    await openMenu(screen);
    await userEvent.click(screen.getByRole("menuitem", { name: "Compare" }));

    await expect.poll(() => terria.workbench.items.length).toBe(2);
    const copy = terria.workbench.items.find((item) => item !== streets);
    expect(CatalogMemberMixin.isMixedInto(copy) ? copy.name : undefined).toBe(
      "Streets (copy)"
    );
    expect(streets.splitDirection).toBe(SplitDirection.RIGHT);
    expect(
      copy && "splitDirection" in copy ? copy.splitDirection : undefined
    ).toBe(SplitDirection.LEFT);
    expect(terria.showSplitter).toBe(true);
  });

  it("leaves out comparing where the map's config turns the splitter off", async () => {
    const { terria, screen } = await renderOnMap(<Workbench />);
    await addDatasets(terria, ["Streets"]);
    runInAction(() =>
      terria.configParameters.update(ConfigStrata.definition, {
        disableSplitter: true
      })
    );

    await openMenu(screen);

    await expect
      .element(screen.getByRole("menuitem", { name: "Remove" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("menuitem", { name: "Compare" }))
      .not.toBeInTheDocument();
  });
});
