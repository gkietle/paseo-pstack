import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { usePaseo, type PluginSurfaceProps, type SettingsState } from "@getpaseo/plugin/client";
import { SettingsAction, SettingsCard, SettingsRow, SettingsSection } from "@getpaseo/plugin/client/ui";
import { markTarget, type HostView, type Mark } from "../shared/marks.ts";
import { POOL_ROLE, isPanelRole, isSingleSeatRole, loadRoleModels, type Target } from "../shared/role-models.ts";
import type { pstackSettings } from "../shared/settings.ts";
import { catalogOf, entryText, hostViewOf, keepListedModels, providersToList, withModels, type Catalog } from "./host-catalog.ts";
import { ModelPicker } from "./model-picker.tsx";
import {
  addEntry,
  clearList,
  edited,
  followSavedRoleModels,
  moveEntry,
  openRoleModelsDraft,
  planRoleModelsSave,
  removeEntry,
  roleViews,
  startOwnList,
  type EntryList,
  type LeftOut,
  type ListPlace,
  type RoleModelsDraft,
  type RoleView,
  type TailRow,
} from "./role-models-draft.ts";

type Ready = Extract<SettingsState<typeof pstackSettings.schema>, { status: "ready" }>;
type Theme = PluginSurfaceProps["theme"];

/** The host's providers, models and profiles, kept current with the host's provider updates. */
function useHostCatalog(): { catalog: Catalog | null; error: string | null; loadModels(provider: string): void } {
  const paseo = usePaseo();
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requested = useRef(new Set<string>());

  const loadModels = useCallback(
    (provider: string) => {
      if (requested.current.has(provider)) return;
      requested.current.add(provider);
      paseo.providers.listModels(provider).then(
        ({ models }) => setCatalog((current) => (current ? withModels(current, provider, models ?? []) : current)),
        // Left unlisted, the picker keeps waiting and the marks say unknown; the next provider update asks again.
        () => requested.current.delete(provider),
      );
    },
    [paseo],
  );

  useEffect(() => {
    let live = true;
    const read = async () => {
      try {
        const [snapshot, { config }] = await Promise.all([paseo.providers.snapshot(), paseo.config.get()]);
        if (!live) return;
        // Keep the models the screen already asked for when the new snapshot leaves them out.
        setCatalog((previous) => keepListedModels(catalogOf(snapshot.entries, config.agentProfiles ?? []), previous));
        setError(null);
      } catch (cause) {
        if (live) setError(cause instanceof Error ? cause.message : String(cause));
      }
    };
    void read();
    const unsubscribe = paseo.providers.subscribe(() => void read());
    return () => {
      live = false;
      unsubscribe();
    };
  }, [paseo]);

  useEffect(() => {
    if (catalog) for (const provider of providersToList(catalog)) loadModels(provider);
  }, [catalog, loadModels]);

  return { catalog, error, loadModels };
}

function markLine(mark: Mark | null): { text: string; warning: boolean } | null {
  if (!mark || mark.kind === "available") return null;
  if (mark.kind === "not available") return { text: `Not available on this host: ${mark.reason}`, warning: true };
  return { text: `Availability unknown: ${mark.reason}`, warning: false };
}

function IconButton({ theme, label, glyph, disabled, onPress }: { theme: Theme; label: string; glyph: string; disabled?: boolean; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={{
        width: 28,
        height: 28,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: theme.colors.border,
        alignItems: "center",
        justifyContent: "center",
        opacity: disabled ? 0.35 : 1,
      }}
    >
      <Text style={{ color: theme.colors.foreground, fontSize: 14 }}>{glyph}</Text>
    </Pressable>
  );
}

type RowControls = { onUp?: (() => void) | undefined; onDown?: (() => void) | undefined; onRemove(): void };

