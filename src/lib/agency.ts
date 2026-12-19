/**
 * Agency name shown on reports and in the admin. Falls back to 'biztalbox' when the Vercel
 * setting is empty or holds a column name ('Config', 'Secret') instead of the name.
 */
const raw = (process.env.NEXT_PUBLIC_AGENCY_NAME ?? '').trim();
export const AGENCY = raw && !/^(config|secret|plain|sensitive|value)$/i.test(raw) ? raw : 'biztalbox';
