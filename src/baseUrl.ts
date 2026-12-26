/** Resolve public asset URLs relative to the deployed base path (Pages subfolder, iOS wrapper, dev server). */
export function publicUrl(path: string): string {
  const base = import.meta.env.BASE_URL ?? '/';
  const cleaned = path.replace(/^\//, '');
  return base.endsWith('/') ? `${base}${cleaned}` : `${base}/${cleaned}`;
}
