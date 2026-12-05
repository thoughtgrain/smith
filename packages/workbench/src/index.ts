/**
 * Workbench's code bridge (docs/workbench/plan.md): the design IR, the React/JSX adapter, Tailwind
 * class edits, layer anchors, project scanning and canvas documents. Runs on the server side.
 * The renderer imports `@craft-agent/workbench/canvas`, which is pure.
 */

export * from './ir/types'
export { parseJsx, locate, type ParsedFile } from './adapters/react-jsx/parse'
export { patchJsx, type PatchOp, type PatchResult } from './adapters/react-jsx/patch'
export { printJsx } from './adapters/react-jsx/print'
export { fingerprint, type Fingerprint } from './anchors/fingerprint'
export { buildLineMap } from './anchors/linemap'
export { indexFile, resolveAnchor, type Resolution } from './anchors/resolve'
export { layersTouched } from './anchors/touched'
export { loadProjectTheme, parseThemeCss, createClassMerge, type TailwindTheme } from './styling/tailwind/theme'
export { SidecarError, applyEdits, type TextEdit } from './edits'
export { renderNode, collectClasses, enclosingName, escapeHtml } from './render/html'
export { compileCanvasCss } from './render/tailwind-css'
export { scanProject, matchComponents, exportedNames, PATTERNS, KNOWN_LIBRARIES, type ScanResult, type ComponentCandidate, type Pattern } from './project/scan'
export { findComponent, type ComponentDefinition } from './project/components'
export { createProject, newProjectFiles, folderIsEmpty, packageManager, installDependencies, NEW_PROJECT_PAGE, type InstallResult } from './project/new-project'
export { openDocument, renderDocument, writeEdits, writeSource, linesChangedBetween, resolveInRoot, versionOf, type CanvasDocument, type CanvasFrame, type WriteResult } from './project/document'
export { ProjectRegistry, projectId, type ProjectRecord } from './project/registry'
export type { WorkbenchProject, WorkbenchProjectListing, WorkbenchWriteResult } from './project/rpc-types'
