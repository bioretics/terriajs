import { observer } from "mobx-react";
import { FC } from "react";
import { useTranslation } from "react-i18next";
import RepositionableMixin from "../../../ModelMixins/RepositionableMixin";
import Cesium from "../../../Models/Cesium";
import { BaseModel } from "../../../Models/Definition/Model";
import ViewerMode from "../../../Models/ViewerMode";
import ViewState from "../../../ReactViewModels/ViewState";
import { StyledButton } from "../../../Styled/Button";

interface Props {
  item: BaseModel;
  viewState: ViewState;
}

const RepositionLayerControl: FC<Props> = observer(({ item, viewState }) => {
  const { t } = useTranslation();
  if (
    !RepositionableMixin.isMixedInto(item) ||
    item.isRepositionable !== true ||
    viewState.terria.mainViewer.viewerMode !== ViewerMode.Cesium ||
    !(viewState.terria.currentViewer instanceof Cesium)
  ) {
    return null;
  }

  const cesium = viewState.terria.currentViewer;
  const readiness = item.getRepositioningReadiness();
  const readinessMessage = readiness.ready
    ? undefined
    : t(($) => $.workbench.repositionReadiness[readiness.reason]);

  return (
    <StyledButton
      fullWidth
      disabled={!readiness.ready}
      title={readinessMessage}
      aria-label={
        readinessMessage
          ? `${t(($) => $.workbench.repositionLayer)}: ${readinessMessage}`
          : t(($) => $.workbench.repositionLayer)
      }
      onClick={() => {
        if (!readiness.ready) return;
        viewState.openTool({
          toolName: "Reposition layer",
          getToolComponent: () =>
            import("../../Tools/RepositionLayer/RepositionLayerTool").then(
              (module) => module.default
            ),
          params: { item, cesium, viewState }
        });
      }}
    >
      {t(($) => $.workbench.repositionLayer)}
    </StyledButton>
  );
});

export default RepositionLayerControl;
