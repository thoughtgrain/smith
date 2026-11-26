// N-API glue for Apple's on-device model (on-device-model.swift).
//
//   availability(): number           // the codes in on-device-model.swift
//   respond(id, prompt, instructions?, maxTokens?, shape?): Promise<string>
//   cancel(id): void                 // stops a running request; its promise rejects
//
// `id` is a number the caller picks per request (unique while it runs); `shape` is 0 for text,
// 1 or 2 for a Margin action, 3 to 5 for Feed's rating, query and pattern, as JSON (see
// on-device-model.swift).
//
// The Swift side answers on a background thread, so the result crosses back to JavaScript
// through a thread-safe function, which resolves or rejects the promise on the main thread.

#include <node_api.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

typedef void (*ondevice_callback)(void *context, const char *text, const char *error);
extern int ondevice_availability(void);
extern void ondevice_respond(int64_t id, const char *prompt, const char *instructions, int max_tokens, int shape, void *context, ondevice_callback callback);
extern void ondevice_cancel(int64_t id);

typedef struct {
  napi_deferred deferred;
  napi_threadsafe_function tsfn;
} Request;

typedef struct {
  char *text;
  char *error;
} Result;

static char *copy(const char *s) {
  if (!s) return NULL;
  size_t n = strlen(s) + 1;
  char *out = malloc(n);
  if (out) memcpy(out, s, n);
  return out;
}

// Runs on the JS thread: settle the promise and free everything
static void settle(napi_env env, napi_value js_cb, void *context, void *data) {
  (void)js_cb;
  Request *request = context;
  Result *result = data;
  if (env && result) {
    napi_value value;
    if (result->text) {
      napi_create_string_utf8(env, result->text, NAPI_AUTO_LENGTH, &value);
      napi_resolve_deferred(env, request->deferred, value);
    } else {
      napi_value message;
      napi_create_string_utf8(env, result->error ? result->error : "The on-device model failed", NAPI_AUTO_LENGTH, &message);
      napi_create_error(env, NULL, message, &value);
      napi_reject_deferred(env, request->deferred, value);
    }
  }
  if (result) {
    free(result->text);
    free(result->error);
    free(result);
  }
  napi_release_threadsafe_function(request->tsfn, napi_tsfn_release);
  free(request);
}

// Runs on the Swift task's thread: copy the strings and hand them to the JS thread
static void on_answer(void *context, const char *text, const char *error) {
  Request *request = context;
  Result *result = calloc(1, sizeof(Result));
  if (result) {
    result->text = copy(text);
    result->error = text ? NULL : copy(error);
  }
  napi_call_threadsafe_function(request->tsfn, result, napi_tsfn_blocking);
}

static char *string_arg(napi_env env, napi_value value) {
  napi_valuetype type;
  if (napi_typeof(env, value, &type) != napi_ok || type != napi_string) return NULL;
  size_t length = 0;
  napi_get_value_string_utf8(env, value, NULL, 0, &length);
  char *out = malloc(length + 1);
  if (!out) return NULL;
  napi_get_value_string_utf8(env, value, out, length + 1, &length);
  return out;
}

static napi_value Availability(napi_env env, napi_callback_info info) {
  (void)info;
  napi_value result;
  napi_create_int32(env, ondevice_availability(), &result);
  return result;
}

static int64_t int64_arg(napi_env env, napi_value value) {
  int64_t out = 0;
  napi_valuetype type;
  if (napi_typeof(env, value, &type) == napi_ok && type == napi_number) napi_get_value_int64(env, value, &out);
  return out;
}

static napi_value Respond(napi_env env, napi_callback_info info) {
  size_t argc = 5;
  napi_value argv[5];
  napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
  int64_t id = argc > 0 ? int64_arg(env, argv[0]) : 0;
  char *prompt = argc > 1 ? string_arg(env, argv[1]) : NULL;
  if (!prompt) {
    napi_throw_type_error(env, NULL, "respond(id, prompt, instructions?, maxTokens?, shape?) needs a prompt string");
    return NULL;
  }
  char *instructions = argc > 2 ? string_arg(env, argv[2]) : NULL;
  int max_tokens = argc > 3 ? (int)int64_arg(env, argv[3]) : 0;
  int shape = argc > 4 ? (int)int64_arg(env, argv[4]) : 0;

  napi_value promise;
  Request *request = calloc(1, sizeof(Request));
  if (!request) {
    free(prompt);
    free(instructions);
    napi_throw_error(env, NULL, "Out of memory");
    return NULL;
  }
  napi_create_promise(env, &request->deferred, &promise);
  napi_value name;
  napi_create_string_utf8(env, "on-device-model", NAPI_AUTO_LENGTH, &name);
  napi_create_threadsafe_function(env, NULL, NULL, name, 0, 1, NULL, NULL, request, settle, &request->tsfn);

  // The Swift side copies both strings before it returns
  ondevice_respond(id, prompt, instructions, max_tokens, shape, request, on_answer);
  free(prompt);
  free(instructions);
  return promise;
}

static napi_value Cancel(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
  if (argc > 0) ondevice_cancel(int64_arg(env, argv[0]));
  return NULL;
}

static napi_value Init(napi_env env, napi_value exports) {
  napi_property_descriptor props[] = {
    { "availability", NULL, Availability, NULL, NULL, NULL, napi_default, NULL },
    { "respond", NULL, Respond, NULL, NULL, NULL, napi_default, NULL },
    { "cancel", NULL, Cancel, NULL, NULL, NULL, napi_default, NULL },
  };
  napi_define_properties(env, exports, sizeof(props) / sizeof(props[0]), props);
  return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
