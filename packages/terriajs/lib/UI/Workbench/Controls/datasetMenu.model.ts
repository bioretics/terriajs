import i18next from "i18next";
import { action, runInAction } from "mobx";
import createGuid from "terriajs-cesium/Source/Core/createGuid";
import SplitDirection from "terriajs-cesium/Source/Scene/SplitDirection";
import addUserCatalogMember from "../../../Models/Catalog/addUserCatalogMember";
import SplitItemReference from "../../../Models/Catalog/CatalogReferences/SplitItemReference";
import CommonStrata from "../../../Models/Definition/CommonStrata";
import hasTraits from "../../../Models/Definition/hasTraits";
import type Terria from "../../../Models/Terria";
import SplitterTraits from "../../../Traits/TraitsClasses/SplitterTraits";
import type { WorkbenchDataset } from "../workbench.model";

/**
 * Whether the dataset can be shown on one side of the splitter.
 */
export const canCompareDataset = (
  terria: Terria,
  dataset: WorkbenchDataset
): boolean => {
  const { item } = dataset;
  return (
    !terria.configParameters.disableSplitter &&
    hasTraits(item, SplitterTraits, "splitDirection") &&
    hasTraits(item, SplitterTraits, "disableSplitter") &&
    !item.disableSplitter &&
    item.splitDirection !== undefined &&
    terria.currentViewer.canShowSplitter
  );
};

/**
 * Shows the splitter with this dataset on one side.
 */
export const compareDataset = action(
  (terria: Terria, dataset: WorkbenchDataset): void => {
    const { item } = dataset;
    if (!hasTraits(item, SplitterTraits, "splitDirection")) {
      return;
    }
    if (item.splitDirection === SplitDirection.NONE) {
      item.setTrait(CommonStrata.user, "splitDirection", SplitDirection.RIGHT);
    }
    terria.showSplitter = true;

    if (terria.configParameters.enableCompareLayerCopy) {
      const copy = new SplitItemReference(createGuid(), terria);
      copy.setTrait(CommonStrata.user, "splitSourceItemId", item.uniqueId);
      terria.addModel(copy);

      void copy
        .loadReference()
        .then(() => {
          runInAction(() => {
            const target = copy.target;
            if (!target) {
              return;
            }
            target.setTrait(
              CommonStrata.user,
              "name",
              i18next.t(($) => $.splitterTool.workbench.copyName, {
                name: dataset.name
              })
            );
            target.setTrait(
              CommonStrata.user,
              "splitDirection",
              item.splitDirection === SplitDirection.LEFT
                ? SplitDirection.RIGHT
                : SplitDirection.LEFT
            );
          });
          return addUserCatalogMember(terria, copy, { open: false });
        })
        .catch((error: unknown) => terria.raiseErrorToUser(error));
    }
  }
);
