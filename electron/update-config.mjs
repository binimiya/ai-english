export const APP_SITE = 'https://bdkqwiqzhxkojlgsfhua.supabase.co/storage/v1/object/public'

export function updateBase() {
  return process.env.AIENGLISH_UPDATE_BASE || APP_SITE
}
