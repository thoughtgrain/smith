import { describe, expect, it } from 'bun:test'
import { buildRouteFromNavigationState, parseRouteToNavigationState } from '../route-parser'
import { parseTodosRoute } from '../todos-route'
import { routes } from '../routes'
import type { TodosNavigationState } from '../types'

describe('Tasks routes', () => {
  const key = 'reminders:x-apple-reminder://AB/CD?e=1'
  const cases: TodosNavigationState[] = [
    { navigator: 'todos', details: null },
    { navigator: 'todos', view: 'today', details: null },
    { navigator: 'todos', details: { type: 'todo', key } },
    { navigator: 'todos', view: 'done', details: { type: 'todo', key: 'smith:abc' } },
  ]

  it('round-trips every state through a route', () => {
    for (const state of cases) {
      const route = buildRouteFromNavigationState(state)
      expect(parseRouteToNavigationState(route)).toEqual(state)
    }
  })

  it('builds the same routes as the route builders', () => {
    expect(routes.view.todos()).toBe('todos')
    expect(routes.view.todos({ view: 'upcoming' })).toBe('todos/upcoming')
    expect(parseTodosRoute(routes.view.todos({ key }))).toEqual({ view: undefined, details: { type: 'todo', key } })
  })

  it('refuses malformed routes', () => {
    expect(parseTodosRoute('todos/someday')).toBeNull()
    expect(parseTodosRoute('todos/task/other%3Ax')).toBeNull()
    expect(parseTodosRoute('todos/task/%E0%A4%A')).toBeNull()
    expect(parseTodosRoute('todos/task')).toBeNull()
  })
})
