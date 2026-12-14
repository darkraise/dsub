import { useEffect, useState } from 'react'
import { Button } from 'darkraise-ui'
import { Smartphone } from 'lucide-react'
import { useApp } from '../app'
import { Section } from './ui'

declare global {
  interface Window {
    dsubInstallPrompt?: Event & { prompt: () => Promise<unknown> }
  }
}

export function Install() {
  const { t } = useApp()
  const [available, setAvailable] = useState(!!window.dsubInstallPrompt)
  const [installed, setInstalled] = useState(window.matchMedia('(display-mode: standalone)').matches)
  useEffect(() => {
    const update = () => setAvailable(!!window.dsubInstallPrompt)
    const done = () => setInstalled(true)
    window.addEventListener('dsub:install', update)
    window.addEventListener('appinstalled', done)
    update()
    return () => {
      window.removeEventListener('dsub:install', update)
      window.removeEventListener('appinstalled', done)
    }
  }, [])
  if (installed) return null
  function install() {
    const event = window.dsubInstallPrompt
    delete window.dsubInstallPrompt
    setAvailable(false)
    void event?.prompt().catch(() => {})
  }
  return (
    <Section
      icon={Smartphone}
      title={t('Install dsub', '安装 dsub')}
      description={
        !window.isSecureContext
          ? t(
              'Open dsub over HTTPS or localhost to install it.',
              '请通过 HTTPS 或 localhost 打开 dsub 以安装。',
            )
          : available
            ? t(
                'Launch from your home screen. A server connection is required.',
                '从主屏幕启动。需要连接到服务器。',
              )
            : t(
                'Choose Install app in your browser menu. On iPhone or iPad, tap Share in Safari, then Add to Home Screen.',
                '在浏览器菜单中选择安装应用。在 iPhone 或 iPad 上，点击 Safari 中的分享，然后选择添加到主屏幕。',
              )
      }
      action={
        available ? (
          <Button variant="outline" onClick={install}>
            {t('Install', '安装')}
          </Button>
        ) : undefined
      }
    />
  )
}
