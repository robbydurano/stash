import React, { useEffect, useMemo, useState } from "react";
import { Button, Form } from "react-bootstrap";
import { FormattedMessage, useIntl } from "react-intl";
import { useFormik } from "formik";
import * as yup from "yup";
import * as GQL from "src/core/generated-graphql";
import {
  useSceneMarkerCreate,
  useSceneMarkerUpdate,
  useSceneMarkerDestroy,
} from "src/core/StashService";
import { DurationInput } from "src/components/Shared/DurationInput";
import { MarkerTitleSuggest } from "src/components/Shared/Select";
import {
  getAbLoopPlugin,
  getPlayerPosition,
} from "src/components/ScenePlayer/util";
import { useToast } from "src/hooks/Toast";
import isEqual from "lodash-es/isEqual";
import { formikUtils } from "src/utils/form";
import { yupFormikValidate } from "src/utils/yup";
import { Tag, TagSelect } from "src/components/Tags/TagSelect";
import {
  Performer,
  PerformerSelect,
} from "src/components/Performers/PerformerSelect";

const ROLE_OPTIONS: Array<{ value: GQL.SceneMarkerPerformerRole; label: string }> = [
  { value: GQL.SceneMarkerPerformerRole.Giver,    label: "Giver"    },
  { value: GQL.SceneMarkerPerformerRole.Receiver, label: "Receiver" },
  { value: GQL.SceneMarkerPerformerRole.Watcher,  label: "Watcher"  },
  { value: GQL.SceneMarkerPerformerRole.Solo,     label: "Solo"     },
  { value: GQL.SceneMarkerPerformerRole.Group,    label: "Group"    },
];

interface PerformerRoleEntry {
  performer: Performer;
  role: GQL.SceneMarkerPerformerRole | null;
}

function toSelectPerformer(p: Performer): Performer {
  return {
    ...p,
    alias_list: p.alias_list ?? [],
    disambiguation: p.disambiguation ?? null,
    birthdate: p.birthdate ?? null,
    death_date: p.death_date ?? null,
  };
}

interface ISceneMarkerForm {
  sceneID: string;
  marker?: GQL.SceneMarkerDataFragment;
  onClose: () => void;
}

