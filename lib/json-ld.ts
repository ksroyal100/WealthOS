/** Serialises data for an inline <script type="application/ld+json">. Plain JSON.stringify does not escape "<",
 *  so CMS-authored text containing "</script>" could break out of the tag. Escaping keeps the JSON valid and identical. */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}
