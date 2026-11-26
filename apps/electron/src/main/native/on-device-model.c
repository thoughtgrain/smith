// N-API glue for Apple's on-device model (on-device-model.swift).
//
//   availability(): number           // the codes in on-device-model.swift
//   respond(prompt, instructions?, maxTokens?): Promise<string>
//
// The Swift side answers on a background thread, so the result crosses back to JavaScript
// through a thread-safe function, which resolves or rejects the promise on the main thread.

#include <node_api.h>
#include <stdlib.h>
#include <string.h>

typedef void (*newt_fm_callback)(void *context, const char *text, const char *error);
extern int newt_fm_availability(void);
extern void newt_fm_respond(const char *prompt, const char *instructions, int max_tokens, void *context, newt_fm_callback callback);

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
  napi_create_int32(env, newt_fm_availability(), &result);
  return result;
}

static napi_value Respond(napi_env env, napi_callback_info info) {
  size_t argc = 3;
  napi_value argv[3];
  napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
  char *prompt = argc > 0 ? string_arg(env, argv[0]) : NULL;
  if (!prompt) {
    napi_throw_type_error(env, NULL, "respond(prompt, instructions?, maxTokens?) needs a prompt string");
    return NULL;
  }
  char *instructions = argc > 1 ? string_arg(env, argv[1]) : NULL;
  int max_tokens = 0;
  if (argc > 2) napi_get_value_int32(env, argv[2], &max_tokens);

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
  napi_create_string_utf8(env, "newt-on-device-model", NAPI_AUTO_LENGTH, &name);
  napi_create_threadsafe_function(env, NULL, NULL, name, 0, 1, NULL, NULL, request, settle, &request->tsfn);

  // The Swift side copies both strings before it returns
  newt_fm_respond(prompt, instructions, max_tokens, request, on_answer);
  free(prompt);
  free(instructions);
  return promise;
}

static napi_value Init(napi_env env, napi_value exports) {
  napi_property_descriptor props[] = {
    { "availability", NULL, Availability, NULL, NULL, NULL, napi_default, NULL },
    { "respond", NULL, Respond, NULL, NULL, NULL, napi_default, NULL },
  };
  napi_define_properties(env, exports, sizeof(props) / sizeof(props[0]), props);
  return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
