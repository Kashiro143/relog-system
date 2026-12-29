import { appUrl } from "../appUrl.ts";

// Dans le programme, les pages viennent de localhost : un QR code, un lien donné
// à un viewer ou une source OBS doivent pourtant pointer vers le site public.

export function adressePublique(path: string, base: string | undefined, locale: string): string {
  if (/^https?:\/\//.test(path)) return path;
  return new URL(path.replace(/^\/+/, ""), base || locale).href;
}

/** Comme appUrl, mais pour une adresse qui sort du programme. */
export function siteUrl(path: string): string {
  return adressePublique(path, import.meta.env.VITE_KOS_PUBLIC, appUrl(""));
}
