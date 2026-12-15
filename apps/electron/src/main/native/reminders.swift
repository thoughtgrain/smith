// smith-reminders: Smith's bridge to Apple Reminders (EventKit), one command per run.
//
//   smith-reminders <command>   with a JSON request on stdin, one JSON reply on stdout:
//   {"ok": true, "result": …} or {"ok": false, "error": "…"}
//
// Commands:
//   access                      → "granted" | "notDetermined" | "denied" | "restricted" | "writeOnly"
//   request                     → asks macOS for full access (shows the prompt once), then as access
//   lists                       → [{id, title, color}]
//   items   {listIds, includeCompleted, completedSinceMs?}  → [item]
//   add     {listId, title, notes?, due?: {date, time?}, priority?}  → item
//   update  {id, title?, notes?, due?: {date, time?} | null, completed?, priority?}  → item
//   delete  {id}                → null
//
// An item: {id, listId, title, notes?, due?: {date, time?}, completed, completedAtMs?, priority,
// createdAtMs?, modifiedAtMs?}. Dates are the Mac's local calendar dates.
//
// Built by scripts/build/reminders-helper.ts with the Command Line Tools (EventKit needs no Xcode).
// Run by the Smith app, so macOS shows Smith's own Reminders prompt (NSRemindersFullAccessUsageDescription).

import EventKit
import Foundation

let store = EKEventStore()

func reply(_ object: Any?) -> Never {
  let body: [String: Any] = ["ok": true, "result": object ?? NSNull()]
  let data = (try? JSONSerialization.data(withJSONObject: body)) ?? Data("{\"ok\":true,\"result\":null}".utf8)
  FileHandle.standardOutput.write(data)
  exit(0)
}

func fail(_ message: String) -> Never {
  let data = (try? JSONSerialization.data(withJSONObject: ["ok": false, "error": message])) ?? Data()
  FileHandle.standardOutput.write(data)
  exit(1)
}

func accessName() -> String {
  let status = EKEventStore.authorizationStatus(for: .reminder)
  if #available(macOS 14.0, *) {
    switch status {
    case .fullAccess: return "granted"
    case .writeOnly: return "writeOnly"
    case .denied: return "denied"
    case .restricted: return "restricted"
    case .notDetermined: return "notDetermined"
    @unknown default: return "denied"
    }
  }
  switch status {
  case .authorized: return "granted"
  case .denied: return "denied"
  case .restricted: return "restricted"
  case .notDetermined: return "notDetermined"
  default: return "denied"
  }
}

func requestAccess() -> String {
  let done = DispatchSemaphore(value: 0)
  if #available(macOS 14.0, *) {
    store.requestFullAccessToReminders { _, _ in done.signal() }
  } else {
    store.requestAccess(to: .reminder) { _, _ in done.signal() }
  }
  _ = done.wait(timeout: .now() + 120)
  return accessName()
}

func requireAccess() {
  if accessName() != "granted" { fail("Smith isn't allowed to use Reminders (System Settings › Privacy & Security › Reminders)") }
}

func readRequest() -> [String: Any] {
  let data = FileHandle.standardInput.readDataToEndOfFile()
  if data.isEmpty { return [:] }
  guard let obj = try? JSONSerialization.jsonObject(with: data), let dict = obj as? [String: Any] else {
    fail("The request isn't JSON")
  }
  return dict
}

func hex(_ color: CGColor?) -> String? {
  guard let c = color?.converted(to: CGColorSpace(name: CGColorSpace.sRGB)!, intent: .defaultIntent, options: nil),
        let comps = c.components, comps.count >= 3 else { return nil }
  let v = comps.prefix(3).map { Int(round(max(0, min(1, $0)) * 255)) }
  return String(format: "#%02x%02x%02x", v[0], v[1], v[2])
}

func ms(_ date: Date?) -> Any {
  guard let d = date else { return NSNull() }
  return Int64(d.timeIntervalSince1970 * 1000)
}

func dueDict(_ comps: DateComponents?) -> Any {
  guard let c = comps, let y = c.year, let m = c.month, let d = c.day else { return NSNull() }
  var out: [String: Any] = ["date": String(format: "%04d-%02d-%02d", y, m, d)]
  if let h = c.hour, let min = c.minute { out["time"] = String(format: "%02d:%02d", h, min) }
  return out
}

func dueComponents(_ value: Any?) -> DateComponents? {
  guard let dict = value as? [String: Any], let date = dict["date"] as? String else { return nil }
  let parts = date.split(separator: "-").compactMap { Int($0) }
  guard parts.count == 3 else { return nil }
  var c = DateComponents()
  c.calendar = Calendar.current
  c.timeZone = TimeZone.current
  c.year = parts[0]; c.month = parts[1]; c.day = parts[2]
  if let time = dict["time"] as? String {
    let t = time.split(separator: ":").compactMap { Int($0) }
    if t.count == 2 { c.hour = t[0]; c.minute = t[1] }
  }
  return c
}

