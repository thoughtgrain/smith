// Apple's on-device model (Foundation Models, macOS 26+) for Writing: quick actions, the daily
// prompt and the Margin can run on the Mac's own model, with nothing leaving it.
//
// Three C entry points for the N-API glue in on-device-model.c:
//
//   ondevice_availability() -> Int32
//     0 available, 1 device not eligible, 2 Apple Intelligence off, 3 model not ready
//     (downloading), 4 unavailable for another reason, 5 needs macOS 26 / an SDK with the framework
//
//   ondevice_respond(id, prompt, instructions, maxTokens, shape, context, callback)
//     Starts one LanguageModelSession turn and returns at once. `callback(context, text, error)`
//     is called exactly once, on a background thread: `text` on success, `error` (a short
//     sentence) on failure. The strings are only valid during the call.
//     `shape` picks what comes back:
//       0  plain text
//       1  a Margin action as JSON, any of search / reply / propose (guided generation)
//       2  the same without search, for the last call of a Margin turn
//       3  Feed: an item rated signal or hype, with why
//       4  Feed: a search query for earlier items about the same development
//       5  Feed: whether the item continues one of those (a pattern id, new, or none)
//     Guided generation makes the model fill a fixed structure instead of writing JSON itself,
//     which a ~3B model gets wrong more often than the local models do. The JSON it comes back
//     as is the same shape `parseMarginAction` (packages/shared/src/writing/margin.ts) reads.
//
//   ondevice_cancel(id)
//     Cancels a request that's still running (the app gave up on it, e.g. on a timeout), so the
//     model is free for the next one. Its callback still fires, with an error.
//
// One session per request: the requests are independent, and a fresh session keeps the
// 4,096-token context for the request instead of an old transcript.
//
// The framework is weak-linked (see scripts/build/on-device-model.ts), so the addon loads on older
// macOS and simply reports 5.

import Foundation
#if canImport(FoundationModels)
import FoundationModels
#endif

public typealias OnDeviceCallback = @convention(c) (UnsafeMutableRawPointer?, UnsafePointer<CChar>?, UnsafePointer<CChar>?) -> Void

@_cdecl("ondevice_availability")
public func onDeviceAvailability() -> Int32 {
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

// MARK: - Running requests, so they can be cancelled

/// The tasks still running, by the id the app gave them. The lock is held while a task is created
/// and stored, and its own removal takes the lock too, so a task that finishes at once can't
/// leave a stale entry behind.
private final class RunningRequests: @unchecked Sendable {
  private let lock = NSLock()
  private var tasks: [Int64: Task<Void, Never>] = [:]

  func start(_ id: Int64, _ body: @escaping @Sendable () async -> Void) {
    lock.lock()
    defer { lock.unlock() }
    tasks[id] = Task.detached(priority: .userInitiated) { [weak self] in
      await body()
      self?.finished(id)
    }
  }

  func finished(_ id: Int64) {
    lock.lock()
    tasks[id] = nil
    lock.unlock()
  }

  func cancel(_ id: Int64) {
    lock.lock()
    let task = tasks.removeValue(forKey: id)
    lock.unlock()
    task?.cancel()
  }
}

private let running = RunningRequests()

@_cdecl("ondevice_cancel")
public func onDeviceCancel(_ id: Int64) {
  running.cancel(id)
}

// MARK: - Answers

private func finish(_ callback: OnDeviceCallback, _ context: UnsafeMutableRawPointer?, text: String?, error: String?) {
  if let text {
    text.withCString { callback(context, $0, nil) }
  } else {
    (error ?? "The on-device model failed").withCString { callback(context, nil, $0) }
  }
}

#if canImport(FoundationModels)
@available(macOS 26.0, *)
@Generable
struct MarginActionAnswer {
  @Guide(description: "search to look through the writer's other drafts first, reply to answer in words, propose to rewrite the passage", .anyOf(["search", "reply", "propose"]))
  var action: String
  @Guide(description: "For search: a few words to look for. Empty otherwise.")
  var query: String
  @Guide(description: "For reply: the answer, short and plain. For propose: the passage rewritten, keeping its Markdown, voice and person. Empty for search.")
  var text: String
  @Guide(description: "For propose: one sentence on what changed. Empty otherwise.")
  var note: String
}

@available(macOS 26.0, *)
@Generable
struct MarginFinalAnswer {
  @Guide(description: "reply to answer in words, propose to rewrite the passage", .anyOf(["reply", "propose"]))
  var action: String
  @Guide(description: "For reply: the answer, short and plain. For propose: the passage rewritten, keeping its Markdown, voice and person.")
  var text: String
  @Guide(description: "For propose: one sentence on what changed. Empty otherwise.")
  var note: String
}

// Feed (packages/shared/src/feed/rating.ts reads these as JSON)

@available(macOS 26.0, *)
@Generable
struct FeedRatingAnswer {
  @Guide(description: "signal when it is concrete and credible, hype when it is loud with little substance yet", .anyOf(["signal", "hype"]))
  var rating: String
  @Guide(description: "One plain sentence, at most 25 words, on what makes it so.")
  var why: String
}

@available(macOS 26.0, *)
@Generable
struct FeedQueryAnswer {
  @Guide(description: "Two to five plain words naming the development the item is about.")
  var query: String
}

@available(macOS 26.0, *)
@Generable
struct FeedPatternAnswer {
  @Guide(description: "An existing pattern id from the list, new, or none.")
  var pattern: String
  @Guide(description: "For new: two to four words naming the development. Empty otherwise.")
  var name: String
  @Guide(description: "The numbers of the earlier items the new item continues.")
  var matches: [Int]
  @Guide(description: "One plain sentence.")
  var why: String
}

/// Any answer as JSON, for the shapes whose fields aren't all strings
private func json(_ object: [String: Any]) -> String {
  guard let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]),
        let text = String(data: data, encoding: .utf8) else {
    return "{}"
  }
  return text
}

