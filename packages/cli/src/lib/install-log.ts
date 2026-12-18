// V1 readers are kept separate from mutations so malformed receipts cannot become empty writes.
export { readState, migration, identity, logName, type Entry, type State } from "../engine/state.js";
