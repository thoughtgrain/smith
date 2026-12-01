import { useTranslation } from "react-i18next"
import { cn } from "@/lib/utils"
import { Check, Key, Cpu } from "@craft-agent/ui/glyphs"
import { StepFormLayout, BackButton, ContinueButton } from "./primitives"
import type { LlmAuthType, LlmProviderType } from "@craft-agent/shared/config/llm-connections"

/**
 * Provider segment. Upstream had an Anthropic segment beside this one; Smith doesn't connect to
 * Claude, so the Smith backend (Pi) is the only one and the segmented control is gone.
 */
export type ProviderSegment = 'pi'

const BetaBadge = ({ label }: { label: string }) => (
  <span className="inline-flex h-4 items-center px-1.5 text-caption font-semibold rounded-xs bg-accent-tint text-accent ml-1 align-middle">
    {label}
  </span>
)

/**
 * API setup method for onboarding.
 * Maps to specific LlmProviderType + LlmAuthType combinations.
 *
 * - 'local_model' → pi_compat, keyless (oMLX, Ollama, LM Studio)
 * - 'pi_chatgpt_oauth' → pi + oauth
 * - 'pi_copilot_oauth' → pi + oauth
 * - 'pi_api_key' → pi + api_key
 */
export type ApiSetupMethod =
  | 'local_model'
  | 'pi_chatgpt_oauth'
  | 'pi_copilot_oauth'
  | 'pi_api_key'

/**
 * Map ApiSetupMethod to the underlying LLM connection types.
 */
export function apiSetupMethodToConnectionTypes(method: ApiSetupMethod): {
  providerType: LlmProviderType;
  authType: LlmAuthType;
} {
  switch (method) {
    case 'local_model':
      return { providerType: 'pi_compat', authType: 'none' };
    case 'pi_chatgpt_oauth':
      return { providerType: 'pi', authType: 'oauth' };
    case 'pi_copilot_oauth':
      return { providerType: 'pi', authType: 'oauth' };
    case 'pi_api_key':
      return { providerType: 'pi', authType: 'api_key' };
  }
}

interface ApiSetupOption {
  id: ApiSetupMethod
  name: string
  description: string
  icon: React.ReactNode
  providerType: LlmProviderType
}

const API_SETUP_ICONS: Record<ApiSetupMethod, React.ReactNode> = {
  local_model: <Cpu className="size-4" />,
  pi_chatgpt_oauth: <Cpu className="size-4" />,
  pi_copilot_oauth: <Cpu className="size-4" />,
  pi_api_key: <Key className="size-4" />,
}

interface APISetupStepProps {
  selectedMethod: ApiSetupMethod | null
  onSelect: (method: ApiSetupMethod) => void
  onContinue: () => void
  onBack: () => void
  /** Initial segment to show (only 'pi' now) */
  initialSegment?: ProviderSegment
}

/**
 * Individual option button component
 */
function OptionButton({
  option,
  isSelected,
  onSelect,
}: {
  option: ApiSetupOption
  isSelected: boolean
  onSelect: (method: ApiSetupMethod) => void
}) {
  return (
    <button
      onClick={() => onSelect(option.id)}
      className={cn(
        // Same tile as the provider picker: hairline ring, selected = 2px accent ring on an accent tint
        "motion-press flex w-full items-start gap-3 rounded-md px-3 py-2.5 text-left",
        "transition-[background-color,box-shadow] duration-micro ease-out-subtle hover:duration-instant",
        isSelected
          ? "ring-2 ring-inset ring-accent-solid bg-accent-tint"
          : "ring-1 ring-inset ring-border hover:bg-fill-hover"
      )}
    >
      {/* Icon */}
      <div
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-md",
          isSelected ? "text-accent" : "text-secondary"
        )}
      >
        {option.icon}
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="font-medium text-label">{option.name}</span>
        </div>
        <p className="mt-1 text-label-sm text-tertiary">
          {option.description}
        </p>
      </div>

      {/* Check */}
      <div
        className={cn(
          "flex size-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors duration-micro",
          isSelected
            ? "border-accent-solid bg-accent-solid text-on-accent"
            : "border-control"
        )}
      >
        {isSelected && <Check className="size-3" strokeWidth={3} />}
      </div>
    </button>
  )
}

/**
 * APISetupStep - Choose how to connect your AI agents
 *
 * - OpenAI - ChatGPT Plus/Pro
 * - GitHub Copilot - Copilot subscription
 * - An API key for another provider
 */
export function APISetupStep({
  selectedMethod,
  onSelect,
  onContinue,
  onBack,
  initialSegment = 'pi',
}: APISetupStepProps) {
  const { t } = useTranslation()
  const activeSegment = initialSegment

  const SEGMENT_DESCRIPTIONS: Record<ProviderSegment, React.ReactNode> = {
    pi: <>{t("onboarding.apiSetup.piDesc")}<BetaBadge label={t("onboarding.apiSetup.beta")} /></>,
  }

  const API_SETUP_OPTIONS: ApiSetupOption[] = [
    {
      id: 'pi_chatgpt_oauth',
      name: 'ChatGPT Plus',
      description: t("onboarding.apiSetup.chatGPTPlusDesc"),
      icon: API_SETUP_ICONS.pi_chatgpt_oauth,
      providerType: 'pi',
    },
    {
      id: 'pi_copilot_oauth',
      name: 'GitHub Copilot',
      description: t("onboarding.apiSetup.githubCopilotDesc"),
      icon: API_SETUP_ICONS.pi_copilot_oauth,
      providerType: 'pi',
    },
    {
      id: 'pi_api_key',
      name: t("onboarding.apiSetup.apiKey"),
      description: t("onboarding.apiSetup.apiKeyDesc"),
      icon: API_SETUP_ICONS.pi_api_key,
      providerType: 'pi',
    },
  ]

  // Filter options based on active segment
  const filteredOptions = API_SETUP_OPTIONS.filter(o => o.providerType === activeSegment)

  return (
    <StepFormLayout
      title={t("onboarding.apiSetup.title")}
      description={t("onboarding.apiSetup.description")}
      actions={
        <>
          <BackButton onClick={onBack} />
          <ContinueButton onClick={onContinue} disabled={!selectedMethod} />
        </>
      }
    >
      {/* Segment description */}
      <div className="bg-sunken rounded-lg p-4 mb-3">
        <p className="text-label text-secondary text-center">
          {SEGMENT_DESCRIPTIONS[activeSegment]}
        </p>
      </div>

      {/* Filtered options for selected provider - min-h keeps size consistent across tabs */}
      <div className="space-y-3 min-h-[180px]">
        {filteredOptions.map((option) => (
          <OptionButton
            key={option.id}
            option={option}
            isSelected={option.id === selectedMethod}
            onSelect={onSelect}
          />
        ))}
      </div>
    </StepFormLayout>
  )
}
