/**
 * What a feature's view shows while its module is off (Settings → Features): a link straight to
 * the switch, instead of a view whose every call the server refuses.
 */

import { useTranslation } from 'react-i18next'
import type { FeatureModuleId } from '@craft-agent/shared/config/smith-modules'
import { Button } from '@/components/ui/button'
import { useNavigation } from '@/contexts/NavigationContext'
import { routes } from '@/lib/navigate'

export function FeatureOffPanel({ feature }: { feature: FeatureModuleId }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const name = t(`settings.features.${feature}`)
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
      <h2 className="text-heading-sm font-semibold">{t('settings.features.offTitle', { name })}</h2>
      <p className="max-w-sm text-label text-secondary">{t('settings.features.offBody', { name })}</p>
      <Button size="sm" onClick={() => navigate(routes.view.settings('features'))}>{t('settings.features.title')}</Button>
    </div>
  )
}
