import { useId, useState, type ReactNode } from "react";
import {
  MATERIAL_LABELS,
  MATERIALS,
  OPENING_KINDS,
  OPENING_LABELS,
  openingName,
  SURFACE_LABELS,
  SURFACES,
  WALLS,
  type Material,
  type OpeningKind,
  type Room,
  type Surface,
  type Wall,
} from "@/room";
import { roomFromForm, type OpeningForm, type RoomForm } from "./room-form";
import styles from "./RoomTool.module.css";
import { WallViews } from "./WallViews";

function FeetField({
  label,
  value,
  error,
  onChange,
}: {
  label: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <span className={styles.feet}>
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          aria-invalid={error !== undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
        <span aria-hidden="true">ft</span>
      </span>
      {error && (
        <span id={`${id}-error`} className={styles.fieldError}>
          {error}
        </span>
      )}
    </div>
  );
}

function SelectField<T extends string>({
  label,
  value,
  options,
  note,
  onChange,
}: {
  label: string;
  value: T;
  note?: string;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        value={value}
        aria-describedby={note ? `${id}-note` : undefined}
        onChange={(event) => onChange(event.target.value as T)}
      >
        {options.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
      {note && (
        <span id={`${id}-note`} className={styles.fieldNote}>
          {note}
        </span>
      )}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className={styles.group}>
      <legend>{title}</legend>
      {children}
    </fieldset>
  );
}

const MATERIAL_OPTIONS = MATERIALS.map(
  (key): [Material, string] => [key, MATERIAL_LABELS[key]],
);
const KIND_OPTIONS = OPENING_KINDS.map(
  (key): [OpeningKind, string] => [key, OPENING_LABELS[key]],
);
const WALL_OPTIONS = WALLS.map((key): [Wall, string] => [
  key,
  SURFACE_LABELS[key],
]);

export function RoomEditor({
  form,
  unseen,
  onChange,
  onConfirm,
  onBack,
}: {
  form: RoomForm;
  /** Surfaces that no photo showed, so Gemini guessed their material. */
  unseen: readonly Surface[];
  onChange: (form: RoomForm) => void;
  onConfirm: (room: Room) => void;
  onBack: () => void;
}) {
  const { room, errors } = roomFromForm(form);
  // Keep showing the last drawing that made sense while a number is half typed.
  const [lastRoom, setLastRoom] = useState(room);
  if (room && JSON.stringify(room) !== JSON.stringify(lastRoom)) {
    setLastRoom(room);
  }
  const [checked, setChecked] = useState<readonly Surface[]>([]);
  const errorCount = Object.keys(errors).length;

  const setOpening = (id: number, change: Partial<OpeningForm>) =>
    onChange({
      ...form,
      openings: form.openings.map((opening) =>
        opening.id === id ? { ...opening, ...change } : opening,
      ),
    });

  const addOpening = () =>
    onChange({
      ...form,
      openings: [
        ...form.openings,
        {
          id: Math.max(-1, ...form.openings.map(({ id }) => id)) + 1,
          kind: "window",
          wall: "front",
          left: "1",
          bottom: "3",
          width: "3",
          height: "3",
        },
      ],
    });

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (room) onConfirm(room);
      }}
    >
      <Group title="Size">
        <div className={styles.fields}>
          <FeetField
            label="Width of the front wall"
            value={form.width}
            error={errors.width}
            onChange={(width) => onChange({ ...form, width })}
          />
          <FeetField
            label="Front wall to back wall"
            value={form.length}
            error={errors.length}
            onChange={(length) => onChange({ ...form, length })}
          />
          <FeetField
            label="Ceiling height"
            value={form.height}
            error={errors.height}
            onChange={(height) => onChange({ ...form, height })}
          />
        </div>
      </Group>

      <Group title="Materials">
        <div className={styles.fields}>
          {SURFACES.map((surface) => (
            <SelectField
              key={surface}
              label={SURFACE_LABELS[surface]}
              value={form.surfaces[surface]}
              options={MATERIAL_OPTIONS}
              note={
                unseen.includes(surface) && !checked.includes(surface)
                  ? "Not in your photos. This is a guess."
                  : undefined
              }
              onChange={(material) => {
                setChecked([...checked, surface]);
                onChange({
                  ...form,
                  surfaces: { ...form.surfaces, [surface]: material },
                });
              }}
            />
          ))}
        </div>
      </Group>

      <Group title="Areas to keep clear">
        <p className={styles.help}>
          No panels will go over doors, windows, whiteboards, or anything else
          listed here.
        </p>
        {lastRoom && <WallViews room={lastRoom} />}
        <ol className={styles.openings}>
          {form.openings.map((opening, i) => {
            const field = (
              key: "left" | "bottom" | "width" | "height",
              label: string,
            ) => (
              <FeetField
                label={label}
                value={opening[key]}
                error={errors[`openings.${i}.${key}`]}
                onChange={(value) => setOpening(opening.id, { [key]: value })}
              />
            );
            return (
              <li key={opening.id}>
                <div className={styles.openingHead}>
                  <span className={styles.badge}>{i + 1}</span>
                  <strong>{openingName(opening)}</strong>
                  <button
                    type="button"
                    className={styles.link}
                    aria-label={`Remove area ${i + 1}`}
                    onClick={() =>
                      onChange({
                        ...form,
                        openings: form.openings.filter(
                          ({ id }) => id !== opening.id,
                        ),
                      })
                    }
                  >
                    Remove
                  </button>
                </div>
                <div className={styles.fields}>
                  <SelectField
                    label="What it is"
                    value={opening.kind}
                    options={KIND_OPTIONS}
                    onChange={(kind) =>
                      setOpening(opening.id, { kind, name: undefined })
                    }
                  />
                  <SelectField
                    label="Wall"
                    value={opening.wall}
                    options={WALL_OPTIONS}
                    onChange={(wall) => setOpening(opening.id, { wall })}
                  />
                  {field("left", "From left corner")}
                  {field("bottom", "Above floor")}
                  {field("width", "Width")}
                  {field("height", "Height")}
                </div>
              </li>
            );
          })}
        </ol>
        {form.openings.length < 30 && (
          <button type="button" className={styles.secondary} onClick={addOpening}>
            Add an area
          </button>
        )}
      </Group>

      <div className={styles.actions}>
        <button type="submit" className={styles.primary} disabled={!room}>
          Use this room
        </button>
        <button type="button" className={styles.link} onClick={onBack}>
          Back to photos
        </button>
      </div>
      <p className={styles.status} role="status">
        {errorCount > 0 &&
          `Fix ${errorCount} ${errorCount === 1 ? "number" : "numbers"} above to continue.`}
      </p>
    </form>
  );
}
