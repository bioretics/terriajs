import i18next from "i18next";
import { runInAction } from "mobx";
import { getName } from "../../ModelMixins/CatalogMemberMixin";
import { BaseModel } from "../Definition/Model";

type CatalogAccessControlledMember = BaseModel & {
  allowedGroups?: string[];
  hideWhenUnauthorized?: boolean;
};

/**
 * Returns the configured allowed groups for a member. Omitting `allowedGroups`
 * keeps a catalogue item publicly accessible. A dereferenced item inherits the
 * groups configured on its reference when the trait is missing; a member also
 * inherits from its parent catalogue group. A member value overrides.
 */
export function getCatalogAllowedGroups(item: BaseModel): string[] | undefined {
  const allowedGroups = (item as CatalogAccessControlledMember).allowedGroups;
  if (allowedGroups !== undefined) return allowedGroups;

  const sourceReference = item.sourceReference;
  if (sourceReference && sourceReference !== item) {
    const fromReference = getCatalogAllowedGroups(sourceReference);
    if (fromReference !== undefined) return fromReference;
  }

  for (const parentId of item.knownContainerUniqueIds) {
    const parent = item.terria.getModelById(BaseModel, parentId);
    if (!parent) continue;
    const fromParent = getCatalogAllowedGroups(parent);
    if (fromParent !== undefined) return fromParent;
  }

  return undefined;
}

/**
 * Returns whether a member opts into being hidden when access is denied. A
 * dereferenced item inherits this setting from its reference; a member also
 * inherits from its parent catalogue group when unset.
 */
export function getCatalogMemberHideWhenUnauthorized(item: BaseModel): boolean {
  const hideWhenUnauthorized = (item as CatalogAccessControlledMember)
    .hideWhenUnauthorized;
  if (hideWhenUnauthorized !== undefined) return hideWhenUnauthorized;

  const sourceReference = item.sourceReference;
  if (sourceReference && sourceReference !== item) {
    return getCatalogMemberHideWhenUnauthorized(sourceReference);
  }

  for (const parentId of item.knownContainerUniqueIds) {
    const parent = item.terria.getModelById(BaseModel, parentId);
    if (parent) return getCatalogMemberHideWhenUnauthorized(parent);
  }

  return false;
}

/**
 * Returns whether authentication should be used for this member. Reads stratum
 * values only (ignores the false default) so a parent group's setting applies
 * when the member leaves the trait unset. Member overrides group.
 */
export function getCatalogUseAuthentication(item: BaseModel): boolean {
  const own = item.traits?.useAuthentication?.getValue(item);
  if (own !== undefined) return Boolean(own);

  const sourceReference = item.sourceReference;
  if (sourceReference && sourceReference !== item) {
    return getCatalogUseAuthentication(sourceReference);
  }

  for (const parentId of item.knownContainerUniqueIds) {
    const parent = item.terria.getModelById(BaseModel, parentId);
    if (parent) return getCatalogUseAuthentication(parent);
  }

  return false;
}

export function canAccessCatalogMember(item: BaseModel): boolean {
  const allowedGroups = getCatalogAllowedGroups(item);
  // No allowedGroups → public.
  if (allowedGroups === undefined) return true;

  const { terria } = item;
  const userGroup = terria.userProfile;
  return (
    terria.isAuthenticated &&
    userGroup !== undefined &&
    allowedGroups.includes(userGroup)
  );
}

/**
 * Returns whether a catalogue member may be shown in UI listings. Restricted
 * members without `hideWhenUnauthorized` remain visible and show an access
 * message; members with `hideWhenUnauthorized` are hidden when access is denied.
 */
export function isCatalogMemberVisible(item: BaseModel): boolean {
  const allowedGroups = getCatalogAllowedGroups(item);
  if (allowedGroups === undefined) return true;

  return (
    !getCatalogMemberHideWhenUnauthorized(item) || canAccessCatalogMember(item)
  );
}

/** Shows the plain-language denial message for a blocked catalogue member. */
export function showCatalogAccessDeniedMessage(item: BaseModel) {
  const isAuthenticated = item.terria.isAuthenticated;
  runInAction(() => {
    item.terria.messageModal = {
      isVisible: true,
      header: isAuthenticated
        ? i18next.t(($) => $.access.accessDeniedTitle)
        : i18next.t(($) => $.access.authenticationRequiredTitle),
      message: isAuthenticated
        ? i18next.t(($) => $.access.accessDeniedMessage)
        : i18next.t(($) => $.access.authenticationRequiredMessage)
    };
  });
}

