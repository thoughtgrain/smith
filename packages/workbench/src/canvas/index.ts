/**
 * Everything the renderer needs from Workbench, all pure (no Node, no DOM): the canvas protocol,
 * the runtime and srcdoc, geometry, the layer tree, and the inspector's controls.
 */

export * from './protocol'
export * from './runtime'
export * from './geometry'
export * from './tree'
export * from '../inspector/controls'
export type { IRNode, NodeKind, PropValue, SourceRef } from '../ir/types'
export type { PatchOp } from '../adapters/react-jsx/patch'
export type { DeclarationOp } from '../styling/css/write'
export type { NodeCssState, StyleTarget, UnstylableReason } from '../styling/css/project'
export type { CssToken, TokenKind } from '../styling/css/tokens'
export type { StylingKind } from '../styling'
export type { TailwindTheme } from '../styling/tailwind/theme'
export type { CanvasDocument, CanvasFrame, WriteResult, WorkbenchOp } from '../project/document'
export type { ScanResult, ComponentCandidate, Pattern, Framework, Styling } from '../project/scan'
export type { ProjectRecord } from '../project/registry'
export type { WorkbenchProject, WorkbenchProjectListing, WorkbenchWriteResult } from '../project/rpc-types'
export type { AskScope, ResolvedAnchor, TurnAnchor, TurnStatus, TurnChange, CheckId, CheckProblem, CheckResult, WorkbenchTurn, WorkbenchAskResult, ModelEditOutcome } from '../agent/types'
export type { ComponentDefinition } from '../project/components'
export type { CapturedElement, CaptureMatch, CaptureResult, PickState } from '../browser/capture'
