# Liquid Glass on macOS 26

On macOS 26 and later, Smith's windows use Liquid Glass. Everywhere else (older macOS, Windows, Linux, the web UI) nothing changes. This doc covers where the glass goes, how it's made, how it follows the system's settings, and what I couldn't test without a Mac.

## Where the glass goes

I followed Apple's split: the navigation layer floats on glass, and content stays solid.

| Surface | Glass? | How |
|---|---|---|
| Window canvas: sidebar, top bar, the gaps between panels | Yes | Native `NSGlassEffectView` behind the web contents |
| Menus, popovers, selects, zoom controls (`.popover-styled`) | Yes | CSS, in `packages/ui/src/styles/base.css` |
| Floating controls: the annotation island (`.glass-control`) | Yes | CSS |
| The floating main action: the compact new-chat button (`.glass-primary`) | Yes, with an accent glyph instead of a solid accent fill | CSS |
| Content cards, transcripts, the composer, dialogs, toasts | No | Unchanged |

All the CSS is gated on `html[data-glass]`, which only a glass window sets. The scenic themes still work the way they did before.

## Why the canvas is native and the rest is CSS

Electron has no Liquid Glass of its own. A native view can only sit *behind* the web contents, though, and menus and popovers are drawn *inside* the page, over the content. So the canvas gets the real thing, and the floating surfaces get CSS that looks close to it.

The real thing matters most where it's biggest. The system draws `NSGlassEffectView` itself, so the window canvas follows the Liquid Glass look (Clear or Tinted), Reduce Transparency, Increase Contrast and light/dark with no code from us.

### The native part

`apps/electron/src/main/native/window-glass.m` is a small N-API addon. It's built exactly like Quick Ask's input addon: plain clang, universal, macOS 12 minimum, no node-gyp (`scripts/build/window-glass.ts`).

- It uses only public AppKit. It looks up `NSGlassEffectView` by name at runtime instead of linking it, so it builds against any SDK, and on macOS before 26 `isAvailable()` just returns false.
- The window is still created with `vibrancy: 'under-window'`. I tried a `transparent: true` window first, but Electron's docs say transparent windows aren't resizable and lose the native shadow on macOS. A main window can't ship like that. With vibrancy, Electron makes the web contents see-through and keeps the native frame. The addon then puts the glass directly above Electron's `NSVisualEffectView` and hides that view, since glass over a blur reads flat.
- The window's own frame rounds and clips the corners, so the glass doesn't need a radius.
- If the addon is missing or `attach` fails, the vibrancy view simply stays. A Mac release build fails without the addon, the same rule as Quick Ask's addon, while dev builds just warn.

`apps/electron/src/main/window-glass.ts` loads the addon, attaches it in `WindowManager.createWindow`, and handles the system settings.

## Following the system's settings

| Setting | Native canvas | CSS surfaces |
|---|---|---|
| Clear / Tinted | Follows it (the system draws it) | Can't follow it: macOS doesn't tell apps which one is chosen (Apple's forums say the same). The fill is set for contrast instead; see below |
| Reduce Transparency | The system makes it opaque | Solid `--surface-floating`, no blur. The canvas goes solid too |
| Increase Contrast | The system handles it | Solid fill plus a 1px `--border-control` outline (3:1), so an edge never depends on what's behind it |
| Light / dark | Follows it | Follows it (`.dark` tokens) |
| Reduce Motion | Nothing animates | Unchanged; Smith's existing motion rules apply |

The main process reads `nativeTheme.prefersReducedTransparency` and `nativeTheme.shouldUseHighContrastColors`. It passes them to the window as a launch argument, so the first paint is right, and pushes changes on `nativeTheme`'s `updated` event over a window-local IPC channel (`window:appearance`). This is the same pattern as `getWindowVibrancy`: no server round-trip, because these settings belong to the window, not the workspace. `ThemeContext` turns them into `data-reduce-transparency` and `data-contrast="more"` on `<html>`. The CSS also listens to `prefers-reduced-transparency` and `prefers-contrast` as a backstop.

## Contrast

Since I can't know whether Clear or Tinted is on, I picked the glass fill that keeps every text role at 4.5:1 or better over the worst case, a solid black or solid white backdrop:

| | Fill | text | secondary | tertiary | accent text |
|---|---|---|---|---|---|
| Light | 90% `--surface-floating` | 13.4 | 7.7 | 5.0 | 5.2 |
| Dark | 92% | 11.0 | 7.4 | 4.9 | 5.7 |

The blur averages what's behind, so real backdrops do better than these numbers. The look comes mostly from the blur, the saturation and the lit top edge, not from see-through fill.

These numbers are for the default theme. Other themes have their own `--surface-floating`, and a very dark or very light one could land differently.

The canvas keeps the 72% fill it has over vibrancy today. The sidebar's text sits on it, and I haven't measured how it reads over Clear glass yet.

## What still needs a Mac

I wrote and typechecked all of this in a Linux container, so the native part hasn't been compiled or run. On the Mac:

1. `bun run electron:dev` and check that the build log says the Liquid Glass addon built.
2. On macOS 26+, check that the sidebar and top bar are glass, the window still resizes, and it still has its shadow and rounded corners.
3. Switch System Settings › Appearance › Liquid Glass between Clear and Tinted with the app open. The canvas should change on its own.
4. Turn on Reduce Transparency and Increase Contrast in Accessibility › Display. Menus should go solid, and get an outline with Increase Contrast, without a relaunch.
5. Check sidebar text contrast over a busy, bright wallpaper with Clear glass. If it's low, raise the canvas fill.
6. Open a WebContentsView (the browser pane) and check it still draws above the glass.
