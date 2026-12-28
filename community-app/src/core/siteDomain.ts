/** The Collective's own domain. Chapter sites are its subdomains (Chapters, Nov 20). Each keeps its own sign-in for now. */
export const BASE_DOMAIN = ((import.meta.env.VITE_CHAPTER_BASE_DOMAIN as string | undefined) || 'theindiefilmcollective.org').toLowerCase();