func itemDict(_ r: EKReminder) -> [String: Any] {
  var out: [String: Any] = [
    "id": r.calendarItemIdentifier,
    "listId": r.calendar?.calendarIdentifier ?? "",
    "title": r.title ?? "",
    "completed": r.isCompleted,
    "priority": r.priority,
    "due": dueDict(r.dueDateComponents),
    "completedAtMs": ms(r.completionDate),
    "createdAtMs": ms(r.creationDate),
    "modifiedAtMs": ms(r.lastModifiedDate),
  ]
  if let notes = r.notes, !notes.isEmpty { out["notes"] = notes }
  return out
}

func calendars(_ ids: [String]) -> [EKCalendar] {
  let all = store.calendars(for: .reminder)
  return ids.isEmpty ? [] : all.filter { ids.contains($0.calendarIdentifier) }
}

func fetch(_ predicate: NSPredicate) -> [EKReminder] {
  let done = DispatchSemaphore(value: 0)
  var found: [EKReminder] = []
  store.fetchReminders(matching: predicate) { list in
    found = list ?? []
    done.signal()
  }
  _ = done.wait(timeout: .now() + 60)
  return found
}

func reminder(_ id: String?) -> EKReminder {
  guard let id = id, let item = store.calendarItem(withIdentifier: id) as? EKReminder else { fail("That reminder is gone") }
  return item
}

func save(_ r: EKReminder) {
  do { try store.save(r, commit: true) } catch { fail("Reminders didn't save it: \(error.localizedDescription)") }
}

func priority(_ value: Any?) -> Int? {
  guard let n = value as? Int, [0, 1, 5, 9].contains(n) else { return nil }
  return n
}

let args = CommandLine.arguments
guard args.count >= 2 else { fail("Usage: smith-reminders <access|request|lists|items|add|update|delete>") }

switch args[1] {
case "access":
  reply(accessName())

case "request":
  reply(requestAccess())

case "lists":
  requireAccess()
  let lists = store.calendars(for: .reminder).map { cal -> [String: Any] in
    var out: [String: Any] = ["id": cal.calendarIdentifier, "title": cal.title]
    if let color = hex(cal.cgColor) { out["color"] = color }
    return out
  }
  reply(lists)

case "items":
  requireAccess()
  let req = readRequest()
  let cals = calendars(req["listIds"] as? [String] ?? [])
  if cals.isEmpty { reply([]) }
  var items = fetch(store.predicateForIncompleteReminders(withDueDateStarting: nil, ending: nil, calendars: cals))
  if (req["includeCompleted"] as? Bool) == true {
    let sinceMs = (req["completedSinceMs"] as? Double) ?? (Date().timeIntervalSince1970 - 14 * 86_400) * 1000
    let since = Date(timeIntervalSince1970: sinceMs / 1000)
    items += fetch(store.predicateForCompletedReminders(withCompletionDateStarting: since, ending: nil, calendars: cals))
  }
  reply(items.map(itemDict))

case "add":
  requireAccess()
  let req = readRequest()
  guard let title = (req["title"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !title.isEmpty else { fail("A task needs a title") }
  let cal = calendars([(req["listId"] as? String) ?? ""]).first ?? store.defaultCalendarForNewReminders()
  guard let list = cal else { fail("There's no Reminders list to add it to") }
  let r = EKReminder(eventStore: store)
  r.calendar = list
  r.title = title
  if let notes = req["notes"] as? String, !notes.isEmpty { r.notes = notes }
  if let due = dueComponents(req["due"]) { r.dueDateComponents = due }
  if let p = priority(req["priority"]) { r.priority = p }
  save(r)
  reply(itemDict(r))

case "update":
  requireAccess()
  let req = readRequest()
  let r = reminder(req["id"] as? String)
  if let title = req["title"] as? String, !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { r.title = title }
  if req.keys.contains("notes") { r.notes = (req["notes"] as? String).flatMap { $0.isEmpty ? nil : $0 } }
  if req.keys.contains("due") { r.dueDateComponents = dueComponents(req["due"]) }
  if let completed = req["completed"] as? Bool { r.isCompleted = completed }
  if let p = priority(req["priority"]) { r.priority = p }
  save(r)
  reply(itemDict(r))

case "delete":
  requireAccess()
  let req = readRequest()
  let r = reminder(req["id"] as? String)
  do { try store.remove(r, commit: true) } catch { fail("Reminders didn't remove it: \(error.localizedDescription)") }
  reply(nil)

default:
  fail("Unknown command \(args[1])")
}
