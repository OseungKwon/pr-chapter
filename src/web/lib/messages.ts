import english from './en.json';
import type { Language } from '../../shared/types';

export type { Language } from '../../shared/types';
export type LanguagePreference = 'system' | Language;
type MessageValue = string | number | undefined;
export type Translate = (message: string, ...values: MessageValue[]) => string;

const englishMessages: Readonly<Record<string, string>> = english;

export function resolveLanguage(languages: readonly string[]): Language {
  for (const locale of languages) {
    const language = locale.toLowerCase().split('-')[0];
    if (language === 'ko' || language === 'en') return language;
  }
  return 'en';
}

export function translate(language: Language, message: string, ...values: MessageValue[]): string {
  const template = language === 'en' && Object.hasOwn(englishMessages, message)
    ? englishMessages[message]
    : message;
  if (!values.length) return template;
  return template.replace(/\{(\d+)\}/g, (placeholder, index) => {
    const value = values[Number(index)];
    return value === undefined ? placeholder : String(value);
  });
}
