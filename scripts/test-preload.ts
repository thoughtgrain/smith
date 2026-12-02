/**
 * bun test preload (bunfig.toml [test]).
 *
 * Smith ships upstream's Claude backend behind the Claude sign-in module, which is off by
 * default (packages/shared/src/config/smith-modules.ts). Upstream's own tests exercise that
 * backend, so test runs turn the module on through SMITH_MODULES; Smith's tests that check the
 * off state clear it themselves. An explicit SMITH_MODULES (even empty) is left as it is.
 */
if (process.env.SMITH_MODULES === undefined) process.env.SMITH_MODULES = 'claude'
