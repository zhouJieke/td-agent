import arSA from './locales/ar-SA.json'
import enUS from './locales/en-US.json'
import koKR from './locales/ko-KR.json'
import ruRU from './locales/ru-RU.json'
import zhCN from './locales/zh-CN.json'

export const resources = {
  'en-US': { translation: enUS },
  'zh-CN': { translation: zhCN },
  'ko-KR': { translation: koKR },
  'ru-RU': { translation: ruRU },
  'ar-SA': { translation: arSA },
} as const
