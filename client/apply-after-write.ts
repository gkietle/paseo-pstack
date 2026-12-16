/** The writes of a settings state, as `useSettings` gives them. */
type Writes<Values> = {
  save(values: Values, revision: string): Promise<boolean>;
  reset(): Promise<boolean>;
};

/**
 * The settings state with `save` and `reset` that call `apply` after each write that succeeds, so
 * the role models file and the profiles follow every write the screen makes.
 */
export function applyAfterWrite<Values, State extends Writes<Values>>(settings: State, apply: () => void): State {
  return {
    ...settings,
    save: async (values: Values, revision: string) => {
      const saved = await settings.save(values, revision);
      if (saved) apply();
      return saved;
    },
    reset: async () => {
      const reset = await settings.reset();
      if (reset) apply();
      return reset;
    },
  };
}