/// The action as the JSON `parseMarginAction` reads
private func actionJSON(_ fields: [String: String]) -> String {
  let kept = fields.filter { !$0.value.isEmpty || $0.key == "action" }
  guard let data = try? JSONSerialization.data(withJSONObject: kept, options: [.sortedKeys]),
        let json = String(data: data, encoding: .utf8) else {
    return "{}"
  }
  return json
}

@available(macOS 26.0, *)
private func describe(_ error: Error) -> String {
  if error is CancellationError {
    return "The on-device request was cancelled"
  }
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

@available(macOS 26.0, *)
private func generate(prompt: String, instructions: String?, maxTokens: Int32, shape: Int32) async throws -> String {
  let session = instructions.map { LanguageModelSession(instructions: $0) } ?? LanguageModelSession()
  let options = GenerationOptions(maximumResponseTokens: maxTokens > 0 ? Int(maxTokens) : nil)
  switch shape {
  case 1:
    let answer = try await session.respond(to: prompt, generating: MarginActionAnswer.self, options: options).content
    return actionJSON(["action": answer.action, "query": answer.query, "text": answer.text, "note": answer.note])
  case 2:
    let answer = try await session.respond(to: prompt, generating: MarginFinalAnswer.self, options: options).content
    return actionJSON(["action": answer.action, "text": answer.text, "note": answer.note])
  case 3:
    let answer = try await session.respond(to: prompt, generating: FeedRatingAnswer.self, options: options).content
    return json(["rating": answer.rating, "why": answer.why])
  case 4:
    let answer = try await session.respond(to: prompt, generating: FeedQueryAnswer.self, options: options).content
    return json(["query": answer.query])
  case 5:
    let answer = try await session.respond(to: prompt, generating: FeedPatternAnswer.self, options: options).content
    return json(["pattern": answer.pattern, "name": answer.name, "matches": answer.matches, "why": answer.why])
  default:
    return try await session.respond(to: prompt, options: options).content
  }
}
#endif

@_cdecl("ondevice_respond")
public func onDeviceRespond(
  _ id: Int64,
  _ prompt: UnsafePointer<CChar>,
  _ instructions: UnsafePointer<CChar>?,
  _ maxTokens: Int32,
  _ shape: Int32,
  _ context: UnsafeMutableRawPointer?,
  _ callback: OnDeviceCallback
) {
  let promptText = String(cString: prompt)
  let instructionText = instructions.map { String(cString: $0) }
#if canImport(FoundationModels)
  if #available(macOS 26.0, *) {
    guard case .available = SystemLanguageModel.default.availability else {
      finish(callback, context, text: nil, error: "The on-device model isn't available on this Mac")
      return
    }
    // The context pointer crosses into the task as a bit pattern: it's owned by the C glue,
    // which frees it only after the callback has run
    let contextBits = context.map { UInt(bitPattern: $0) }
    running.start(id) {
      let context = contextBits.flatMap { UnsafeMutableRawPointer(bitPattern: $0) }
      do {
        let text = try await generate(prompt: promptText, instructions: instructionText, maxTokens: maxTokens, shape: shape)
        finish(callback, context, text: text, error: nil)
      } catch {
        finish(callback, context, text: nil, error: describe(error))
      }
    }
    return
  }
#endif
  _ = (id, promptText, instructionText, shape)
  finish(callback, context, text: nil, error: "The on-device model needs macOS 26")
}
