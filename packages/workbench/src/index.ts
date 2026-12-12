/**
 * Workbench's code bridge (docs/workbench/plan.md): the design IR, the React/JSX adapter, the
 * styling adapters (plain CSS and Tailwind), layer anchors, project scanning and canvas documents. Runs on the server side.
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
export { compileCanvasCss } from './styling/tailwind/canvas-css'
export { scanProject, matchComponents, exportedNames, PATTERNS, KNOWN_LIBRARIES, type ScanResult, type ComponentCandidate, type Pattern } from './project/scan'
export { findComponent, type ComponentDefinition } from './project/components'
export { createProject, newProjectFiles, folderIsEmpty, packageManager, installDependencies, NEW_PROJECT_PAGE, type InstallResult } from './project/new-project'
export { openDocument, renderDocument, writeEdits, writeSource, linesChangedBetween, resolveInRoot, versionOf, type CanvasDocument, type CanvasFrame, type WriteResult, type WorkbenchOp } from './project/document'
export { stylingFromScan, type StylingContext, type StylingKind } from './styling'
export { CssProject, type NodeCssState, type StyleTarget } from './styling/css/project'
export { parseCss, simpleClassRules, type CssSheet, type CssBlock, type CssDeclaration } from './styling/css/parse'
export { readTokens, classifyToken, type CssToken, type TokenKind } from './styling/css/tokens'
export { planCssWrite, isDeclarationOp, type DeclarationOp } from './styling/css/write'
export { buildCanvasCss, canvasModuleClass, scopeModule } from './styling/css/canvas-css'
export { ProjectRegistry, projectId, type ProjectRecord } from './project/registry'
export type { WorkbenchProject, WorkbenchProjectListing, WorkbenchWriteResult } from './project/rpc-types'
