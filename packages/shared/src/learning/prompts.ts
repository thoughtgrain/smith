/**
 * What the local model is asked, and how its answers are read. Pure; tested in
 * __tests__/prompts.test.ts. The moment's text is the person's own chat, so it only ever goes to
 * a model on this machine.
 */

import { CHOICES_MAX, CHOICE_MAX, LESSON_MAX, QUESTION_MAX, type DailyQuestion, type Moment } from './types.ts'

const WHAT_HAPPENED: Record<Moment['kind'], string> = {
  corrected: 'The person corrected the assistant right after its reply.',
  stopped: 'The person stopped the assistant in the middle of its reply.',
  failed: 'The turn ended with an error.',
  'tools-failed': 'Several tool calls failed in one turn.',
  left: 'The assistant asked the person a question and the chat went quiet.',
}

function momentBlock(m: Moment): string {
  const lines = [`Chat: "${m.sessionName}"`, `What happened: ${WHAT_HAPPENED[m.kind]}`]
  if (m.userText) lines.push(`The person wrote: """${m.userText}"""`)
  if (m.assistantText) lines.push(`The assistant had written: """${m.assistantText}"""`)
  if (m.errorText) lines.push(`The error: """${m.errorText}"""`)
  if (m.toolFailures) lines.push(`Failed tool calls: ${m.toolFailures}`)
  return lines.join('\n')
}

export function buildQuestionPrompt(m: Moment, language: string): string {
  return [
    'You help an AI assistant called Smith learn from the person who uses it.',
    'Here is one moment from yesterday that may show something Smith should do differently:',
    '',
    momentBlock(m),
    '',
    'Write ONE short question to the person about this exact moment, so their answer tells Smith what to change.',
    'Rules:',
    '- Name the chat and what happened, in plain everyday words. No technical terms, no jargon.',
    '- Ask about what Smith should have done, not about the person.',
    '- Never ask a general question like "How am I doing?".',
    `- Then give ${CHOICES_MAX - 1} short likely answers the person could tap, each a few words.`,
    `- Write in ${language}.`,
    '',
    'Reply with JSON only, no other text:',
    '{"question": "...", "choices": ["...", "...", "..."]}',
  ].join('\n')
}

export function buildLessonPrompt(q: Pick<DailyQuestion, 'moment' | 'question'>, answer: string, language: string): string {
  return [
    'You help an AI assistant called Smith learn from the person who uses it.',
    '',
    momentBlock(q.moment),
    '',
    `Smith asked: "${q.question}"`,
    `The person answered: """${answer}"""`,
    '',
    'Turn the answer into ONE instruction Smith can follow in future chats.',
    'Rules:',
    '- One sentence, under 25 words, starting with a verb (for example "Ask before…", "Keep…", "Show…").',
    '- Say what to do, specific to what the person said. No general advice.',
    '- Plain everyday words.',
    `- Write in ${language}.`,
    '',
    'Reply with the instruction only.',
  ].join('\n')
}

function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`
}

/** The JSON object in a reply, also inside a code fence or after some chatter. */
function jsonObject(reply: string): unknown {
  const fenced = reply.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const body = fenced ? fenced[1]! : reply
  const start = body.indexOf('{')
  const end = body.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(body.slice(start, end + 1))
  } catch {
    return null
  }
}

export function parseQuestionReply(reply: string | null | undefined): { question: string; choices: string[] } | null {
  if (!reply) return null
  const obj = jsonObject(reply) as { question?: unknown; choices?: unknown } | null
  const question = typeof obj?.question === 'string' ? clip(obj.question, QUESTION_MAX) : ''
  if (!question || question.length < 8) return null
  const choices = Array.isArray(obj?.choices)
    ? [...new Set(obj.choices.filter((c): c is string => typeof c === 'string').map(c => clip(c, CHOICE_MAX)).filter(Boolean))].slice(0, CHOICES_MAX)
    : []
  return { question, choices }
}

export function cleanLessonReply(reply: string | null | undefined): string | null {
  if (!reply) return null
  let text = reply.replace(/```[\s\S]*?```/g, ' ').trim()
  // First non-empty line, without quotes, bullets or a "Lesson:" label
  text = text.split('\n').map(l => l.trim()).find(Boolean) ?? ''
  text = text.replace(/^[-*•]\s+/, '').replace(/^(lesson|instruction|rule)\s*:\s*/i, '').replace(/^["“”']+|["“”']+$/g, '').trim()
  if (text.length < 4) return null
  return clip(text, LESSON_MAX)
}

/** Without a model, the answer itself becomes the lesson, tidied. */
export function lessonFromAnswer(answer: string): string {
  return clip(answer, LESSON_MAX)
}
