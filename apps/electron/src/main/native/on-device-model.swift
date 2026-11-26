// Apple's on-device model (Foundation Models, macOS 26+) for Newt: quick actions, the daily
// prompt and the Margin can run on the Mac's own model, with nothing leaving it.
//
// Two C entry points for the N-API glue in on-device-model.c:
//
//   newt_fm_availability() -> Int32
//     0 available, 1 device not eligible, 2 Apple Intelligence off, 3 model not ready
//     (downloading), 4 unavailable for another reason, 5 needs macOS 26 / an SDK with the framework
//
//   newt_fm_respond(prompt, instructions, maxTokens, context, callback)
//     Starts one LanguageModelSession turn and returns at once. `callback(context, text, error)`
//     is called exactly once, on a background thread: `text` on success, `error` (a short
//     sentence) on failure. The strings are only valid during the call.
//
// One session per request: Newt's requests are independent, and a fresh session keeps the
// 4,096-token context for the request instead of an old transcript.
//
// The framework is weak-linked (see scripts/build/on-device-model.ts), so the addon loads on older
// macOS and simply reports 5.

import Foundation
#if canImport(FoundationModels)
import FoundationModels
#endif

public typealias NewtFMCallback = @convention(c) (UnsafeMutableRawPointer?, UnsafePointer<CChar>?, UnsafePointer<CChar>?) -> Void

@_cdecl("newt_fm_availability")
public func newtFMAvailability() -> Int32 {
#if canImport(FoundationModels)
  if #available(macOS 26.0, *) {
    switch SystemLanguageModel.default.availability {
    case .available:
      return 0
    case .unavailable(.deviceNotEligible):
      return 1
    case .unavailable(.appleIntelligenceNotEnabled):
      return 2
    case .unavailable(.modelNotReady):
      return 3
    case .unavailable(_):
      return 4
    }
  }
#endif
  return 5
}

private func finish(_ callback: NewtFMCallback, _ context: UnsafeMutableRawPointer?, text: String?, error: String?) {
  if let text {
    text.withCString { callback(context, $0, nil) }
  } else {
    (error ?? "The on-device model failed").withCString { callback(context, nil, $0) }
  }
}

#if canImport(FoundationModels)
@available(macOS 26.0, *)
private func describe(_ error: Error) -> String {
  if let generation = error as? LanguageModelSession.GenerationError {
    switch generation {
    case .exceededContextWindowSize:
      return "The text is too long for the on-device model"
    case .guardrailViolation:
      return "The on-device model declined this request"
    case .unsupportedLanguageOrLocale:
      return "The on-device model doesn't support this language"
    case .assetsUnavailable:
      return "The on-device model isn't ready yet"
    case .rateLimited:
      return "The on-device model is busy; try again in a moment"
    default:
      return "The on-device model failed: \(generation.localizedDescription)"
    }
  }
  return "The on-device model failed: \(error.localizedDescription)"
}
#endif

@_cdecl("newt_fm_respond")
public func newtFMRespond(
  _ prompt: UnsafePointer<CChar>,
  _ instructions: UnsafePointer<CChar>?,
  _ maxTokens: Int32,
  _ context: UnsafeMutableRawPointer?,
  _ callback: NewtFMCallback
) {
  let promptText = String(cString: prompt)
  let instructionText = instructions.map { String(cString: $0) }
#if canImport(FoundationModels)
  if #available(macOS 26.0, *) {
    guard case .available = SystemLanguageModel.default.availability else {
      finish(callback, context, text: nil, error: "The on-device model isn't available on this Mac")
      return
    }
    Task.detached(priority: .userInitiated) {
      do {
        let session = instructionText.map { LanguageModelSession(instructions: $0) } ?? LanguageModelSession()
        let options = GenerationOptions(maximumResponseTokens: maxTokens > 0 ? Int(maxTokens) : nil)
        let response = try await session.respond(to: promptText, options: options)
        finish(callback, context, text: response.content, error: nil)
      } catch {
        finish(callback, context, text: nil, error: describe(error))
      }
    }
    return
  }
#endif
  _ = promptText
  _ = instructionText
  finish(callback, context, text: nil, error: "The on-device model needs macOS 26")
}