export const SceneMarkerForm: React.FC<ISceneMarkerForm> = ({
  sceneID,
  marker,
  onClose,
}) => {
  const intl = useIntl();

  const [sceneMarkerCreate] = useSceneMarkerCreate();
  const [sceneMarkerUpdate] = useSceneMarkerUpdate();
  const [sceneMarkerDestroy] = useSceneMarkerDestroy();
  const Toast = useToast();

  const [primaryTag, setPrimaryTag] = useState<Tag>();
  const [tags, setTags] = useState<Tag[]>([]);
  const [performerRoles, setPerformerRoles] = useState<PerformerRoleEntry[]>([]);

  const isNew = marker === undefined;

  const schema = yup.object({
    title: yup.string().ensure(),
    seconds: yup.number().min(0).required(),
    end_seconds: yup
      .number()
      .min(0)
      .nullable()
      .defined()
      .test(
        "is-greater-than-seconds",
        intl.formatMessage({ id: "validation.end_time_before_start_time" }),
        function (value) {
          return value === null || value >= this.parent.seconds;
        }
      ),
    primary_tag_id: yup.string().required(),
    tag_ids: yup.array(yup.string().required()).defined(),
    performers: yup
      .array(
        yup.object({
          performer_id: yup.string().required(),
          role: yup.string().nullable().defined(),
        })
      )
      .defined(),
  });

  const initialValues = useMemo(() => {
    if (!marker) {
      const abLoopPlugin = getAbLoopPlugin();
      const opts = abLoopPlugin?.getOptions();
      const start = opts?.start;
      const end = opts?.end;
      const hasAbLoop = Number.isFinite(start);

      if (opts?.enabled && hasAbLoop) {
        const current = Math.round(getPlayerPosition() ?? 0);
        const rawEnd =
          Number.isFinite(end) && (end as number) > 0 ? (end as number) : null;
        const endSeconds =
          rawEnd !== null ? rawEnd : Math.max(start as number, current);

        return {
          title: "",
          seconds: start as number,
          end_seconds: endSeconds,
          primary_tag_id: "",
          tag_ids: [],
          performers: [],
        };
      }
    }

    return {
      title: marker?.title ?? "",
      seconds: marker?.seconds ?? Math.round(getPlayerPosition() ?? 0),
      end_seconds: marker?.end_seconds ?? null,
      primary_tag_id: marker?.primary_tag.id ?? "",
      tag_ids: marker?.tags.map((tag) => tag.id) ?? [],
      performers:
        marker?.performers.map((p) => ({
          performer_id: p.performer.id,
          role: p.role ?? null,
        })) ?? [],
    };
  }, [marker]);

  type InputValues = yup.InferType<typeof schema>;

  const formik = useFormik<InputValues>({
    initialValues,
    enableReinitialize: true,
    validate: yupFormikValidate(schema),
    onSubmit: (values) => onSave(schema.cast(values)),
  });

  function onSetPrimaryTag(item: Tag) {
    setPrimaryTag(item);
    formik.setFieldValue("primary_tag_id", item.id);
  }

  function onSetTags(items: Tag[]) {
    setTags(items);
    formik.setFieldValue(
      "tag_ids",
      items.map((item) => item.id)
    );
  }

  function onSelectPerformers(items: Performer[]) {
    setPerformerRoles((prev) => {
      const existingMap = new Map(prev.map((pr) => [pr.performer.id, pr]));
      return items.map((p) => existingMap.get(p.id) ?? { performer: p, role: null });
    });
  }

  function onSetRole(
    performerID: string,
    role: GQL.SceneMarkerPerformerRole | null
  ) {
    setPerformerRoles((prev) =>
      prev.map((pr) =>
        pr.performer.id === performerID ? { ...pr, role } : pr
      )
    );
  }

  // Sync performerRoles → formik whenever it changes
  useEffect(() => {
    formik.setFieldValue(
      "performers",
      performerRoles.map((pr) => ({
        performer_id: pr.performer.id,
        role: pr.role,
      }))
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [performerRoles]);

  useEffect(() => {
    setPrimaryTag(
      marker?.primary_tag
        ? { ...marker.primary_tag, aliases: [], stash_ids: [] }
        : undefined
    );
  }, [marker?.primary_tag]);

  useEffect(() => {
    setTags(
      marker?.tags.map((t) => ({
        ...t,
        aliases: [],
        stash_ids: [],
      })) ?? []
    );
  }, [marker?.tags]);

  useEffect(() => {
    setPerformerRoles(
      marker?.performers.map((p) => ({
        performer: toSelectPerformer(p.performer as Performer),
        role: p.role ?? null,
      })) ?? []
    );
  }, [marker?.performers]);

  async function onSave(input: InputValues) {
    const performers = input.performers.map((p) => ({
      performer_id: p.performer_id,
      role: (p.role as GQL.SceneMarkerPerformerRole) ?? undefined,
    }));

    try {
      if (isNew) {
        await sceneMarkerCreate({
          variables: {
            scene_id: sceneID,
            ...input,
            end_seconds: input.end_seconds ?? null,
            performers,
          },
        });
      } else {
        await sceneMarkerUpdate({
          variables: {
            id: marker.id,
            scene_id: sceneID,
            ...input,
            end_seconds: input.end_seconds ?? null,
            performers,
          },
        });
      }
    } catch (e) {
      Toast.error(e);
    } finally {
      onClose();
    }
  }

  async function onDelete() {
    if (isNew) return;

    try {
      await sceneMarkerDestroy({ variables: { id: marker.id } });
    } catch (e) {
      Toast.error(e);
    } finally {
      onClose();
    }
  }

  const splitProps = {
    labelProps: { column: true, sm: 3 },
    fieldProps:  { sm: 9 },
  };
  const fullWidthProps = {
    labelProps: { column: true, sm: 3, xl: 12 },
    fieldProps:  { sm: 9, xl: 12 },
  };
  const { renderField } = formikUtils(intl, formik, splitProps);

  function renderTitleField() {
    const title = intl.formatMessage({ id: "title" });
    const control = (
      <MarkerTitleSuggest
        initialMarkerTitle={formik.values.title}
        onChange={(v) => formik.setFieldValue("title", v)}
      />
    );
    return renderField("title", title, control);
  }

  function renderPrimaryTagField() {
    const title = intl.formatMessage({ id: "primary_tag" });
    const control = (
      <>
        <TagSelect
          onSelect={(t) => onSetPrimaryTag(t[0])}
          values={primaryTag ? [primaryTag] : []}
          hoverPlacement="right"
        />
        {formik.touched.primary_tag_id && (
          <Form.Control.Feedback type="invalid">
            {formik.errors.primary_tag_id}
          </Form.Control.Feedback>
        )}
      </>
    );
    return renderField("primary_tag_id", title, control);
  }

  function renderTimeField() {
    const { error } = formik.getFieldMeta("seconds");
    const title = intl.formatMessage({ id: "time" });
    const control = (
      <DurationInput
        value={formik.values.seconds}
        setValue={(v) => formik.setFieldValue("seconds", v)}
        onReset={() => formik.setFieldValue("seconds", getPlayerPosition() ?? 0)}
        error={error}
      />
    );
    return renderField("seconds", title, control);
  }

  function renderEndTimeField() {
    const { error } = formik.getFieldMeta("end_seconds");
    const title = intl.formatMessage({ id: "time_end" });
    const control = (
      <>
        <DurationInput
          value={formik.values.end_seconds}
          setValue={(v) => formik.setFieldValue("end_seconds", v ?? null)}
          onReset={() =>
            formik.setFieldValue("end_seconds", getPlayerPosition() ?? 0)
          }
          error={error}
        />
        {formik.touched.end_seconds && formik.errors.end_seconds && (
          <Form.Control.Feedback type="invalid">
            {formik.errors.end_seconds}
          </Form.Control.Feedback>
        )}
      </>
    );
    return renderField("end_seconds", title, control);
  }

  function renderTagsField() {
    const title = intl.formatMessage({ id: "tags" });
    const control = (
      <TagSelect
        isMulti
        onSelect={onSetTags}
        values={tags}
        hoverPlacement="right"
      />
    );
    return renderField("tag_ids", title, control, fullWidthProps);
  }

  function renderPerformersField() {
    const title = intl.formatMessage({ id: "performers" });
    const control = (
      <div>
        <PerformerSelect
          isMulti
          onSelect={onSelectPerformers}
          values={performerRoles.map((pr) => pr.performer)}
          hoverPlacement="right"
        />
        {performerRoles.length > 0 && (
          <div className="mt-2">
            {performerRoles.map((pr) => (
              <div
                key={pr.performer.id}
                className="d-flex align-items-center mb-1 gap-2"
              >
                <span className="flex-grow-1">{pr.performer.name}</span>
                <Form.Control
                  as="select"
                  size="sm"
                  style={{ width: "auto" }}
                  value={pr.role ?? ""}
                  onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                    onSetRole(
                      pr.performer.id,
                      (e.target.value as GQL.SceneMarkerPerformerRole) || null
                    )
                  }
                >
                  <option value="">No role</option>
                  {ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Form.Control>
              </div>
            ))}
          </div>
        )}
      </div>
    );
    return renderField("performers", title, control, fullWidthProps);
  }

  return (
    <Form noValidate onSubmit={formik.handleSubmit}>
      <div className="form-container px-3">
        {renderTitleField()}
        {renderPrimaryTagField()}
        {renderTimeField()}
        {renderEndTimeField()}
        {renderTagsField()}
        {renderPerformersField()}
      </div>
      <div className="buttons-container px-3">
        <div className="d-flex">
          <Button
            variant="primary"
            disabled={(!isNew && !formik.dirty) || !isEqual(formik.errors, {})}
            onClick={() => formik.submitForm()}
          >
            <FormattedMessage id="actions.save" />
          </Button>
          <Button
            variant="secondary"
            type="button"
            onClick={onClose}
            className="ml-2"
          >
            <FormattedMessage id="actions.cancel" />
          </Button>
          {!isNew && (
            <Button
              variant="danger"
              className="ml-auto"
              onClick={() => onDelete()}
            >
              <FormattedMessage id="actions.delete" />
            </Button>
          )}
        </div>
      </div>
    </Form>
  );
};
