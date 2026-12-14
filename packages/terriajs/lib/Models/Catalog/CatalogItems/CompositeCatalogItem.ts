import i18next from "i18next";
import {
  action,
  autorun,
  computed,
  observable,
  runInAction,
  makeObservable
} from "mobx";
import DeveloperError from "terriajs-cesium/Source/Core/DeveloperError";
import filterOutUndefined from "../../../Core/filterOutUndefined";
import isDefined from "../../../Core/isDefined";
import Result from "../../../Core/Result";
import CatalogMemberMixin from "../../../ModelMixins/CatalogMemberMixin";
import MappableMixin, { MapItem } from "../../../ModelMixins/MappableMixin";
import Cesium3dTilesMixin from "../../../ModelMixins/Cesium3dTilesMixin";
import ModelReference from "../../../Traits/ModelReference";
import CompositeCatalogItemTraits from "../../../Traits/TraitsClasses/CompositeCatalogItemTraits";
import CommonStrata from "../../Definition/CommonStrata";
import CreateModel from "../../Definition/CreateModel";
import { ModelConstructorParameters } from "../../Definition/Model";
import { BaseModel } from "../../Definition/Model";
import RepositionableMixin, {
  RepositionReadiness
} from "../../../ModelMixins/RepositionableMixin";
import RepositionableBoxDrawing from "../../RepositionableBoxDrawing";

export default class CompositeCatalogItem extends MappableMixin(
  RepositionableMixin(
    CatalogMemberMixin(CreateModel(CompositeCatalogItemTraits))
  )
) {
  static readonly type = "composite";

  private loadedMemberIds?: string;

  @observable.ref
  repositionBoxDrawing?: RepositionableBoxDrawing;

  private _visibilityDisposer = autorun(() => {
    this.syncVisibilityToMembers();
  });

  constructor(...args: ModelConstructorParameters) {
    super(...args);
    makeObservable(this);
  }

  get type() {
    return CompositeCatalogItem.type;
  }

  get typeName() {
    return i18next.t(($) => $.models.composite.name);
  }

  @computed
  get repositionableMembers(): Cesium3dTilesMixin.Instance[] {
    return this.memberModels.filter(
      (member): member is Cesium3dTilesMixin.Instance =>
        Cesium3dTilesMixin.isMixedInto(member) &&
        member.isRepositionable === true
    );
  }

  getRepositioningReadiness(): RepositionReadiness {
    if (this.isLoadingMapItems) return { ready: false, reason: "loading" };
    const members = this.repositionableMembers;
    if (members.some((member) => member.getRepositioningReadiness().ready)) {
      return { ready: true };
    }
    return {
      ready: false,
      reason: members.some((member) => member.isLoadingMapItems)
        ? "loading"
        : "missingCompositeChildren"
    };
  }

  @computed
  get memberModels(): ReadonlyArray<BaseModel> {
    const members = this.members;
    if (members === undefined) {
      return [];
    }

    return filterOutUndefined(
      members.map((id) =>
        ModelReference.isRemoved(id)
          ? undefined
          : this.terria.getModelById(BaseModel, id)
      )
    );
  }

  protected async forceLoadMetadata(): Promise<void> {
    const members = this.memberModels.filter(CatalogMemberMixin.isMixedInto);
    // Avoid calling loadX functions in a computed context
    await Promise.resolve();
    Result.combine(
      await Promise.all(
        members.map(async (model) => await model.loadMetadata())
      ),
      "Failed to load composite catalog items metadata"
    ).throwIfError();
  }

  async loadMapItems(force?: boolean): Promise<Result<void>> {
    const memberIds = this.memberModels
      .map((member) => member.uniqueId ?? "")
      .join("\u0000");
    const membershipChanged =
      this.loadedMemberIds !== undefined && this.loadedMemberIds !== memberIds;
    const result = await super.loadMapItems(force || membershipChanged);
    if (!result.error) this.loadedMemberIds = memberIds;
    return result;
  }

  async forceLoadMapItems(): Promise<void> {
    const members = this.memberModels.filter(MappableMixin.isMixedInto);
    // Avoid calling loadX functions in a computed context
    await Promise.resolve();
    Result.combine(
      await Promise.all(members.map((model) => model.loadMapItems())),
      "Failed to load composite catalog items mapItems"
    ).throwIfError();
  }

  syncVisibilityToMembers() {
    const { show } = this;
    this.memberModels.forEach((model) => {
      runInAction(() => {
        model.setTrait(CommonStrata.underride, "show", show);
      });
    });
  }

  @computed get mapItems() {
    const result: MapItem[] = [];
    this.memberModels.filter(MappableMixin.isMixedInto).forEach((model) => {
      result.push(...model.mapItems);
    });
    if (this.repositionBoxDrawing) {
      result.push(this.repositionBoxDrawing.dataSource);
    }
    return result;
  }

  @action
  add(stratumId: string, member: BaseModel) {
    if (member.uniqueId === undefined) {
      throw new DeveloperError(
        "A model without a `uniqueId` cannot be added to a composite."
      );
    }

    if (!isDefined(this.terria.getModelById(BaseModel, member.uniqueId))) {
      this.terria.addModel(member);
    }

    const members = this.getTrait(stratumId, "members") as
      | ModelReference[]
      | undefined;
    if (isDefined(members)) {
      members.push(member.uniqueId);
    } else {
      this.setTrait(stratumId, "members", [member.uniqueId]);
    }
  }

  dispose() {
    super.dispose();
    this._visibilityDisposer();
  }
}