/** One entry: the provider label or profile name with the model's label, the thinking level, and its mark or why it is left out. */
function EntryRow({
  theme,
  catalog,
  target,
  mark,
  leftOut,
  note,
  controls,
}: {
  theme: Theme;
  catalog: Catalog | null;
  target: Target;
  mark: Mark | null;
  leftOut?: LeftOut | null;
  note?: string | null;
  controls?: RowControls;
}) {
  const text = entryText(target, catalog);
  const struck = leftOut ? ({ textDecorationLine: "line-through", color: theme.colors.foregroundMuted } as const) : null;
  const line = leftOut ? null : markLine(mark);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8, paddingHorizontal: 16 }}>
      <View style={{ flex: 1 }}>
        <Text style={[{ color: theme.colors.foreground, fontSize: 14 }, struck]}>
          {text.source} · {text.model}
        </Text>
        {text.thinking !== null ? (
          <Text style={[{ color: theme.colors.foregroundMuted, fontSize: 12, marginTop: 2 }, struck]}>Thinking: {text.thinking}</Text>
        ) : null}
        {leftOut ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, marginTop: 2 }}>{leftOut}</Text> : null}
        {note ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, marginTop: 2 }}>{note}</Text> : null}
        {line ? (
          <Text style={{ color: line.warning ? theme.colors.statusWarning : theme.colors.foregroundMuted, fontSize: 12, marginTop: 2 }}>
            {line.warning ? "⚠ " : ""}
            {line.text}
          </Text>
        ) : null}
      </View>
      {controls ? (
        <View style={{ flexDirection: "row", gap: 4 }}>
          <IconButton theme={theme} label="Move up" glyph="↑" disabled={!controls.onUp} onPress={() => controls.onUp?.()} />
          <IconButton theme={theme} label="Move down" glyph="↓" disabled={!controls.onDown} onPress={() => controls.onDown?.()} />
          <IconButton theme={theme} label="Remove" glyph="✕" onPress={controls.onRemove} />
        </View>
      ) : null}
    </View>
  );
}

