/**
 * Workbench's agent side (docs/workbench/plan.md → The agent): the ask's message, the project
 * snapshot a turn can be skipped back to, what a turn changed, the checks its changes go through,
 * and the edit model's guarded search-and-replace. Server side; the renderer imports the types
 * through `@craft-agent/workbench/canvas`.
 */

export * from './types'
export { takeSnapshot, readCurrent, loadSnapshot, saveSnapshot, listSourceFiles, isSourceFile, hashOf, SnapshotTooLarge, type Snapshot } from './snapshot'
export { diffFiles, changesSince, restoreChanges, DIFF_MAX_CHARS } from './changes'
export { runChecks, checkParse, checkNames, checkTypes, nameIssues, parseTscOutput } from './checks'
export { buildAskMessage, buildEditPrompt, parseEditReply, applyModelEdit, type AskContext, type ClassChangeOp, type ModelEditReply } from './prompts'
export { TurnStore, newTurnId, MAX_TURNS_PER_PROJECT, MAX_HISTORY_PER_PROJECT } from './turns'
export { anchorsFor, resolveFileAnchors, manualAnchor, projectJj, startJjTurn, keepJjTurn, saveKeptFiles, loadKeptFiles, revertFiles, type KeptFiles, type RevertResult } from './history'
