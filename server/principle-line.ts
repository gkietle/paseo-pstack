/** The files an installed `pstack/` folder must hold, relative to that folder. */
export const COORDINATOR_FILE = "skills/poteto-mode/SKILL.md";
export const WORKER_FILE = "skills/poteto-mode/worker.md";
/** The skill index that the sync tool writes, relative to the port folder `pstack/`. */
export const INDEX_FILE = "skill-index.md";

/** The line that a child opened from a role ends every reply with. `MARKER_LINE` is the last line of every brief to that child. */
export const MARKER = "pstack: brief read";
export const MARKER_LINE = `End every reply with the line \`${MARKER}\`.`;
/** The one message to a child whose finished turn did not end with the marker. */
export const FOLLOW_UP = `Your last reply did not end with the line \`${MARKER}\`. Send your reply again and end it with that line.`;