function SmallAction({ theme, label, onPress }: { theme: Theme; label: string; onPress(): void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ paddingVertical: 4, paddingHorizontal: 10, borderRadius: 6, borderWidth: 1, borderColor: theme.colors.border }}>
      <Text style={{ color: theme.colors.foreground, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

const Caption = ({ theme, children }: { theme: Theme; children: ReactNode }) => (
  <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{children}</Text>
);

type Picking = { place: ListPlace; title: string };

/** What every card needs to draw rows and change the draft. */
type CardContext = {
  theme: Theme;
  catalog: Catalog | null;
  host: HostView | null;
  disabled: boolean;
  change(next: (draft: RoleModelsDraft) => RoleModelsDraft): void;
  pick(picking: Picking): void;
};

const markOf = (host: HostView | null, target: Target) => (host ? markTarget(target, host) : null);

/** The editable rows of one list. */
function ownRows({ ctx, place, entries }: { ctx: CardContext; place: ListPlace; entries: EntryList }) {
  return entries.map((target, index) => (
    <EntryRow
      key={index}
      theme={ctx.theme}
      catalog={ctx.catalog}
      target={target}
      mark={markOf(ctx.host, target)}
      controls={
        ctx.disabled
          ? undefined
          : {
              onUp: index > 0 ? () => ctx.change((draft) => moveEntry(draft, place, index, -1)) : undefined,
              onDown: index < entries.length - 1 ? () => ctx.change((draft) => moveEntry(draft, place, index, 1)) : undefined,
              onRemove: () => ctx.change((draft) => removeEntry(draft, place, index)),
            }
      }
    />
  ));
}

/** The default list after a role's own entries, read-only, with each entry that this role leaves out struck through. */
function TailBlock({ ctx, view, captions }: { ctx: CardContext; view: RoleView; captions: readonly string[] }) {
  const panel = isPanelRole(view.role);
  return (
    <View style={{ margin: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: ctx.theme.colors.surface2 }}>
      <View style={{ paddingHorizontal: 16, paddingBottom: 4, gap: 2 }}>
        {captions.map((caption) => (
          <Caption key={caption} theme={ctx.theme}>
            {caption}
          </Caption>
        ))}
      </View>
      {view.tail.map((row: TailRow, index) => (
        <EntryRow
          key={index}
          theme={ctx.theme}
          catalog={ctx.catalog}
          target={row.target}
          mark={markOf(ctx.host, row.target)}
          leftOut={row.leftOut}
          note={
            panel && !row.leftOut && row.heldBy.length > 0
              ? `${row.heldBy.map((seat) => `Seat ${seat}`).join(" and ")} already ${row.heldBy.length === 1 ? "has" : "have"} it, so ${row.heldBy.length === 1 ? "it skips" : "they skip"} it here.`
              : null
          }
        />
      ))}
    </View>
  );
}

function DefaultListCard({ ctx, entries }: { ctx: CardContext; entries: EntryList }) {
  const place: ListPlace = { kind: "default" };
  return (
    <SettingsCard>
      <SettingsRow
        label="Default list"
        hint={
          entries.length > 0
            ? "Every role tries these after its own entries."
            : "No default list. Every role tries these after its own entries once you add one."
        }
      >
        {ctx.disabled ? null : <SmallAction theme={ctx.theme} label="Add" onPress={() => ctx.pick({ place, title: "Add to the default list" })} />}
      </SettingsRow>
      {entries.length > 0 ? <View>{ownRows({ ctx, place, entries })}</View> : null}
    </SettingsCard>
  );
}

// Rule 5 skips the pool's own entries too, so the card's hint says it, not the tail's caption.
const POOL_VENDOR_HINT = "Entries of the coordinator's vendor are skipped. Fable counts as Claude.";

/** The hint under a role's name: where its entries come from. */
function sourceHint(view: RoleView, hasDefault: boolean): string {
  switch (view.source) {
    case "own":
      return isPanelRole(view.role) ? "Its own seats, one child each." : "Its own list, in the order to try it.";
    case "default list":
      return "Uses the default list.";
    case "pstack":
      return hasDefault && !isSingleSeatRole(view.role) ? "Uses pstack's default, then the default list." : "Uses pstack's default.";
    default: {
      const exhaustive: never = view.source;
      return exhaustive;
    }
  }
}

function RoleCard({ ctx, view, hasDefault }: { ctx: CardContext; view: RoleView; hasDefault: boolean }) {
  const { role } = view;
  const own = view.source === "own";
  const panel = isPanelRole(role);
  const chainPlace = (): ListPlace => {
    if (panel) throw new Error("a panel has seats, not a chain");
    return { kind: "chain", role };
  };

  const start = () => {
    if (panel || role === POOL_ROLE) ctx.change((draft) => startOwnList(draft, role));
    else ctx.pick({ place: chainPlace(), title: `Start the list of ${role}` });
  };

  const headerAction = ctx.disabled ? null : own ? (
    <SmallAction theme={ctx.theme} label="Remove list" onPress={() => ctx.change((draft) => clearList(draft, role))} />
  ) : (
    <SmallAction theme={ctx.theme} label={panel ? "Start own seats" : "Start own list"} onPress={start} />
  );

  const groups = view.lists.map((entries, seat) => {
    const place: ListPlace = panel ? { kind: "seat", role, seat } : chainPlace();
    const rows = own
      ? ownRows({ ctx, place, entries })
      : entries.map((target, index) => <EntryRow key={index} theme={ctx.theme} catalog={ctx.catalog} target={target} mark={null} />);
    return (
      <View key={seat}>
        {panel || own ? (
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 8 }}>
            <Caption theme={ctx.theme}>{panel ? `Seat ${seat + 1}` : "Own entries"}</Caption>
            {own && !ctx.disabled ? (
              <SmallAction theme={ctx.theme} label="Add" onPress={() => ctx.pick({ place, title: panel ? `Add to ${role}, seat ${seat + 1}` : `Add to ${role}` })} />
            ) : null}
          </View>
        ) : null}
        {rows}
      </View>
    );
  });

  // A role that uses the default list says so in its hint, so its block needs no caption.
  const captions =
    view.source === "default list"
      ? []
      : [
          "Then the default list",
          ...(panel ? ["Each seat then tries these, and skips a family that another seat uses."] : []),
        ];

  return (
    <SettingsCard>
      <SettingsRow label={role} hint={role === POOL_ROLE ? `${sourceHint(view, hasDefault)} ${POOL_VENDOR_HINT}` : sourceHint(view, hasDefault)}>
        {headerAction}
      </SettingsRow>
      <View>
        {groups}
        {panel && own && !ctx.disabled ? (
          <View style={{ paddingHorizontal: 16, paddingVertical: 8, alignItems: "flex-start" }}>
            <SmallAction
              theme={ctx.theme}
              label="Add a seat"
              onPress={() => ctx.pick({ place: { kind: "seat", role, seat: view.lists.length }, title: `Add a seat to ${role}` })}
            />
          </View>
        ) : null}
        {view.tail.length > 0 ? <TailBlock ctx={ctx} view={view} captions={captions} /> : null}
      </View>
    </SettingsCard>
  );
}

