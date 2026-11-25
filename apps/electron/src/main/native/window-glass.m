/*
 * Liquid Glass behind a BrowserWindow's web contents, compiled to dist/native/window-glass.node
 * (scripts/build/window-glass.ts) and loaded by src/main/window-glass.ts.
 *
 * Public AppKit only: NSGlassEffectView (macOS 26) and its documented cornerRadius. The class is
 * looked up at runtime instead of linked, so this builds against any SDK and loads on macOS 12+;
 * before macOS 26 isAvailable() is false and the window keeps its NSVisualEffectView vibrancy.
 *
 * Why native glass rather than CSS: the system draws NSGlassEffectView, so it follows the user's
 * Liquid Glass setting (Clear or Tinted), Reduce Transparency, Increase Contrast and light/dark on
 * its own. macOS doesn't tell apps which Liquid Glass look is chosen (Apple forums thread 805589),
 * so a CSS imitation can't follow it.
 *
 * How it fits Electron: the window is created with vibrancy as before, so it keeps its native
 * frame, resizing, shadow and rounded corners (a `transparent: true` window loses the first two
 * and its shadow on macOS). Electron puts an NSVisualEffectView at the bottom of the content view
 * for vibrancy; the glass goes directly above it, still below the web contents, and the effect
 * view is hidden, since glass over a blur reads flat. detach() puts it back.
 *
 * Exports (all must run on the main thread, which is where Electron's main process JS runs):
 *   isAvailable(): boolean
 *   attach(handle: Buffer): boolean   handle = BrowserWindow.getNativeWindowHandle()
 *   detach(handle: Buffer): boolean
 */

#import <AppKit/AppKit.h>
#import <objc/message.h>
#include <node_api.h>

static NSString *const GLASS_ID = @"craft.window-glass";

static Class glassClass(void) {
  return NSClassFromString(@"NSGlassEffectView");
}

/* getNativeWindowHandle() on macOS is a Buffer holding the window's content NSView pointer */
static NSView *viewFromHandle(napi_env env, napi_value value) {
  bool isBuffer = false;
  if (napi_is_buffer(env, value, &isBuffer) != napi_ok || !isBuffer) return nil;
  void *data = NULL;
  size_t length = 0;
  if (napi_get_buffer_info(env, value, &data, &length) != napi_ok || length < sizeof(void *)) return nil;
  void *pointer = NULL;
  memcpy(&pointer, data, sizeof(void *));
  id object = (__bridge id)pointer;
  return [object isKindOfClass:[NSView class]] ? (NSView *)object : nil;
}

/* The view the glass goes into: the window's content view, so it sits under every web view */
static NSView *hostView(NSView *handleView) {
  NSWindow *window = handleView.window;
  return window.contentView ?: handleView;
}

static NSView *existingGlass(NSView *host) {
  for (NSView *subview in host.subviews) {
    if ([subview.identifier isEqualToString:GLASS_ID]) return subview;
  }
  return nil;
}

/* Electron's vibrancy view: the NSVisualEffectView it adds to the content view */
static NSVisualEffectView *vibrancyView(NSView *host) {
  for (NSView *subview in host.subviews) {
    if ([subview isKindOfClass:[NSVisualEffectView class]]) return (NSVisualEffectView *)subview;
  }
  return nil;
}

static napi_value boolValue(napi_env env, bool flag) {
  napi_value value;
  napi_get_boolean(env, flag, &value);
  return value;
}

static napi_value IsAvailable(napi_env env, napi_callback_info info) {
  (void)info;
  return boolValue(env, glassClass() != Nil);
}

static napi_value Attach(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  if (napi_get_cb_info(env, info, &argc, argv, NULL, NULL) != napi_ok || argc < 1) return boolValue(env, false);
  if (![NSThread isMainThread]) return boolValue(env, false);

  Class cls = glassClass();
  NSView *handleView = viewFromHandle(env, argv[0]);
  if (cls == Nil || handleView == nil) return boolValue(env, false);

  NSView *host = hostView(handleView);
  if (existingGlass(host) != nil) return boolValue(env, true);

  NSView *glass = [[cls alloc] initWithFrame:host.bounds];
  glass.identifier = GLASS_ID;
  glass.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
  /* The window's own frame rounds and clips the corners, so the glass is square */
  SEL setCornerRadius = NSSelectorFromString(@"setCornerRadius:");
  if ([glass respondsToSelector:setCornerRadius]) {
    ((void (*)(id, SEL, CGFloat))objc_msgSend)(glass, setCornerRadius, (CGFloat)0);
  }

  /* Directly above Electron's vibrancy view, below the web contents and any WebContentsView */
  NSVisualEffectView *vibrancy = vibrancyView(host);
  if (vibrancy != nil) {
    [host addSubview:glass positioned:NSWindowAbove relativeTo:vibrancy];
    vibrancy.hidden = YES;
  } else {
    [host addSubview:glass positioned:NSWindowBelow relativeTo:nil];
  }
  return boolValue(env, true);
}

static napi_value Detach(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  if (napi_get_cb_info(env, info, &argc, argv, NULL, NULL) != napi_ok || argc < 1) return boolValue(env, false);
  if (![NSThread isMainThread]) return boolValue(env, false);
  NSView *handleView = viewFromHandle(env, argv[0]);
  if (handleView == nil) return boolValue(env, false);
  NSView *host = hostView(handleView);
  NSView *glass = existingGlass(host);
  [glass removeFromSuperview];
  vibrancyView(host).hidden = NO;
  return boolValue(env, glass != nil);
}

static void exportFunction(napi_env env, napi_value exports, const char *name, napi_callback callback) {
  napi_value fn;
  napi_create_function(env, name, NAPI_AUTO_LENGTH, callback, NULL, &fn);
  napi_set_named_property(env, exports, name, fn);
}

NAPI_MODULE_INIT() {
  exportFunction(env, exports, "isAvailable", IsAvailable);
  exportFunction(env, exports, "attach", Attach);
  exportFunction(env, exports, "detach", Detach);
  return exports;
}
