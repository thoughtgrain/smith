/**
 * Model fetcher for upstream's `anthropic` provider type.
 *
 * That provider ran on Anthropic's Claude Agent SDK, which Smith doesn't ship, so there's nothing
 * to fetch: a stored connection of this type gets a readable error instead. Claude connections
 * in Smith are `pi` connections with Pi's Anthropic provider, and PiModelFetcher lists their models.
 * The registry still needs an entry per provider type, which is why this exists.
 */

import type { ModelFetcher, ModelFetchResult } from '@craft-agent/shared/config'
import { SMITH_NO_CLAUDE } from '@craft-agent/shared/agent/backend'

export class AnthropicModelFetcher implements ModelFetcher {
  readonly refreshIntervalMs = 60 * 60 * 1000

  async fetchModels(): Promise<ModelFetchResult> {
    throw new Error(SMITH_NO_CLAUDE)
  }
}