type Failure = { kind: "refused"; message: string } | { kind: "confirm"; message: string } | { kind: "failed" };

/** The Role models section: the default list card, one card per role, the picker, and one Save that then applies the settings. */
export function RoleModelsSection({
  settings,
  theme,
  compact,
  onSaved,
}: {
  settings: Ready;
  theme: Theme;
  compact: boolean;
  onSaved(): void;
}) {
  const raw = settings.values.roleModels;
  const { roles: saved, warnings } = useMemo(() => loadRoleModels(raw), [raw]);
  const [draft, setDraft] = useState<RoleModelsDraft>(() => openRoleModelsDraft(saved));
  const [failure, setFailure] = useState<Failure | null>(null);
  const [picking, setPicking] = useState<Picking | null>(null);
  const { catalog, error: catalogError, loadModels } = useHostCatalog();

  useEffect(() => {
    const next = followSavedRoleModels(draft, saved);
    if (next !== draft) setDraft(next);
  }, [draft, saved]);

  const host = useMemo(() => (catalog ? hostViewOf(catalog) : null), [catalog]);
  const views = useMemo(() => roleViews(draft, catalog?.profiles ?? []), [draft, catalog]);

  const change = useCallback((next: (draft: RoleModelsDraft) => RoleModelsDraft) => {
    setFailure(null);
    setDraft(next);
  }, []);

  const save = useCallback(
    async (dropBrokenDefault: boolean) => {
      setFailure(null);
      const plan = planRoleModelsSave(draft, settings.values, { dropBrokenDefault });
      if (plan.kind === "confirm") return setFailure({ kind: "confirm", message: plan.message });
      if (plan.kind !== "save") return setFailure({ kind: "refused", message: plan.message });
      if (await settings.save(plan.values, settings.revision)) {
        setDraft(openRoleModelsDraft(loadRoleModels(plan.values.roleModels).roles));
        onSaved();
      } else setFailure({ kind: "failed" });
    },
    [settings, draft, onSaved],
  );

  const reload = useCallback(async () => {
    setFailure(null);
    setDraft(openRoleModelsDraft(loadRoleModels(settings.values.roleModels).roles));
    await settings.reload();
  }, [settings]);

  const ctx: CardContext = { theme, catalog, host, disabled: settings.saving, change, pick: setPicking };
  const unsaved = edited(draft);
  const message = failure?.kind === "failed" ? settings.saveError : (failure?.message ?? null);

  return (
    <SettingsSection title="Role models">
      {catalogError ? (
        <SettingsCard>
          <SettingsRow label="No availability marks" hint={`The host's providers could not be read: ${catalogError}`} />
        </SettingsCard>
      ) : null}
      <DefaultListCard ctx={ctx} entries={draft.default} />
      {views.map((view) => (
        <RoleCard key={view.role} ctx={ctx} view={view} hasDefault={draft.default.length > 0} />
      ))}
      <SettingsCard>
        <SettingsAction
          label={unsaved ? "Save the role models. This screen has changes that are not saved." : "Save the role models."}
          actionLabel="Save"
          disabled={settings.saving}
          error={failure?.kind === "confirm" ? null : message}
          onPress={() => void save(false)}
        />
        {failure?.kind === "confirm" ? (
          <SettingsAction label={failure.message} actionLabel="Save anyway" disabled={settings.saving} onPress={() => void save(true)} />
        ) : null}
        {failure && failure.kind !== "confirm" ? (
          <SettingsAction
            label="Discard unsaved changes and show the saved role models"
            actionLabel="Reload"
            disabled={settings.saving}
            onPress={() => void reload()}
          />
        ) : null}
        {warnings.map((warning) => (
          <SettingsRow key={warning} label="Warning" hint={warning} />
        ))}
      </SettingsCard>
      <ModelPicker
        open={picking !== null}
        onOpenChange={(open) => {
          if (!open) setPicking(null);
        }}
        title={picking?.title ?? ""}
        catalog={catalog}
        catalogError={catalogError}
        loadModels={loadModels}
        compact={compact}
        theme={theme}
        onAdd={(target) => {
          if (picking) change((current) => addEntry(current, picking.place, target));
        }}
      />
    </SettingsSection>
  );
}

