import classNames from "classnames";
import { action, runInAction } from "mobx";
import { observer } from "mobx-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
//import { useTheme } from "styled-components";
import Resource from "terriajs-cesium/Source/Core/Resource";
import Terria from "../../Models/Terria";
import ViewState from "../../ReactViewModels/ViewState";
import Box from "../../Styled/Box";
import Button from "../../Styled/Button";
import Input from "../../Styled/Input";
import Text from "../../Styled/Text";
import Icon from "../../Styled/Icon";
import Styles from "./login-panel.scss";
import DragWrapper from "../../ReactViews/Drag/DragWrapper";

interface Props {
  terria: Terria;
  viewState: ViewState;
  onClose?: () => void;
}

const LoginPanel = observer((props: Props) => {
  const { terria, viewState } = props;

  const [username, setUsername] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [messageKey, setMessageKey] = useState<string>();
  const [messageType, setMessageType] = useState<"error" | "info">("error");
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [showPassword, setShowPassword] = useState<boolean>(false);
  //const theme = useTheme();

  const { t } = useTranslation();

  useEffect(() => {
    setUsername("");
    setPassword("");
    setMessageKey(undefined);
    setMessageType("error");
    setIsLoading(false);
    setShowPassword(false);
    document.body.style.cursor = "default";
  }, [viewState.isLoginPanelVisible]);

  const panelClassName = classNames(Styles.panel, {
    [Styles.isVisible]: viewState.isLoginPanelVisible,
    [Styles.isLoading]: isLoading
  });

  const parseFirstGroupFromXml = (xmlText: string): string | undefined => {
    try {
      const doc = new DOMParser().parseFromString(xmlText, "application/xml");
      if (doc.getElementsByTagName("parsererror").length > 0) {
        return undefined;
      }
      const firstGroup = doc.getElementsByTagName("group")[0];
      const groupName = firstGroup?.textContent?.trim();
      return groupName || undefined;
    } catch {
      return undefined;
    }
  };

  const doLogin = action(async () => {
    if (terria.userAuthToken) {
      terria.userAuthToken = undefined;
      terria.userProfile = undefined;
      return;
    }

    if (!username?.trim() || !password?.trim()) {
      setMessageType("error");
      setMessageKey("login.loginPanelMissingFields");
      return;
    }

    if (terria.configParameters.userProfileLoginServiceUrl) {
      setIsLoading(true);
      setMessageKey(undefined);
      document.body.style.cursor = "wait";

      const header = `Basic ${btoa(
        String.fromCharCode(
          ...new TextEncoder().encode(`${username}:${password}`)
        )
      )}`;
      const loginServiceUrl =
        terria.configParameters.userProfileLoginServiceUrl;
      const resolvedLoginUrl = loginServiceUrl.includes("<username>")
        ? loginServiceUrl.replace("<username>", username)
        : loginServiceUrl;
      const resource = new Resource({
        url: terria.corsProxy.getURL(resolvedLoginUrl),
        headers: {
          Authorization: header,
          "Cache-Control": "no-cache, no-store, must-revalidate"
        }
      });
      resource
        .fetch()
        ?.then(async (res) => {
          if (res) {
            const profile = parseFirstGroupFromXml(String(res));
            if (!profile) {
              setMessageType("error");
              setMessageKey("login.loginPanelGenericError");
              return;
            }
            runInAction(() => {
              terria.userAuthToken = header;
              terria.userProfile = profile;
            });
            await terria.resumeShareRestoreAfterLogin();
            runInAction(() => {
              viewState.shareRestoreLoginContext = undefined;
              viewState.isLoginPanelVisible = false;
            });
          }
        })
        .catch((e) => {
          console.log(e);
          setMessageType("error");
          if (e.statusCode === 401) {
            setMessageKey("login.loginPanelInvalidCredentials");
          } else if (
            e.statusCode === 0 ||
            !e.statusCode ||
            e.response === "Proxy error"
          ) {
            setMessageKey("login.loginPanelConnectionProblem");
          } else {
            setMessageKey("login.loginPanelGenericError");
          }
        })
        .finally(() => {
          setIsLoading(false);
          document.body.style.cursor = "default";
        });
    }
  });

  const cancel = () => {
    runInAction(() => {
      terria.dismissShareRestorePendingLogin();
      viewState.shareRestoreLoginContext = undefined;
      viewState.isLoginPanelVisible = false;
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !isLoading) {
      doLogin();
    }
  };

  return (
    <DragWrapper>
      <div
        className={panelClassName}
        aria-hidden={!viewState.isLoginPanelVisible}
      >
        <div className={Styles.header}>
          <div className={classNames("drag-handle", Styles.btnPanelHeading)}>
            <span className={Styles.headerContent}>
              <Icon glyph={Icon.GLYPHS.lock} className={Styles.headerIcon} />
              <b>{t(($) => $.login.loginPanelHeader)}</b>
            </span>
          </div>
        </div>
        <div className={Styles.body}>
          {viewState.shareRestoreLoginContext && (
            <div
              className={classNames(Styles.messageBox, Styles.messageInfo)}
              style={{ marginBottom: "12px" }}
            >
              <Text style={{ textAlign: "center", fontSize: "0.8em" }}>
                {t(($) => $.share.restoreLoginPromptMessage, {
                  count: viewState.shareRestoreLoginContext.count,
                  names: viewState.shareRestoreLoginContext.names
                })}
              </Text>
            </div>
          )}
          <div className={Styles.fieldGroup}>
            <Text
              textLight
              style={{
                textAlign: "left",
                marginBottom: "4px",
                fontSize: "0.85em"
              }}
              title={t(($) => $.login.loginPanelUsernameTitle)}
            >
              {t(($) => $.login.loginPanelUsername)}
            </Text>
            <Input
              title={t(($) => $.login.loginPanelUsernameTitle)}
              required
              dark
              disabled={isLoading}
              value={username}
              onKeyDown={handleKeyDown}
              onChange={(e) => {
                setUsername(e.target.value);
                setMessageKey(undefined);
              }}
            />
          </div>
          <div className={Styles.fieldGroup}>
            <Text
              textLight
              style={{
                textAlign: "left",
                marginBottom: "4px",
                fontSize: "0.85em"
              }}
              title={t(($) => $.login.loginPanelPasswordTitle)}
            >
              {t(($) => $.login.loginPanelPassword)}
            </Text>
            <div className={Styles.passwordField}>
              <Input
                title={t(($) => $.login.loginPanelPasswordTitle)}
                required
                dark
                type={showPassword ? "text" : "password"}
                disabled={isLoading}
                value={password}
                onKeyDown={handleKeyDown}
                style={{ paddingRight: "36px" }}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setMessageKey(undefined);
                }}
              />
              {password.length > 0 && (
                <button
                  type="button"
                  className={classNames(Styles.passwordToggle, {
                    [Styles.passwordToggleActive]: showPassword
                  })}
                  onClick={() => setShowPassword((shown) => !shown)}
                  disabled={isLoading}
                  aria-pressed={showPassword}
                  title={
                    showPassword
                      ? t(($) => $.login.loginPanelHidePassword)
                      : t(($) => $.login.loginPanelShowPassword)
                  }
                >
                  <Icon glyph={Icon.GLYPHS.eye} />
                </button>
              )}
            </div>
          </div>
          {messageKey && (
            <div
              className={classNames(Styles.messageBox, {
                [Styles.messageError]: messageType === "error",
                [Styles.messageInfo]: messageType === "info"
              })}
            >
              <Text style={{ textAlign: "center", fontSize: "0.8em" }}>
                {t(messageKey as any)}
              </Text>
            </div>
          )}
          {isLoading && (
            <div className={Styles.loadingIndicator}>
              <Text
                textLight
                style={{ textAlign: "center", fontSize: "0.8em" }}
              >
                {t(($) => $.login.loginPanelLoading)}
              </Text>
            </div>
          )}
          <Box justifySpaceBetween className={Styles.buttonRow}>
            <Button
              primary
              shortMinHeight
              onClick={doLogin}
              disabled={isLoading}
              style={{
                fontSize: "0.85em",
                padding: "6px 20px",
                flex: 1,
                margin: "0 4px 0 0"
              }}
            >
              {t(($) => $.login.loginPanelOk)}
            </Button>
            <Button
              secondary
              shortMinHeight
              onClick={cancel}
              disabled={isLoading}
              style={{
                fontSize: "0.85em",
                padding: "6px 20px",
                flex: 1,
                margin: "0 0 0 4px"
              }}
            >
              {t(($) => $.login.loginPanelCancel)}
            </Button>
          </Box>
        </div>
      </div>
    </DragWrapper>
  );
});

export default LoginPanel;