/**
 * Checks access and informs the user when access is denied. All catalogue
 * entry points use this before they create a request or alter the workbench.
 */
export function ensureCatalogMemberAccess(item: BaseModel): boolean {
  if (canAccessCatalogMember(item)) return true;

  showCatalogAccessDeniedMessage(item);
  return false;
}

/** True when the member has a group restriction (directly or inherited). */
export function isCatalogMemberAccessControlled(item: BaseModel): boolean {
  return getCatalogAllowedGroups(item) !== undefined;
}

/** Whether this member may be loaded when restoring a share/init snapshot. */
export function canRestoreCatalogMemberOnShare(item: BaseModel): boolean {
  return canAccessCatalogMember(item);
}

export type ShareRestoreSkipReason = "authenticationRequired" | "accessDenied";

export interface ShareRestoreAccessSummary {
  loaded: BaseModel[];
  skipped: Array<{ item: BaseModel; reason: ShareRestoreSkipReason }>;
}

/** Layers deferred during share restore until the user signs in. */
export interface ShareRestorePendingLogin {
  itemUniqueIds: readonly string[];
  displayNames?: readonly string[];
}

export function partitionShareRestoreSkips(
  summary: ShareRestoreAccessSummary
): {
  authRequired: ShareRestoreAccessSummary["skipped"];
  accessDenied: ShareRestoreAccessSummary["skipped"];
} {
  return {
    authRequired: summary.skipped.filter(
      (s) => s.reason === "authenticationRequired"
    ),
    accessDenied: summary.skipped.filter((s) => s.reason === "accessDenied")
  };
}

function shareRestoreSkipReason(item: BaseModel): ShareRestoreSkipReason {
  return item.terria.isAuthenticated
    ? "accessDenied"
    : "authenticationRequired";
}

/**
 * Splits share workbench candidates into loadable and skipped access-controlled
 * members, preserving order among loadable items.
 */
export function summarizeShareWorkbenchAccess(
  candidates: readonly BaseModel[]
): ShareRestoreAccessSummary {
  const loaded: BaseModel[] = [];
  const skipped: ShareRestoreAccessSummary["skipped"] = [];

  candidates.forEach((item) => {
    if (canAccessCatalogMember(item)) {
      loaded.push(item);
    } else if (isCatalogMemberAccessControlled(item)) {
      skipped.push({ item, reason: shareRestoreSkipReason(item) });
    } else {
      loaded.push(item);
    }
  });

  return { loaded, skipped };
}

/** One aggregated modal after share restore when some restricted layers were skipped. */
export function showShareRestoreAccessSummaryMessage(
  summary: ShareRestoreAccessSummary
): void {
  if (summary.skipped.length === 0) {
    return;
  }

  const names = summary.skipped.map(({ item }) => getName(item)).join(", ");
  const authCount = summary.skipped.filter(
    (s) => s.reason === "authenticationRequired"
  ).length;
  const deniedCount = summary.skipped.filter(
    (s) => s.reason === "accessDenied"
  ).length;
  const count = summary.skipped.length;
  const terria = summary.skipped[0].item.terria;

  let header: string;
  let message: string;

  if (authCount === count) {
    header = i18next.t(($) => $.access.authenticationRequiredTitle);
    message = i18next.t(($) => $.share.restoreSkippedAuthenticationMessage, {
      count,
      names
    });
  } else if (deniedCount === count) {
    header = i18next.t(($) => $.access.accessDeniedTitle);
    message = i18next.t(($) => $.share.restoreSkippedAccessDeniedMessage, {
      count,
      names
    });
  } else {
    header = i18next.t(($) => $.share.restoreSkippedMixedTitle);
    message = i18next.t(($) => $.share.restoreSkippedMixedMessage, {
      count,
      names,
      authCount,
      deniedCount
    });
  }

  runInAction(() => {
    terria.messageModal = {
      isVisible: true,
      header,
      message
    };
  });
}
