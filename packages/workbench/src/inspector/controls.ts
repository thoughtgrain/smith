/**
 * The inspector's Design controls, from whichever styling adapter the project uses:
 * styling/css/controls.ts for plain CSS (the default) and styling/tailwind/controls.ts for
 * Tailwind. Both share `ControlId`, so labels and the edit queue don't care which one is in use.
 */

export * from '../styling/tailwind/controls'
export * from '../styling/css/controls'
